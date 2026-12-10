"""Local-only HTTP controls for the full-duplex speech session."""
from __future__ import annotations

import asyncio
import base64
import binascii
import math
import struct
import os
import time
from collections.abc import Coroutine
from typing import Any, NoReturn

from anyio import move_on_after
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, StrictBool, ValidationError
from starlette.requests import ClientDisconnect

from aura_core.application.assistant_stream_capacity import AssistantStreamCapacity
from aura_core.application.full_duplex_session import (
    AcousticSessionClosing, FullDuplexSessionManager, PendingAcousticStart, SpeechSnapshot,
    ScopedCutCapacity, SpeechPlaybackSuperseded, SpeechRequestAlreadyCut,
)
from aura_core.application.installed_voice_model import InstalledVoiceModel
from aura_core.application.live_voice_warmup import LiveVoiceWarmup
from aura_core.security.http_auth import authenticated_principal
from aura_core.tts.offline_voice import OfflineVoiceConfig
from aura_core.voice import AcousticTurnLost
from aura_core.tts.provider_bootstrap import BundledAntaliaProvider


router = APIRouter(prefix="/api/speech", tags=["full-duplex-speech"])
# Three local 100 ms frames. This is a fixed receipt deadline, not
# per-packet inactivity and not a provider/recognition deadline.
_PCM_BATCH_RECEIPT_SECONDS = 3.0


def _require_local(request: Request) -> None:
    client = request.client
    host = client.host if client is not None else ""
    if host not in {"127.0.0.1", "::1", "localhost", "testclient"}:
        raise HTTPException(status_code=403, detail="Local client required")


def _manager(request: Request):
    manager = getattr(request.app.state, "speech_session_manager", None)
    if manager is None:
        raise HTTPException(status_code=503, detail="Speech providers are not ready")
    request.app.state.last_user_activity = time.monotonic()
    return manager


class SessionRequest(BaseModel):
    session_id: str = Field(min_length=1, max_length=128)
    confirmed: bool = False


class InterruptSessionRequest(SessionRequest):
    interrupt_request_id: str | None = Field(
        default=None, pattern=r"^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$",
        min_length=36, max_length=36,
    )
    target_speech_request_id: str | None = Field(
        default=None, pattern=r"^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$",
        min_length=36, max_length=36,
    )


class StartSessionRequest(SessionRequest):
    acoustic_chat: StrictBool = False


class AudioRequest(SessionRequest):
    audio_base64: str = Field(min_length=1, max_length=28_000_000)


class PCMChunkRequest(SessionRequest):
    confirmed: StrictBool = False
    pcm_base64: str = Field(default="", max_length=9000)
    end: bool = False
    discard: StrictBool = False


class AcousticPCMFrame(BaseModel):
    model_config = ConfigDict(extra="forbid")
    pcm_base64: str = Field(min_length=8536, max_length=8536)
    end: StrictBool


class AcousticPCMBatch(SessionRequest):
    model_config = ConfigDict(extra="forbid")
    confirmed: StrictBool
    frames: list[AcousticPCMFrame] = Field(min_length=2, max_length=3)


class SpeakRequest(SessionRequest):
    text: str = Field(min_length=1, max_length=8000)
    speech_request_id: str | None = Field(default=None, pattern=r"^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$", min_length=36, max_length=36)


class LatencySampleRequest(SessionRequest):
    stage: str = Field(pattern="^(llm_first_token|browser_first_audio|end_to_end)$")
    milliseconds: float = Field(ge=0, le=600_000)


async def _watch_acoustic_start_disconnect(
    request: Request, manager: FullDuplexSessionManager, attempt: PendingAcousticStart,
) -> None:
    # The validated body was already consumed. The request's own transport
    # can retire this exact preparation, but it never closes a live session.
    while (await request.receive())["type"] != "http.disconnect":
        pass
    manager.retire_acoustic_attempt(attempt)


async def _verify_start_catalog(profile: Any, attempt: PendingAcousticStart) -> bool:
    def require_pending() -> None:
        if attempt.retired:
            raise RuntimeError("Yerel ses hazırlığı iptal edildi; mikrofon açılmadı.")

    require_pending()
    # Only the stock, bounded HTTP GET is known to be safe to cancel. Native
    # decoder preparation and any injected provider keep their own lifecycle.
    if type(profile) is not InstalledVoiceModel:
        verified = await profile.verify_installed()
        require_pending()
        return verified

    async def verify() -> bool:
        require_pending()
        return await profile.verify_installed()

    catalog = asyncio.create_task(verify())
    retired = asyncio.create_task(attempt.retirement.wait())
    try:
        await asyncio.wait((catalog, retired), return_when=asyncio.FIRST_COMPLETED)
        require_pending()
        return catalog.result()
    finally:
        # Even if the first response byte was read, close this exact request
        # and reap both tasks before releasing its bounded admission slot.
        for task in (catalog, retired):
            if not task.done():
                task.cancel()
        await asyncio.gather(catalog, retired, return_exceptions=True)


@router.post("/sessions")
async def start_session(
    body: StartSessionRequest,
    request: Request,
    principal_id: str = Depends(authenticated_principal),
) -> dict[str, object]:
    _require_local(request)
    if not body.confirmed:
        raise HTTPException(status_code=409, detail="Explicit confirmation is required to activate microphone processing")
    if body.acoustic_chat and not _voice_readiness(request)["local_acoustic_conversation_available"]:
        raise HTTPException(status_code=409, detail="Yerel Türkçe akustik sohbet hazır değil; mikrofon açılmadı.")
    manager = _manager(request)
    attempt = None
    watcher = None
    try:
        if body.acoustic_chat:
            attempt = manager.begin_acoustic_start(body.session_id, principal_id)
            watcher = asyncio.create_task(_watch_acoustic_start_disconnect(request, manager, attempt))
            # Let the observer consume a disconnect already buffered even
            # when catalog and decoder are cached and return synchronously.
            await asyncio.sleep(0)
            profile = getattr(request.app.state, "live_voice_model_profile", None)
            if profile is not None and not await _verify_start_catalog(profile, attempt):
                raise HTTPException(status_code=409, detail={
                    "code": "live_voice_model_unverified",
                    "message": "Onaylı yerel sohbet modeli doğrulanamadı; mikrofon açılmadı.",
                })
            snapshot = await manager.start(
                body.session_id, fresh_only=True, acoustic_pcm_batch=True, acoustic_attempt=attempt,
            )
        else:
            snapshot = await manager.start(body.session_id)
        # Activate optional side effects only after the commit gate. Keep
        # response preparation synchronous after that gate.
        return _publish_start(request, manager, snapshot, acoustic=body.acoustic_chat)
    except AcousticSessionClosing as exc:
        # A retry cannot use this as consent; it says only that this start
        # committed nothing and authorized native cleanup is still in flight.
        # Keep the older error body accepted by existing local clients.
        raise HTTPException(status_code=409, detail="Başka bir yerel ses oturumu açık veya kapanıyor.",
                            headers={"X-AURA-Acoustic-Session": "closing"}) from exc
    except (ValueError, RuntimeError) as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    finally:
        if attempt is not None:
            manager.end_acoustic_start(attempt)
        if watcher is not None:
            watcher.cancel()
            await asyncio.gather(watcher, return_exceptions=True)


def _publish_start(
    request: Request, manager: FullDuplexSessionManager, snapshot: SpeechSnapshot, *, acoustic: bool,
) -> dict[str, object]:
    acoustic_ready = acoustic and manager.permits_pcm_batch(snapshot.session_id)
    if acoustic_ready:
        session_id = snapshot.session_id
        state = request.app.state
        gate = getattr(state, "assistant_stream_gate", None)
        warmup = getattr(state, "live_voice_warmup", None)
        maintenance_scope = None

        def prepare_exact_resources() -> None:
            nonlocal maintenance_scope
            if isinstance(gate, AssistantStreamCapacity):
                gate.reserve_for_acoustic(session_id)
            turns = getattr(state, "live_voice_turns", None)
            if isinstance(warmup, LiveVoiceWarmup):
                warmup.bind_capture(session_id)
                maintenance_scope = warmup.capture_scope()
            if warmup is not None:
                if turns is None or not turns.occupied:
                    warmup.start(session_id)

        def expire_exact_resources() -> None:
            if isinstance(gate, AssistantStreamCapacity):
                gate.clear_acoustic(session_id)
            if warmup is not None:
                warmup.cancel_nowait(session_id)

        def retire_exact_maintenance() -> None:
            if isinstance(warmup, LiveVoiceWarmup) and maintenance_scope is not None:
                warmup.release_capture(session_id, expected=maintenance_scope)

        manager.arm_acoustic_transport(session_id, release=expire_exact_resources,
                                       on_first_confirmed_packet=prepare_exact_resources,
                                       on_retirement=retire_exact_maintenance)
    supports_cut = getattr(manager, "supports_scoped_cut", None)
    supports_turn_reset = getattr(manager, "supports_acoustic_turn_reset", None)
    # This version acknowledges the checked Turkish startup gates above:
    # configured local speech, fresh reviewed model when configured, and the
    # actual decoder prepared by this exact session. It carries no model or
    # runtime metadata and is not reusable as a later inference proof.
    return {"session_id": snapshot.session_id, "state": snapshot.state,
            **({"acoustic_chat": True} if acoustic else {}),
            **({"acoustic_start_ready": 1, "pcm_batch_max": 3} if acoustic_ready else {}),
            **({"acoustic_turn_reset": 1} if acoustic_ready and callable(supports_turn_reset)
               and supports_turn_reset(snapshot.session_id) else {}),
            **({"targeted_interrupt": True} if acoustic and callable(supports_cut)
               and supports_cut(snapshot.session_id) else {})}


@router.post("/sessions/audio")
async def ingest_audio(
    body: AudioRequest,
    request: Request,
    principal_id: str = Depends(authenticated_principal),
) -> dict[str, object]:
    _require_local(request)
    manager = _manager(request)
    if manager.snapshot().session_id != body.session_id:
        raise HTTPException(status_code=404, detail="Speech session not found")
    try:
        audio = base64.b64decode(body.audio_base64, validate=True)
        transcript = await manager.ingest_audio(audio)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(status_code=422, detail="Invalid audio payload") from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return {"session_id": body.session_id, "transcript": transcript, "state": manager.snapshot().state}


def _validate_acoustic_frame(payload: bytes) -> None:
    if (len(payload) != 6400
            or any(not math.isfinite(sample) or abs(sample) > 1.25
                   for (sample,) in struct.iter_unpack("<f", payload))):
        raise ValueError("Geçersiz Float32 PCM.")


@router.post("/sessions/pcm")
async def ingest_pcm_chunk(
    body: PCMChunkRequest,
    request: Request,
    principal_id: str = Depends(authenticated_principal),
) -> dict[str, object]:
    _require_local(request)
    manager = _manager(request)
    if manager.snapshot().session_id != body.session_id:
        raise HTTPException(status_code=404, detail="Speech session not found")
    if body.discard:
        if not body.confirmed or body.pcm_base64 or body.end:
            raise HTTPException(status_code=422, detail="Ses bırakma isteği onaylı ve boş olmalı.")
        try:
            await manager.discard_pcm(body.session_id)
        except RuntimeError as exc:
            raise HTTPException(status_code=409, detail="Akustik tur artık etkin değil.") from exc
        return {"session_id": body.session_id, "discarded": True}
    try:
        payload = base64.b64decode(body.pcm_base64, validate=True)
        permits_acoustic = getattr(manager, "permits_pcm_batch", None)
        if callable(permits_acoustic) and permits_acoustic(body.session_id):
            _validate_acoustic_frame(payload)
        result = await manager.ingest_pcm(payload, end=body.end)
    except AcousticTurnLost as exc:
        _acoustic_turn_lost(manager, body.session_id, confirmed=body.confirmed, cause=exc)
    except (ValueError, binascii.Error) as exc:
        raise HTTPException(status_code=422, detail="Invalid PCM payload") from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    if body.confirmed:
        _renew_acoustic_slot(request, manager, body.session_id,
                             standby=_acoustic_standby(result, end=body.end))
    return {"session_id": body.session_id, **result}


def _acoustic_turn_lost(manager, session_id: str, *, confirmed: bool, cause: Exception) -> NoReturn:
    if confirmed and manager.supports_acoustic_turn_reset(session_id):
        # A local, still-current capture may recover only after discarding its
        # own pending frames. This does not acknowledge speech or a new turn.
        raise HTTPException(status_code=409, detail={
            "code": "local_acoustic_turn_lost", "session_id": session_id,
        }) from cause
    raise HTTPException(status_code=409, detail="Yerel sesli istek tamamlanamadı.") from cause


def _acoustic_standby(result: dict[str, object], *, end: bool) -> bool:
    # ASR reports that no turn was addressed. Not a claim that the
    # surrounding room was silent, and no audio or transcript is reused.
    return (not end and result.get("listening") is False
            and result.get("wake_detected") is False)


def _renew_acoustic_slot(request: Request, manager, session_id: str, *, standby: bool) -> None:
    state = request.app.state
    if not manager.renew_acoustic_transport(session_id):
        return
    gate = getattr(state, "assistant_stream_gate", None)
    if isinstance(gate, AssistantStreamCapacity):
        gate.refresh_acoustic(session_id)
    warmup = getattr(state, "live_voice_warmup", None)
    turns = getattr(state, "live_voice_turns", None)
    if isinstance(warmup, LiveVoiceWarmup):
        warmup.observe_capture(session_id, standby=standby, occupied=bool(turns and turns.occupied))


@router.post("/sessions/pcm-batch")
async def ingest_pcm_batch(
    request: Request,
    principal_id: str = Depends(authenticated_principal),
) -> dict[str, object]:
    _require_local(request)
    raw = bytearray()
    try:
        async with asyncio.timeout(_PCM_BATCH_RECEIPT_SECONDS):
            async for piece in request.stream():
                if len(raw) + len(piece) > 27_000:
                    raise HTTPException(status_code=413, detail="Akustik ses paketi boyut sınırını aştı.")
                raw.extend(piece)
    except TimeoutError:
        raise HTTPException(status_code=408, detail="Akustik ses paketi zamanında ulaşmadı.") from None
    except ClientDisconnect:
        raise HTTPException(status_code=400, detail="Akustik ses paketi tamamlanmadı.") from None
    try:
        body = AcousticPCMBatch.model_validate_json(raw)
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail="Akustik ses paketi geçersiz.") from exc
    manager = _manager(request)
    if manager.snapshot().session_id != body.session_id:
        raise HTTPException(status_code=404, detail="Akustik ses oturumu bulunamadı.")
    if not body.confirmed or not manager.permits_pcm_batch(body.session_id):
        raise HTTPException(status_code=403, detail="Akustik paket aktarımı bu oturumda onaylanmadı.")
    try:
        if any(frame.end for frame in body.frames[:-1]):
            raise ValueError("Akustik paket bir konuşma sınırını aşamaz.")
        frames = tuple((base64.b64decode(frame.pcm_base64, validate=True), frame.end) for frame in body.frames)
        for payload, _ in frames:
            _validate_acoustic_frame(payload)
        results = await manager.ingest_pcm_batch(body.session_id, frames)
    except AcousticTurnLost as exc:
        _acoustic_turn_lost(manager, body.session_id, confirmed=body.confirmed, cause=exc)
    except (ValueError, binascii.Error) as exc:
        raise HTTPException(status_code=422, detail="Akustik ses paketi geçersiz.") from exc
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail="Akustik paket aktarımı artık onaylı değil.") from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail="Akustik ses oturumu meşgul ya da kapalı.") from exc
    standby = len(frames) == len(results) and all(
        _acoustic_standby(result, end=end) for (_, end), result in zip(frames, results))
    _renew_acoustic_slot(request, manager, body.session_id, standby=standby)
    return {"session_id": body.session_id, "frames": results}


async def _await_correlated_playback(
    request: Request, playback: Coroutine[Any, Any, None],
) -> None:
    """Cancel only this request's synthesis waiter if its client departs.

    The body was already parsed by FastAPI. The receive loop owns only the
    remaining disconnect event and never touches another session or playback.
    """
    async def disconnected():
        while (await request.receive())["type"] != "http.disconnect":
            pass

    player = asyncio.create_task(playback)
    watcher = asyncio.create_task(disconnected())
    try:
        completed, _ = await asyncio.wait(
            {player, watcher}, return_when=asyncio.FIRST_COMPLETED,
        )
        if player in completed:
            if player.cancelled():
                raise HTTPException(status_code=409, detail="Ses isteği kesildi.")
            player.result()
            return
        watcher.result()
        raise HTTPException(status_code=499, detail="Ses isteği bağlantısı kapandı.")
    finally:
        for task in (watcher, player):
            if not task.done():
                task.cancel()
        with move_on_after(0.5, shield=True):
            await asyncio.gather(watcher, player, return_exceptions=True)


@router.post("/sessions/speak")
async def speak(
    body: SpeakRequest,
    request: Request,
    principal_id: str = Depends(authenticated_principal),
) -> dict[str, object]:
    _require_local(request)
    manager = _manager(request)
    if manager.snapshot().session_id != body.session_id:
        raise HTTPException(status_code=404, detail="Speech session not found")
    if getattr(request.app.state, "tts_startup_available", None) is False:
        raise HTTPException(status_code=503, detail="Local TTS provider is unavailable")
    try:
        if body.speech_request_id is None:
            await manager.speak(body.text)
        else:
            supports_cut = getattr(manager, "supports_scoped_cut", None)
            operation = (
                manager.speak(body.text, speech_request_id=body.speech_request_id, expected_session_id=body.session_id)
                if callable(supports_cut) and supports_cut(body.session_id)
                else manager.speak(body.text, speech_request_id=body.speech_request_id)
            )
            await _await_correlated_playback(request, operation)
    except SpeechPlaybackSuperseded as exc:
        raise HTTPException(status_code=409, detail="Ses isteğinin yerini daha yeni bir istek aldı.") from exc
    except SpeechRequestAlreadyCut as exc:
        raise HTTPException(status_code=409, detail="Bu ses isteği daha önce kesildi.") from exc
    except ScopedCutCapacity as exc:
        raise HTTPException(status_code=409, detail="Yeni ses isteği geçici olarak bekletiliyor.") from exc
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail="TTS execution was not authorized") from exc
    except TimeoutError as exc:
        raise HTTPException(status_code=504, detail="Local TTS deadline exceeded") from exc
    except (ValueError, RuntimeError) as exc:
        raise HTTPException(status_code=502, detail="Local TTS provider failed") from exc
    response = {"session_id": body.session_id, "state": manager.snapshot().state}
    if body.speech_request_id is not None:
        response["speech_request_id"] = body.speech_request_id
    return response


@router.post("/sessions/interrupt")
async def interrupt(
    body: InterruptSessionRequest,
    request: Request,
    principal_id: str = Depends(authenticated_principal),
) -> dict[str, object]:
    _require_local(request)
    manager = _manager(request)
    if manager.snapshot().session_id != body.session_id:
        raise HTTPException(status_code=404, detail="Speech session not found")
    if body.target_speech_request_id is not None:
        supports_cut = getattr(manager, "supports_scoped_cut", None)
        if not body.confirmed or not callable(supports_cut) or not supports_cut(body.session_id):
            raise HTTPException(status_code=403, detail="Hedefli kesme bu oturumda kullanılamıyor.")
        try:
            applied = await manager.interrupt(
                reason="api_interrupt", keep_listening=True, expected_session_id=body.session_id,
                interrupt_request_id=body.interrupt_request_id,
                target_speech_request_id=body.target_speech_request_id,
            )
        except ScopedCutCapacity as exc:
            raise HTTPException(status_code=409, detail="Çok fazla kesme isteği bekliyor.") from exc
        except PermissionError as exc:
            raise HTTPException(status_code=403, detail="Hedefli kesme bu oturumda kullanılamıyor.") from exc
        return {"session_id": body.session_id, "state": manager.snapshot().state,
                "target_speech_request_id": body.target_speech_request_id, "applied": applied}
    if body.interrupt_request_id is None:
        await manager.interrupt(reason="api_interrupt", keep_listening=True)
    else:
        await manager.interrupt(
            reason="api_interrupt", keep_listening=True, interrupt_request_id=body.interrupt_request_id,
        )
    return {"session_id": body.session_id, "state": manager.snapshot().state}


def _voice_readiness(request: Request) -> dict[str, object]:
    config = getattr(request.app.state, "sherpa_onnx_config", None)
    sherpa = config.health() if config is not None else {"enabled": False, "available": False, "reason": "not_composed"}
    manager = getattr(request.app.state, "speech_session_manager", None)
    provider = os.getenv("AURA_TTS_PROVIDER", "kokoro").strip().casefold()
    if provider not in {"piper", "kokoro"}:
        provider = None
    tts_available = getattr(request.app.state, "tts_startup_available", None)
    # This is configuration evidence only; do not launch synthesis or alter
    # Core composition just to report it. Never return config paths or errors.
    try:
        turkish_config_validated = provider == "piper" and OfflineVoiceConfig.from_environment() is not None
    except (OSError, ValueError, RuntimeError):
        turkish_config_validated = False
    antalia = (provider == "piper" and tts_available is True and turkish_config_validated
               and os.getenv("AURA_PIPER_VOICE_PROFILE", "").strip().casefold() == "antalia")
    local_chat = getattr(request.app.state, "local_conversation_available", False) is True
    acoustic_chat = (os.getenv("AURA_TURKISH_ACOUSTIC_CHAT_ENABLED", "0") == "1"
                     and manager is not None and local_chat and antalia
                     and sherpa.get("available") is True
                     and sherpa.get("asr_profile") == "nemotron-tr"
                     and sherpa.get("asr_language") == "tr-TR"
                     and sherpa.get("wake_phrase") == "Hey AURA")
    return {"full_duplex_available": manager is not None, "sherpa_onnx": sherpa,
            "local_conversation_available": (manager is not None and local_chat and sherpa["enabled"] is False),
            "local_assistant_stream_configured": local_chat,
            "local_acoustic_conversation_available": acoustic_chat,
            "local_turkish_voice_profile": ("antalia" if antalia else None),
            "tts_available": tts_available,
            "tts_readiness": {"provider": provider, "registered": tts_available is True,
                              "turkish_config_validated": turkish_config_validated},
            "kokoro_language": "en-us", "kokoro_runtime": "kokoro-onnx" if
            __import__("os").getenv("AURA_KOKORO_ONNX_ENABLED", "0") == "1" else "kokoro-python",
            "latency": manager.latency_snapshot() if manager is not None else {}}


@router.get("/health")
async def voice_health(request: Request) -> dict[str, object]:
    _require_local(request)
    return _voice_readiness(request)


@router.get("/live-diagnostics")
async def live_diagnostics(
    request: Request,
    principal_id: str = Depends(authenticated_principal),
) -> JSONResponse:
    """Explicit, local Owner read; never starts a provider or microphone."""
    _require_local(request)
    if principal_id != "local_owner":
        raise HTTPException(status_code=403, detail="Yalnız yerel sahip ses ölçümünü okuyabilir.")
    turns = getattr(request.app.state, "live_voice_turns", None)
    warmup = getattr(request.app.state, "live_voice_warmup", None)
    provider = None
    registry = getattr(getattr(request.app.state, "kernel", None), "provider_registry", None)
    if registry is not None:
        try:
            provider = registry.resolve("tts.piper")
        except LookupError:
            pass
    piper = await provider.continuity.read() if isinstance(provider, BundledAntaliaProvider) else None
    profile = getattr(request.app.state, "live_voice_model_profile", None)
    return JSONResponse({
        **({"local_model_profile": "verify_each_turn" if profile.configured else "invalid_selection"}
           if profile is not None else {}),
        "prewarm": warmup.public_snapshot() if warmup is not None else "disabled",
        "turns": turns.public_snapshot() if turns is not None else None,
        **({"piper_continuity": piper} if piper is not None else {}),
    }, headers={"Cache-Control": "no-store"})


@router.post("/sessions/latency")
async def record_latency(
    body: LatencySampleRequest, request: Request,
    principal_id: str = Depends(authenticated_principal),
) -> dict[str, object]:
    _require_local(request)
    manager = _manager(request)
    if manager.snapshot().session_id != body.session_id:
        raise HTTPException(status_code=404, detail="Speech session not found")
    manager.record_client_latency(body.stage, body.milliseconds)
    return {"accepted": True, "latency": manager.latency_snapshot()}


@router.delete("/sessions/{session_id}")
async def close_session(
    session_id: str,
    request: Request,
    principal_id: str = Depends(authenticated_principal),
) -> dict[str, object]:
    _require_local(request)
    manager = _manager(request)
    if manager.snapshot().session_id != session_id:
        if manager.retire_pending_acoustic_start(session_id, principal_id):
            return {"session_id": session_id, "state": "idle"}
        raise HTTPException(status_code=404, detail="Speech session not found")
    gate = getattr(request.app.state, "assistant_stream_gate", None)
    warmup = getattr(request.app.state, "live_voice_warmup", None)
    cancelled_warm = warmup.cancel_nowait(session_id) if warmup is not None else None
    try:
        # Optional model preparation must not hold microphone and playback
        # open while its socket is closing. This task retires capture first.
        if not await manager.close(expected_session_id=session_id):
            raise HTTPException(status_code=404, detail="Speech session not found")
    finally:
        if isinstance(gate, AssistantStreamCapacity) and not manager.permits_pcm_batch(session_id):
            gate.clear_acoustic(session_id)
        if cancelled_warm is not None:
            # Join only the detached old task, not a warm request started
            # after an authorized same-ID reopen.
            await warmup.wait_for_cancelled(cancelled_warm)
    return {"session_id": session_id, "state": "idle"}
