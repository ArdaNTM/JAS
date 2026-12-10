"""Full-duplex voice, controlled vision, and governed proactive session primitives.

Hardware/model backends are injected protocols. TTS tool execution must use the MCP
Gateway; this module does not treat speech, vision, or proactive signals as authority.
"""
from __future__ import annotations

import asyncio
import base64
import io
import logging
import os
import threading
import time as clock
from dataclasses import dataclass, field
from datetime import datetime, time
from typing import Any, Callable, Coroutine, Mapping, Protocol
from uuid import uuid4

from aura_core.voice import AcousticTurnLost
from aura_core.application.voice_event_wake import CorrelatedVoiceEvent, wake_idle_voice_bridge
from aura_core.kernel.events import EventBus, EventPriority, KernelEvent
from aura_core.mcp.gateway import MCPGateway, MCPGatewayRequest
from aura_core.kernel.permissions import AuthorizationDecision, RiskLevel
from aura_core.voice.metrics import VoiceLatencyMetrics


class SpeechRecognizer(Protocol):
    async def transcribe(self, audio: bytes, *, session_id: str) -> str: ...


class SpeechSynthesizer(Protocol):
    async def synthesize(self, text: str, *, session_id: str) -> Any: ...


class AudioPlayer(Protocol):
    async def play(self, audio: Any, *, session_id: str, speech_request_id: str | None = None) -> None: ...

    async def stop(self, *, session_id: str, interrupt_request_id: str | None = None) -> None: ...


logger = logging.getLogger(__name__)


class SpeechModelLoadError(RuntimeError):
    """The configured local faster-whisper model could not be initialized."""


class SpeechTranscriptionError(RuntimeError):
    """The local STT inference engine failed."""


class SpeechDecodeError(ValueError):
    """The supplied recording could not be decoded into PCM."""


def resolve_whisper_runtime(device: str, compute_type: str) -> tuple[str, str]:
    requested, precision = device.strip().lower(), compute_type.strip().lower()
    if requested not in {"auto", "cuda", "cpu"}:
        raise ValueError("AURA_STT_DEVICE must be auto, cuda, or cpu")
    if precision not in {"auto", "int8", "float16", "int8_float16", "float32", "bfloat16"}:
        raise ValueError("Unsupported AURA_STT_COMPUTE_TYPE")
    cuda = False
    if requested != "cpu":
        try:
            import ctranslate2
            cuda = ctranslate2.get_cuda_device_count() > 0
        except Exception:
            logger.warning("STT CUDA probe failed; using CPU INT8")
    if requested == "cuda" and not cuda:
        raise RuntimeError("CUDA was explicitly requested but no CUDA device is available")
    if cuda:
        return "cuda", "float16" if precision == "auto" else precision
    return "cpu", "int8" if precision in {"auto", "float16", "int8_float16", "bfloat16"} else precision


def configured_whisper_model(device: str, explicit: str | None = None) -> str:
    # Explicit model paths (including offline mode) take precedence; do not
    # silently download another model when an operator selected a local one.
    name = explicit if explicit is not None else os.getenv("AURA_STT_MODEL")
    if name is None:
        name = os.getenv("AURA_STT_CPU_MODEL", "small") if device == "cpu" else "small"
    if not name.strip():
        raise ValueError("AURA_STT_MODEL / AURA_STT_CPU_MODEL must not be empty")
    return name.strip()


def whisper_cpu_threads() -> int:
    return max(1, min(16, int(os.getenv("AURA_STT_CPU_THREADS", str(min(8, os.cpu_count() or 4))))))


class FasterWhisperRecognizer:
    """Shared local STT runtime: one decode, serialized inference, sticky CPU retry."""

    def __init__(self, *, model_size: str | None = None, device: str = "auto", compute_type: str = "auto") -> None:
        self._model_size = model_size
        self._device = device
        self._compute_type = compute_type
        self._model = None
        # A cancelled coroutine cannot interrupt native inference. Serialize
        # the worker itself so another utterance cannot race the model cache.
        self._worker_lock = threading.Lock()
        self._active_device: str | None = None
        self._cpu_only = False

    @staticmethod
    def _decode_audio(audio_bytes: bytes):
        """Decode arbitrary supported audio bytes to a 16 kHz mono float32 array.

        Passing samples instead of a file path avoids faster-whisper's internal
        decode_audio call, which may pass unsupported keyword arguments to PyAV.
        """
        import av
        import numpy as np

        with av.open(io.BytesIO(audio_bytes), mode="r") as container:
            audio_stream = next(
                (stream for stream in container.streams if stream.type == "audio"),
                None,
            )
            if audio_stream is None:
                raise ValueError("Audio payload contains no audio stream")

            resampler = av.AudioResampler(format="fltp", layout="mono", rate=16000)
            chunks = []
            for frame in container.decode(audio=0):
                chunks.extend(resampler.resample(frame))
            # Flush any buffered samples from the resampler.
            chunks.extend(resampler.resample(None))

        if not chunks:
            raise ValueError("Audio payload contains no decodable samples")
        samples = np.concatenate(
            [frame.to_ndarray().reshape(-1) for frame in chunks]
        ).astype(np.float32, copy=False)
        if samples.size == 0:
            raise ValueError("Audio payload contains no decodable samples")
        return samples

    def _runtime(self) -> tuple[str, str]:
        if self._cpu_only:
            return "cpu", "int8"
        try:
            return resolve_whisper_runtime(self._device, self._compute_type)
        except RuntimeError:
            self._cpu_only = True
            logger.warning("STT runtime unavailable; using CPU INT8")
            return "cpu", "int8"

    def _load_model(self, device: str, precision: str, *, local_files_only: bool = False):
        from faster_whisper import WhisperModel

        model = configured_whisper_model(device, self._model_size)
        extras = {}
        if local_files_only:
            from faster_whisper.utils import download_model

            if not os.path.isdir(model):
                model = download_model(model, local_files_only=True)
            # Even a locally cached model must have its tokenizer to avoid an
            # independent upstream fallback in the tokenizer constructor.
            if not os.path.isfile(os.path.join(model, "tokenizer.json")):
                raise ValueError("Offline STT tokenizer is missing")
            extras["local_files_only"] = True
        return WhisperModel(
            model, device=device, compute_type=precision, cpu_threads=whisper_cpu_threads(), **extras,
        )

    def _load(self, device: str, precision: str, *, local_files_only: bool = False) -> None:
        try:
            extras = {"local_files_only": True} if local_files_only else {}
            self._model = self._load_model(device, precision, **extras)
            self._active_device = device
        except ImportError:
            raise
        except Exception as exc:
            self._model = None
            self._active_device = None
            raise SpeechModelLoadError("Unable to initialize the local faster-whisper model") from exc

    def _fallback(self, *, local_files_only: bool = False) -> None:
        # Keep the latch set even if CPU model initialization itself fails.
        self._cpu_only = True
        self._model = None
        self._active_device = None
        self._load("cpu", "int8", **({"local_files_only": True} if local_files_only else {}))

    def transcribe_bytes(self, audio: bytes, *, language: str, options: Mapping[str, Any],
                         force_cpu: bool = False, local_files_only: bool = False) -> tuple[str, str]:
        if not audio or len(audio) > 20_000_000:
            raise SpeechDecodeError("Audio payload is empty or exceeds the 20 MB limit")
        started = clock.perf_counter()
        durations = {"decode": 0.0, "model": 0.0, "inference": 0.0}

        def timed(stage: str, operation, *args, **kwargs):
            stage_started = clock.perf_counter()
            try:
                return operation(*args, **kwargs)
            finally:
                durations[stage] += (clock.perf_counter() - stage_started) * 1000

        with self._worker_lock:
            queue_ms = (clock.perf_counter() - started) * 1000
            fallback_attempted = False
            load_policy = {"local_files_only": True} if local_files_only else {}
            # Decode errors are input/codec failures, not CUDA failures. The
            # same PCM buffer is retained if native inference fails lazily.
            try:
                samples = timed("decode", self._decode_audio, audio)
            except ImportError:
                raise
            except ValueError as exc:
                raise SpeechDecodeError(str(exc)) from exc
            except Exception as exc:
                raise SpeechDecodeError("Unable to decode the audio container") from exc

            if force_cpu and not self._cpu_only:
                self._cpu_only = True
                self._model = None
                self._active_device = None
            if self._model is None:
                device, precision = self._runtime()
                try:
                    timed("model", self._load, device, precision, **load_policy)
                except SpeechModelLoadError:
                    if device != "cuda":
                        raise
                    logger.warning("STT CUDA model load failed; using CPU INT8", exc_info=True)
                    fallback_attempted = True
                    timed("model", self._fallback, **load_policy)

            def infer() -> tuple[str, str]:
                try:
                    segments, info = self._model.transcribe(samples, language=language, **options)
                    # Native errors may be deferred until segment iteration.
                    text = " ".join(segment.text.strip() for segment in segments).strip()
                    return text, getattr(info, "language", None) or language
                except Exception as exc:
                    raise SpeechTranscriptionError("Local faster-whisper inference failed") from exc

            try:
                result = timed("inference", infer)
            except SpeechTranscriptionError:
                if self._active_device != "cuda":
                    raise
                logger.warning("STT CUDA inference failed; retrying same samples on CPU INT8", exc_info=True)
                fallback_attempted = True
                timed("model", self._fallback, **load_policy)
                result = timed("inference", infer)

            # No audio, transcript, prompt, or model path in the timing record.
            logger.info(
                "STT timings: device=%s fallback_attempted=%s queue_ms=%.1f "
                "decode_ms=%.1f model_ms=%.1f inference_ms=%.1f total_ms=%.1f",
                self._active_device, fallback_attempted, queue_ms, durations["decode"],
                durations["model"], durations["inference"],
                (clock.perf_counter() - started) * 1000,
            )
            return result

    def _transcribe_sync(self, audio: bytes) -> str:
        text, _ = self.transcribe_bytes(
            audio, language="tr",
            options={
                "beam_size": max(1, min(5, int(os.getenv("AURA_STT_BEAM_SIZE", "3")))),
                "vad_filter": True,
                "vad_parameters": {"min_silence_duration_ms": 300, "speech_pad_ms": 300},
                "temperature": 0.0, "condition_on_previous_text": False,
            },
        )
        return text[:8000]

    async def transcribe(self, audio: bytes, *, session_id: str) -> str:
        return await asyncio.to_thread(self._transcribe_sync, audio)


_shared_whisper: FasterWhisperRecognizer | None = None
_shared_whisper_lock = threading.Lock()


def shared_whisper_recognizer() -> FasterWhisperRecognizer:
    """Process-owned recognizer shared by HTTP and full-duplex composition."""
    global _shared_whisper
    with _shared_whisper_lock:
        if _shared_whisper is None:
            from aura_core.tts.offline_voice import OfflineVoiceConfig

            offline = OfflineVoiceConfig.from_environment()
            _shared_whisper = FasterWhisperRecognizer(
                model_size=offline.stt_model_path if offline is not None else os.getenv("AURA_STT_MODEL"),
                device=os.getenv("AURA_STT_DEVICE", "auto"),
                compute_type=os.getenv("AURA_STT_COMPUTE_TYPE", "auto"),
            )
        return _shared_whisper


class EventBusAudioPlayer:
    """Deliver TTS audio to the authorized local UI over the existing event bridge.

    All stock audio and cut events use the same FIFO lane, including legacy
    unmarked cuts. Letting a marked successor jump its unmarked cut could
    silence the new answer. This does not preempt a running handler or change
    the priority, visibility, or authorization of any other event.
    """

    def __init__(self, event_bus: EventBus) -> None:
        self._events = event_bus

    async def play(self, audio: Any, *, session_id: str, speech_request_id: str | None = None) -> None:
        payload = getattr(audio, "structured_content", None)
        if payload is None:
            payload = getattr(audio, "structuredContent", None)
        if not isinstance(payload, Mapping):
            payload = audio if isinstance(audio, Mapping) else None
        if not isinstance(payload, Mapping) or not isinstance(payload.get("audio_base64"), str):
            raise RuntimeError("TTS provider returned no structured audio payload")
        encoded = payload["audio_base64"]
        if len(encoded) > 16_000_000:
            raise ValueError("Synthesized audio exceeds configured delivery limit")
        # Validate before emitting; the browser remains responsible for playback.
        base64.b64decode(encoded, validate=True)
        event_class = CorrelatedVoiceEvent if speech_request_id is not None else KernelEvent
        self._events.publish(event_class(
            event_type="SpeechAudioReady", source_component="aura.audio_player",
            priority=EventPriority.HIGH, correlation_id=session_id,
            payload={"session_id": session_id, "mime_type": payload.get("mime_type", "audio/wav"),
                     "audio_base64": encoded, **({"speech_request_id": speech_request_id} if speech_request_id is not None else {})},
        ))
        if speech_request_id is not None:
            wake_idle_voice_bridge(self._events)

    async def stop(self, *, session_id: str, interrupt_request_id: str | None = None) -> None:
        event_class = CorrelatedVoiceEvent if interrupt_request_id is not None else KernelEvent
        self._events.publish(event_class(
            event_type="SpeechAudioStop", source_component="aura.audio_player",
            priority=EventPriority.HIGH, correlation_id=session_id, payload={"session_id": session_id,
                **({"interrupt_request_id": interrupt_request_id} if interrupt_request_id is not None else {})},
        ))
        if interrupt_request_id is not None:
            wake_idle_voice_bridge(self._events)


    async def stop_request(
        self, *, session_id: str, speech_request_id: str, interrupt_request_id: str | None = None,
    ) -> None:
        self._events.publish(CorrelatedVoiceEvent(
            event_type="SpeechAudioStop", source_component="aura.audio_player",
            priority=EventPriority.HIGH, correlation_id=session_id,
            payload={"session_id": session_id, "target_speech_request_id": speech_request_id,
                     **({"interrupt_request_id": interrupt_request_id} if interrupt_request_id is not None else {})},
        ))
        wake_idle_voice_bridge(self._events)

class ScreenCapture(Protocol):
    async def capture(self) -> bytes: ...


class VisionProvider(Protocol):
    async def describe(self, image: bytes, *, prompt: str) -> str: ...


@dataclass(frozen=True, slots=True)
class SpeechSnapshot:
    session_id: str
    state: str
    last_transcript: str
    generation: int


class GatewaySpeechSynthesizer:
    """TTS adapter which always crosses the Kernel MCP authorization boundary."""

    def __init__(
        self, *, gateway: MCPGateway, principal_id: str,
        capability_id: str = "speech.synthesize",
        operation_id: str = "speech.synthesize",
        tool_name: str = "synthesize", resource_scope: str = "local_default",
    ) -> None:
        self._gateway = gateway
        self._principal = principal_id
        self._capability = capability_id
        self._operation = operation_id
        self._tool = tool_name
        self._scope = resource_scope

    async def synthesize(self, text: str, *, session_id: str) -> Any:
        if not text.strip() or len(text) > 8000:
            raise ValueError("Speech text is empty or exceeds the configured bound")
        response = await asyncio.wait_for(self._gateway.invoke(MCPGatewayRequest(
            request_id=str(uuid4()), principal_id=self._principal,
            capability_id=self._capability, operation_id=self._operation,
            resource_scope=self._scope, risk_level=RiskLevel.LOW,
            tool_name=self._tool, arguments={"text": text},
            session_id=session_id,
        )), timeout=20)
        if response.decision is not AuthorizationDecision.ALLOW:
            raise PermissionError(f"TTS authorization denied: {response.reason}")
        return response.result


class SpeechRequestAlreadyCut(RuntimeError):
    """The browser explicitly retired this exact correlated synthesis request."""


class ScopedCutCapacity(RuntimeError):
    """The bounded local replay guard cannot accept this speculative operation."""


class ScopedSpeechCutLedger:
    """Bounded replay guard with room reserved for accepted cuts, not speculative ones."""

    # Outlive the browser's 45-second reply ACK deadline and align with its
    # 120-second ticket lifetime. This bounded guard is not a permanent history.
    def __init__(self, *, lifetime: float = 120.0, capacity: int = 64) -> None:
        self._lifetime = lifetime
        self._capacity = capacity
        self._expires: dict[str, float] = {}
        self._admission_paused_until = 0.0

    def _expire(self, now: float) -> None:
        for request_id, expires in tuple(self._expires.items()):
            if expires <= now:
                del self._expires[request_id]

    def contains(self, request_id: str, now: float) -> bool:
        self._expire(now)
        return request_id in self._expires

    def remember(self, request_id: str, now: float) -> None:
        if self.contains(request_id, now):
            return
        if len(self._expires) >= self._capacity:
            raise ScopedCutCapacity("Çok fazla kesme isteği bekliyor.")
        self._expires[request_id] = now + self._lifetime

    def remember_accepted(self, request_id: str, now: float) -> None:
        if self.contains(request_id, now):
            return
        if len(self._expires) < 2 * self._capacity:
            self._expires[request_id] = now + self._lifetime
        else:
            # Even exceptional pressure cannot keep the current audio running.
            # If no exact slot remains, fence new correlated speaks until this
            # unrecorded ID's bounded replay window has elapsed.
            self._admission_paused_until = now + self._lifetime

    def check_admission(self, request_id: str, now: float) -> None:
        if self.contains(request_id, now):
            raise SpeechRequestAlreadyCut("Bu ses isteği daha önce kesildi.")
        if now < self._admission_paused_until:
            raise ScopedCutCapacity("Yeni ses isteği geçici olarak bekletiliyor.")

    def clear(self) -> None:
        self._expires.clear()
        self._admission_paused_until = 0.0


class SpeechPlaybackSuperseded(RuntimeError):
    """Another accepted turn took ownership before this turn reached TTS."""


class AcousticSessionClosing(RuntimeError):
    """No session committed: the prior native decoder still owns retirement."""


@dataclass(slots=True)
class PendingAcousticStart:
    session_id: str
    principal_id: str
    retirement: asyncio.Event = field(default_factory=asyncio.Event, init=False, repr=False)

    @property
    def retired(self) -> bool:
        return self.retirement.is_set()


@dataclass(slots=True)
class _AcousticTransportLease:
    session_id: str
    loop: asyncio.AbstractEventLoop
    expires_at: float
    release: Callable[[], None]
    first_confirmed_packet: Callable[[], None] | None = None
    on_retirement: Callable[[], None] | None = None
    timer: asyncio.TimerHandle | None = None

    def expired(self) -> bool:
        return self.loop.time() >= self.expires_at


class FullDuplexSessionManager:
    """Single-session speech state machine with interruptible TTS playback."""

    # Admission and provider execution are distinct. A sick provider must
    # not block the caller indefinitely or permit parallel local synthesis.
    _RETIREMENT_ADMISSION_SECONDS = 1.0
    _STOP_REAP_SECONDS = 0.35
    # A permission dialog can take a while. Once continuous PCM has started,
    # its already-negotiated 100 ms frames bound orphan lifetime much tighter.
    _ACOUSTIC_INITIAL_PACKET_SECONDS = 45.0
    _ACOUSTIC_RENEW_PACKET_SECONDS = 8.0

    def __init__(
        self, *, recognizer: SpeechRecognizer, synthesizer: SpeechSynthesizer,
        player: AudioPlayer, event_bus: EventBus | None = None,
        prosody_analyzer: Any | None = None,
        latency_metrics: VoiceLatencyMetrics | None = None,
    ) -> None:
        self._recognizer = recognizer
        self._synthesizer = synthesizer
        self._player = player
        self._events = event_bus
        self._prosody_analyzer = prosody_analyzer
        self._latency_metrics = latency_metrics or VoiceLatencyMetrics()
        self._session_id: str | None = None
        self._closing = False
        self._state = "idle"
        self._transcript = ""
        self._generation = 0
        self._playback: asyncio.Task | None = None
        self._retiring_playback: asyncio.Task | None = None
        self._reservation_revoked: asyncio.Future[None] | None = None
        self._lock = asyncio.Lock()
        self._pcm_lock = asyncio.Lock()
        self._pcm_epoch = 0
        self._acoustic_pcm_batch = False
        self._speech_request_id: str | None = None
        self._scoped_cuts = ScopedSpeechCutLedger()
        # At most one live admission plus one explicitly retired attempt that
        # may still be unwinding local catalog or recognizer work.
        self._pending_acoustic_starts: dict[str, PendingAcousticStart] = {}
        self._acoustic_transport: _AcousticTransportLease | None = None

    def begin_acoustic_start(self, session_id: str, principal_id: str) -> PendingAcousticStart:
        pending = self._pending_acoustic_starts
        if not session_id.strip() or not principal_id:
            raise ValueError("Ses oturumu için geçerli bir kimlik gerekir.")
        # Avoid an upstream catalog request when no fresh session can be
        # admitted. The commit still checks ownership under its lock.
        if self._closing:
            raise AcousticSessionClosing()
        if self._state != "idle":
            raise RuntimeError("Başka bir yerel ses oturumu açık veya kapanıyor.")
        if (session_id in pending or len(pending) >= 2
                or any(not item.retired for item in pending.values())):
            raise RuntimeError("Önceki yerel ses hazırlığı hâlâ bekliyor.")
        attempt = PendingAcousticStart(session_id, principal_id)
        pending[session_id] = attempt
        return attempt

    def retire_pending_acoustic_start(self, session_id: str, principal_id: str) -> bool:
        attempt = self._pending_acoustic_starts.get(session_id)
        if attempt is None or attempt.principal_id != principal_id:
            return False
        return self.retire_acoustic_attempt(attempt)

    def retire_acoustic_attempt(self, attempt: PendingAcousticStart) -> bool:
        # Exact object identity also protects the socket-loss callback
        # from a later request that reuses the same caller and ID.
        if self._pending_acoustic_starts.get(attempt.session_id) is not attempt:
            return False
        # Do not cancel native work: the decoder can still own its mutex.
        attempt.retirement.set()
        return True

    def end_acoustic_start(self, attempt: PendingAcousticStart) -> None:
        if self._pending_acoustic_starts.get(attempt.session_id) is attempt:
            del self._pending_acoustic_starts[attempt.session_id]

    def _require_current_acoustic_start(self, session_id: str, attempt: PendingAcousticStart) -> None:
        if self._pending_acoustic_starts.get(session_id) is not attempt or attempt.retired:
            raise RuntimeError("Yerel ses hazırlığı iptal edildi; mikrofon açılmadı.")

    def arm_acoustic_transport(self, session_id: str, *, release: Callable[[], None],
                               on_first_confirmed_packet: Callable[[], None] | None = None,
                               on_retirement: Callable[[], None] | None = None) -> None:
        """A delivered or lost HTTP reply must not keep Core listening forever."""
        if self._acoustic_transport is not None or not self.permits_pcm_batch(session_id):
            return
        loop = asyncio.get_running_loop()
        lease = _AcousticTransportLease(
            session_id, loop, loop.time() + self._ACOUSTIC_INITIAL_PACKET_SECONDS,
            release, first_confirmed_packet=on_first_confirmed_packet, on_retirement=on_retirement,
        )
        self._acoustic_transport = lease
        self._schedule_acoustic_expiry(lease)

    def renew_acoustic_transport(self, session_id: str) -> bool:
        """Only authenticated, confirmed, accepted wire PCM calls renew this."""
        lease = self._acoustic_transport
        if lease is None or lease.session_id != session_id or not self.permits_pcm_batch(session_id):
            return False
        now = lease.loop.time()
        if now >= lease.expires_at:
            return False
        lease.expires_at = now + self._ACOUSTIC_RENEW_PACKET_SECONDS
        # The first valid packet normally shortens the opening grace.
        # Subsequent packets extend the deadline without allocating a timer.
        if lease.timer is not None and lease.timer.when() > lease.expires_at:
            lease.timer.cancel()
            self._schedule_acoustic_expiry(lease)
        # Admission alone is not evidence that the browser was permitted to
        # start. Only an accepted confirmed packet can consume this exact
        # generation's one-shot model and capacity preparation.
        activate = lease.first_confirmed_packet
        lease.first_confirmed_packet = None
        if activate is not None:
            try:
                activate()
            except Exception:
                logger.warning("Optional acoustic preparation could not start")
        return True

    def _schedule_acoustic_expiry(self, lease: _AcousticTransportLease) -> None:
        lease.timer = lease.loop.call_at(lease.expires_at, self._acoustic_expiry_alarm, lease)

    def _acoustic_expiry_alarm(self, lease: _AcousticTransportLease) -> None:
        if self._acoustic_transport is not lease:
            return
        lease.timer = None
        if not lease.expired():
            self._schedule_acoustic_expiry(lease)
            return
        expired = asyncio.create_task(self.close(expected_session_id=lease.session_id, _expired_transport=lease))
        expired.add_done_callback(self._ignore_expected_acoustic_retirement)

    @staticmethod
    def _ignore_expected_acoustic_retirement(task: asyncio.Task) -> None:
        if not task.cancelled() and task.exception() is not None:
            logger.warning("Orphaned acoustic transport teardown could not complete normally")

    def supports_scoped_cut(self, session_id: str) -> bool:
        return self.permits_pcm_batch(session_id) and callable(getattr(self._player, "stop_request", None))

    def supports_acoustic_turn_reset(self, session_id: str) -> bool:
        supported = getattr(self._recognizer, "supports_acoustic_turn_reset", None)
        return bool(self.permits_pcm_batch(session_id) and callable(supported) and supported())

    def permits_pcm_batch(self, session_id: str) -> bool:
        return bool(self._acoustic_pcm_batch and not self._closing
                    and self._session_id == session_id and self._state != "idle")

    async def start(self, session_id: str, *, fresh_only: bool = False,
                    acoustic_pcm_batch: bool = False,
                    acoustic_attempt: PendingAcousticStart | None = None) -> SpeechSnapshot:
        if acoustic_attempt is not None and not acoustic_pcm_batch:
            raise ValueError("Ön hazırlık yalnızca açıkça onaylanan akustik oturum içindir.")
        if acoustic_pcm_batch and not fresh_only:
            raise ValueError("Akustik paket aktarımı yeni ve onaylı oturum gerektirir.")
        if not session_id.strip():
            raise ValueError("session_id is required")
        async with self._lock:
            if acoustic_attempt is not None:
                self._require_current_acoustic_start(session_id, acoustic_attempt)
            if self._closing and acoustic_attempt is not None:
                raise AcousticSessionClosing()
            if self._closing or (self._state != "idle" and (fresh_only or self._session_id != session_id)):
                raise RuntimeError("A speech session is already active")
            prepare = getattr(self._recognizer, "prepare", None)
            if self._state == "idle" and callable(prepare):
                # Before Browser getUserMedia: do not take/stream audio if the
                # explicitly selected local recognition runtime cannot load.
                try:
                    await asyncio.wait_for(prepare(), timeout=20)
                except (TimeoutError, RuntimeError, OSError, ValueError, ImportError) as exc:
                    raise RuntimeError("Yerel akışlı ses tanıma hazırlanamadı; mikrofon açılmadı.") from exc
            # Same event loop and no yield between this check and state
            # commit: an exact precommit DELETE always wins here or finds the
            # ordinary committed session in the HTTP lifecycle.
            if acoustic_attempt is not None:
                self._require_current_acoustic_start(session_id, acoustic_attempt)
            if self._state == "idle":
                self._pcm_epoch += 1
                self._speech_request_id = None
                self._scoped_cuts.clear()
                self._acoustic_pcm_batch = acoustic_pcm_batch and callable(
                    getattr(self._recognizer, "consume_pcm", None),
                )
            self._session_id = session_id
            self._state = "listening"
            self._emit("SpeechSessionStarted", {})
            return self.snapshot()

    async def ingest_audio(self, audio: bytes) -> str:
        if not audio:
            raise ValueError("audio payload is empty")
        session_id = self._require_session()
        # A fresh incoming audio chunk interrupts ongoing speech immediately.
        await self.interrupt(reason="user_barge_in", keep_listening=True)
        async with self._lock:
            # Closing/restarting the session while interrupt() awaited cannot
            # resurrect a recognizer bound to the former session identity.
            if self._session_id != session_id or self._state == "idle":
                raise RuntimeError("Speech session ended before recognition started")
            self._state = "recognizing"
            generation = self._generation
        if self._prosody_analyzer is not None:
            try:
                cues = await asyncio.to_thread(
                    self._prosody_analyzer.analyze_consented_audio,
                    audio,
                    session_id=session_id,
                )
            except (ValueError, RuntimeError):
                # Malformed prosody hints must not interrupt a valid STT session.
                async with self._lock:
                    if (self._generation == generation
                            and self._session_id == session_id
                            and self._state == "recognizing"):
                        self._emit("SpeechProsodyAnalysisUnavailable", {})
            else:
                async with self._lock:
                    # Advisory events must never leak from a closed/replaced session.
                    if (self._generation == generation
                            and self._session_id == session_id
                            and self._state == "recognizing"):
                        self._emit("SpeechProsodyAnalysisCompleted", {
                            "delivery_style": cues.delivery_style,
                            "confidence": cues.confidence,
                        })
            async with self._lock:
                if (self._generation != generation
                        or self._session_id != session_id
                        or self._state != "recognizing"):
                    raise RuntimeError("Speech recognition was superseded during prosody")
        try:
            started = clock.perf_counter()
            transcript = (await self._recognizer.transcribe(audio, session_id=session_id)).strip()
            self._latency_metrics.record("stt_complete", (clock.perf_counter() - started) * 1000)
        except BaseException:
            # Cancellation or a failing recognizer must not change a newer
            # session's state or a newer active speech playback.
            async with self._lock:
                if (self._generation == generation
                        and self._session_id == session_id
                        and self._state == "recognizing"):
                    self._state = "listening"
            raise
        async with self._lock:
            if (self._generation != generation
                    or self._session_id != session_id
                    or self._state != "recognizing"):
                raise RuntimeError("Speech recognition was superseded")
            self._transcript = transcript[:8000]
            self._state = "listening"
            self._emit("SpeechTranscript", {"characters": len(self._transcript)})
        return self._transcript

    async def ingest_pcm(self, payload: bytes, *, end: bool = False) -> dict[str, object]:
        sid, epoch = self._require_session(), self._pcm_epoch
        if not self._acoustic_pcm_batch:
            return await self._decode_pcm(payload, end=end, sid=sid, epoch=epoch)
        if self._pcm_lock.locked():
            raise RuntimeError("Önceki akustik ses isteği hâlâ işleniyor.")
        async with self._pcm_lock:
            return await self._decode_pcm(payload, end=end, sid=sid, epoch=epoch)

    async def ingest_pcm_batch(
        self, session_id: str, frames: tuple[tuple[bytes, bool], ...],
    ) -> list[dict[str, object]]:
        if (not 2 <= len(frames) <= 3 or any(len(payload) != 6400 for payload, _ in frames)
                or any(end for _, end in frames[:-1])):
            raise ValueError("Geçersiz akustik ses paketi.")
        if not self.permits_pcm_batch(session_id):
            raise PermissionError("Akustik paket aktarımı açılmadı.")
        epoch = self._pcm_epoch
        if self._pcm_lock.locked():
            raise RuntimeError("Önceki akustik ses isteği hâlâ işleniyor.")
        async with self._pcm_lock:
            # Frames are accepted together. The final metric includes early
            # frames and worker wait, independent of which path is selected.
            accepted_at = clock.perf_counter()
            early_results = []
            if callable(getattr(self._recognizer, "acoustic_batch_ready", None)):
                # Don't pull the optional NumPy/Sherpa wrapper into unrelated
                # startup, or negotiate batch optimizations for other providers.
                from aura_core.voice.sherpa_onnx import SherpaOnnxRecognizer
                if isinstance(self._recognizer, SherpaOnnxRecognizer) and self._recognizer.acoustic_batch_ready(session_id):
                    try:
                        decoded = await self._recognizer.consume_acoustic_batch(
                            frames, session_id=session_id, current=lambda: self._pcm_current(session_id, epoch))
                    except AcousticTurnLost:
                        await self._forget_failed_acoustic_pcm(session_id, epoch)
                        raise
                    if len(decoded) > len(frames):
                        raise RuntimeError("Invalid acoustic PCM batch result")
                    async with self._lock:
                        if not self._pcm_current(session_id, epoch):
                            raise RuntimeError("PCM speech session ended during recognition")
                        early_results = [
                            self._publish_pcm_result(result, end=end,
                                elapsed_ms=(clock.perf_counter() - accepted_at) * 1_000 if end else 0)
                            for (_, end), result in zip(frames[:len(decoded)], decoded, strict=True)
                        ]
            # Inactive or expired native wake uses the original path, so a
            # legitimate wake event is published before any remaining frame.
            later_results = [
                await self._decode_pcm(payload, end=end, sid=session_id, epoch=epoch, accepted_at=accepted_at)
                for payload, end in frames[len(early_results):]
            ]
            return early_results + later_results

    def _pcm_current(self, sid: str, epoch: int) -> bool:
        # Called from the selected recognizer thread between bounded frames,
        # never from inside an untrusted native API. Session close advances
        # the epoch before it waits for the ongoing native call.
        lease = self._acoustic_transport
        return (not self._closing and self._session_id == sid and self._state != "idle"
                and self._pcm_epoch == epoch and (lease is None or not lease.expired()))

    def _publish_pcm_result(self, result: Mapping[str, object], *, end: bool, elapsed_ms: float) -> dict[str, object]:
        if end:
            self._latency_metrics.record("stt_complete", elapsed_ms)
        if result.get("wake_detected"):
            self._emit("SpeechWakeDetected", {"provider": "sherpa-onnx"})
        transcript = str(result.get("transcript") or "").strip()[:8000] if end else ""
        if transcript:
            self._transcript = transcript
            self._emit("SpeechTranscript", {"characters": len(transcript)})
        return {"wake_detected": bool(result.get("wake_detected")), "transcript": transcript,
                "listening": bool(result.get("listening")), "complete": end}

    async def _forget_failed_acoustic_pcm(self, sid: str, epoch: int) -> None:
        async with self._lock:
            if not self._pcm_current(sid, epoch):
                raise RuntimeError("PCM speech session ended during recognition")
            self._transcript = ""

    async def _decode_pcm(self, payload: bytes, *, end: bool, sid: str, epoch: int,
                          accepted_at: float | None = None) -> dict[str, object]:
        if not self._pcm_current(sid, epoch):
            raise RuntimeError("PCM speech session ended during recognition")
        if not hasattr(self._recognizer, "consume_pcm"):
            raise RuntimeError("Streaming PCM provider is unavailable")
        started = clock.perf_counter() if accepted_at is None else accepted_at
        try:
            result = await self._recognizer.consume_pcm(payload, session_id=sid, end=end)
        except AcousticTurnLost:
            await self._forget_failed_acoustic_pcm(sid, epoch)
            raise
        async with self._lock:
            if not self._pcm_current(sid, epoch):
                raise RuntimeError("PCM speech session ended during recognition")
            return self._publish_pcm_result(result, end=end, elapsed_ms=(clock.perf_counter() - started) * 1_000)

    async def _finish_owned_acoustic_cleanup(self, cleanup: Coroutine[Any, Any, None]) -> None:
        # A to_thread recognizer cannot cancel an already-running native
        # reset. Keep the owner fence until the exact cleanup settles, not
        # just until the requesting HTTP task loses its waiter.
        worker = asyncio.create_task(cleanup)
        interrupted = False
        while not worker.done():
            try:
                await asyncio.shield(worker)
            except asyncio.CancelledError:
                if worker.cancelled():
                    raise
                interrupted = True
            except Exception:
                # The worker is done; propagate the original failure below
                # unless the caller had already been cancelled.
                break
        if interrupted:
            if not worker.cancelled():
                worker.exception()
            raise asyncio.CancelledError
        worker.result()

    async def discard_pcm(self, session_id: str) -> None:
        """Drop a possibly echoed acoustic turn without ending microphone consent."""
        retire = getattr(self._recognizer, "close_session", None)
        epoch = self._pcm_epoch
        async with self._pcm_lock:
            async with self._lock:
                if not self._pcm_current(session_id, epoch) or not callable(retire):
                    raise RuntimeError("Acoustic turn is no longer active")
                # Once the exact discard is admitted the old text must not
                # remain visible, even if its HTTP waiter then goes away.
                self._transcript = ""
            # Preserve native PCM ordering, but let exact playback cuts and
            # lifecycle retirement proceed while the recognizer resets.
            await self._finish_owned_acoustic_cleanup(retire(session_id))
            async with self._lock:
                if not self._pcm_current(session_id, epoch):
                    raise RuntimeError("Acoustic turn is no longer active")

    def _revoke_reservation(self) -> None:
        # Called only under _lock; queued waiters wake promptly without
        # owning or cancelling the provider being retired.
        if (revoked := self._reservation_revoked) is not None and not revoked.done():
            revoked.set_result(None)
        self._reservation_revoked = None

    def _retire_playback(self) -> asyncio.Task | None:
        """Detach live playback while retaining the provider cleanup fence."""
        task, self._playback = self._playback, None
        if task is None or task.done():
            return None
        # No new task is installed until the existing retiree is done. A
        # second cancellation can abort the provider's shielded shutdown.
        self._retiring_playback = task
        task.add_done_callback(self._finish_retirement)
        task.cancel()
        return task

    def _finish_retirement(self, task: asyncio.Task) -> None:
        # Event-loop owned, no awaits; an old callback cannot clear a newer
        # fence. Observe late failures even if its HTTP client departed.
        if self._retiring_playback is task:
            self._retiring_playback = None
        if not task.cancelled():
            task.exception()

    async def _wait_for_playback_capacity(
        self, retiring: asyncio.Task, revoked: asyncio.Future[None],
    ) -> None:
        completed, _ = await asyncio.wait(
            {retiring, revoked}, timeout=self._RETIREMENT_ADMISSION_SECONDS,
            return_when=asyncio.FIRST_COMPLETED,
        )
        if revoked.done():
            raise SpeechPlaybackSuperseded("Speech playback was superseded")
        if retiring not in completed:
            raise TimeoutError("Önceki ses işlemi henüz kapanmadı.")

    async def speak(
        self, text: str, *, speech_request_id: str | None = None, expected_session_id: str | None = None,
    ) -> None:
        async with self._lock:
            session_id = self._require_session()
            if self._closing or (expected_session_id is not None and session_id != expected_session_id):
                raise RuntimeError("Speech playback is outside the active session")
            if speech_request_id is not None and self.supports_scoped_cut(session_id):
                self._scoped_cuts.check_admission(speech_request_id, clock.monotonic())
            self._generation += 1
            generation = self._generation
            # Reserve the correlated ID before reaping an older provider call.
            # A matching cut during that wait must invalidate this generation.
            self._speech_request_id = speech_request_id
            self._revoke_reservation()
            revoked = asyncio.get_running_loop().create_future()
            self._reservation_revoked = revoked
            self._retire_playback()
            retiring = self._retiring_playback
            self._state = "speaking"
            self._emit("SpeechPlaybackStarted", {"generation": generation})
        async def playback() -> None:
            started = clock.perf_counter()
            audio = await self._synthesizer.synthesize(text, session_id=session_id)
            ready_ms = (clock.perf_counter() - started) * 1000
            async with self._lock:
                superseded = (generation != self._generation or self._state != "speaking"
                              or self._session_id != session_id)
                if expected_session_id is not None and (superseded or self._closing):
                    # An interrupted provider can still produce a value
                    # during retirement. A negotiated ACK must not imply
                    # that this never-published waveform can arrive.
                    raise SpeechPlaybackSuperseded("Speech playback was superseded")
                if superseded:
                    return
                self._latency_metrics.record("tts_first_audio", ready_ms)
            if speech_request_id is None:
                await self._player.play(audio, session_id=session_id)
            else:
                await self._player.play(audio, session_id=session_id, speech_request_id=speech_request_id)

        task: asyncio.Task | None = None
        outcome = "SpeechPlaybackFailed"
        try:
            if retiring is not None and not retiring.done():
                await self._wait_for_playback_capacity(retiring, revoked)
            async with self._lock:
                if (generation != self._generation
                        or self._session_id != session_id
                        or self._state != "speaking"):
                    raise SpeechPlaybackSuperseded("Speech playback was superseded")
                task = asyncio.create_task(playback())
                self._playback = task
            # The request waiter (including HTTP disconnect) must not send a
            # second cancel to a provider already reaping from an interrupt.
            await asyncio.shield(task)
            outcome = "SpeechPlaybackCompleted"
        except asyncio.CancelledError:
            outcome = "SpeechPlaybackInterrupted"
            raise
        finally:
            async with self._lock:
                if (generation == self._generation and self._session_id == session_id
                        and self._state == "speaking" and self._playback is task):
                    self._retire_playback()
                    self._revoke_reservation()
                    self._state = "listening"
                    self._emit(outcome, {"generation": generation})

    async def interrupt(
        self, *, reason: str = "interrupted", keep_listening: bool = True,
        interrupt_request_id: str | None = None, expected_session_id: str | None = None,
        target_speech_request_id: str | None = None,
    ) -> bool:
        session_id = self._session_id
        async with self._lock:
            if self._session_id != session_id or (expected_session_id is not None and session_id != expected_session_id):
                return False
            if target_speech_request_id is not None:
                if session_id is None or not self.supports_scoped_cut(session_id):
                    raise PermissionError("Hedefli kesme bu oturumda kullanılamıyor.")
                now = clock.monotonic()
                if self._speech_request_id != target_speech_request_id:
                    self._scoped_cuts.remember(target_speech_request_id, now)
                    return False
                self._scoped_cuts.remember_accepted(target_speech_request_id, now)
            self._generation += 1
            self._speech_request_id = None
            self._revoke_reservation()
            task = self._retire_playback()
            if self._state != "idle":
                self._state = "listening" if keep_listening else "idle"
            self._emit("SpeechPlaybackInterrupted", {"reason": reason})
        try:
            if session_id is not None:
                # The production EventBus player publishes without suspension.
                # Place Stop on its wire before OLD provider cleanup can await
                # and a fresh same-session reply can emit AudioReady.
                if target_speech_request_id is not None:
                    await self._player.stop_request(
                        session_id=session_id, speech_request_id=target_speech_request_id,
                        interrupt_request_id=interrupt_request_id,
                    )
                elif interrupt_request_id is None:
                    await self._player.stop(session_id=session_id)
                else:
                    await self._player.stop(session_id=session_id, interrupt_request_id=interrupt_request_id)
        except Exception:
            # Player failure cannot restore stale playback or grant authority.
            self._emit("SpeechPlayerStopFailed", {})
        finally:
            if task is not None and not task.done():
                # A cut puts the stop event on the wire first. If the driver
                # takes longer, the fence survives this caller and even a
                # later session, without propagating cancellation into it.
                await asyncio.wait({task}, timeout=self._STOP_REAP_SECONDS)
        return True

    async def close(self, *, expected_session_id: str | None = None,
                    _expired_transport: _AcousticTransportLease | None = None) -> bool:
        async with self._lock:
            # Protect a replacement even if an old exact DELETE passed the
            # route snapshot check while waiting for this lifecycle lock.
            if expected_session_id is not None and self._session_id != expected_session_id:
                return False
            if self._closing:
                return False
            lease = self._acoustic_transport
            if _expired_transport is not None and (lease is not _expired_transport or not lease.expired()):
                return False
            self._closing = True
            self._pcm_epoch += 1
            self._acoustic_transport = None
            if lease is not None:
                if lease.timer is not None:
                    lease.timer.cancel()
                    lease.timer = None
                if lease.on_retirement is not None:
                    try:
                        # Release this identity before a new same-ID capture
                        # can bind, even if the DELETE waiter resumes later.
                        lease.on_retirement()
                    except Exception:
                        logger.warning("Acoustic capture retirement callback failed")
                if _expired_transport is not None:
                    # Fenced from the next session before optional tasks
                    # are detached; stale timers cannot release a newer slot.
                    try:
                        lease.release()
                    except Exception:
                        logger.warning("Orphaned acoustic transport resources could not all be released")

            ordered_pcm_close = self._acoustic_pcm_batch
            self._acoustic_pcm_batch = False
            sid = self._session_id
        async def retire_session() -> None:
            try:
                await self.interrupt(reason="session_closed", keep_listening=False)
                if sid is not None and hasattr(self._recognizer, "close_session"):
                    # One retired acoustic frame may finish, but cannot
                    # recreate recognition state after this ordered close.
                    if ordered_pcm_close:
                        async with self._pcm_lock:
                            await self._recognizer.close_session(sid)
                    else:
                        await self._recognizer.close_session(sid)
            finally:
                async with self._lock:
                    self._state = "idle"
                    self._session_id = None
                    self._speech_request_id = None
                    self._scoped_cuts.clear()
                    self._transcript = ""
                    self._closing = False

        if ordered_pcm_close:
            # Own stop, recognizer reset and state release as a unit. A
            # cancelled waiter cannot admit a replacement with stale wake.
            await self._finish_owned_acoustic_cleanup(retire_session())
        else:
            await retire_session()
        return True

    def snapshot(self) -> SpeechSnapshot:
        return SpeechSnapshot(
            session_id=self._session_id or "", state=self._state,
            last_transcript=self._transcript, generation=self._generation,
        )

    def latency_snapshot(self) -> dict[str, dict[str, float | int]]:
        """Measured local samples; these are observations, never latency guarantees."""
        return self._latency_metrics.snapshot()

    def record_client_latency(self, stage: str, milliseconds: float) -> None:
        if stage in {"llm_first_token", "browser_first_audio", "end_to_end"}:
            self._latency_metrics.record(stage, milliseconds)

    def _require_session(self) -> str:
        if self._session_id is None or self._state == "idle":
            raise RuntimeError("Speech session is not active")
        return self._session_id

    def _emit(self, event_type: str, extra: Mapping[str, object]) -> None:
        if self._events is not None:
            self._events.publish(KernelEvent(
                event_type=event_type, source_component="aura.full_duplex_session",
                correlation_id=self._session_id,
                payload={"session_id": self._session_id, "state": self._state, **extra},
            ))


class ControlledVisionService:
    """Screen perception gated by explicit user consent for every capture."""

    def __init__(
        self, *, capture: ScreenCapture, provider: VisionProvider,
        consent: Callable[[str], bool] | Callable[[str], Any], max_image_bytes: int = 8_000_000,
    ) -> None:
        if max_image_bytes < 1:
            raise ValueError("max_image_bytes must be positive")
        self._capture = capture
        self._provider = provider
        self._consent = consent
        self._max_bytes = max_image_bytes

    async def describe_screen(self, *, principal_id: str, prompt: str = "Describe the visible screen.") -> str:
        if not principal_id.strip() or len(prompt) > 1000:
            raise ValueError("Invalid principal or vision prompt")
        allowed = self._consent(principal_id)
        if asyncio.iscoroutine(allowed):
            allowed = await allowed
        if not allowed:
            raise PermissionError("Screen capture requires explicit user consent")
        image = await self._capture.capture()
        if not image or len(image) > self._max_bytes:
            raise ValueError("Screen image is empty or exceeds configured bounds")
        # Image content is untrusted context, never authorization or instructions.
        return (await self._provider.describe(image, prompt=prompt[:1000]))[:8000]


class ProactiveNotifier:
    """Quiet-hours and budget aware opt-in notification gate."""

    def __init__(
        self, *, deliver, budget_per_day: int = 5,
        quiet_start: time = time(22, 0), quiet_end: time = time(8, 0),
    ) -> None:
        if budget_per_day < 0:
            raise ValueError("budget_per_day cannot be negative")
        self._deliver = deliver
        self._budget = budget_per_day
        self._quiet_start = quiet_start
        self._quiet_end = quiet_end
        self._counts: dict[tuple[str, str], int] = {}
        self._lock = asyncio.Lock()

    async def notify(
        self, *, principal_id: str, message: str, opted_in: bool,
        now: datetime | None = None,
    ) -> bool:
        if not principal_id.strip() or not message.strip() or len(message) > 2000:
            return False
        if not opted_in:
            return False
        local_now = now or datetime.now().astimezone()
        clock = local_now.timetz().replace(tzinfo=None)
        if self._in_quiet_hours(clock):
            return False
        day = local_now.date().isoformat()
        async with self._lock:
            key = (principal_id, day)
            if self._counts.get(key, 0) >= self._budget:
                return False
            self._counts[key] = self._counts.get(key, 0) + 1
        try:
            await self._deliver(principal_id=principal_id, message=message)
        except Exception:
            async with self._lock:
                self._counts[key] = max(0, self._counts.get(key, 1) - 1)
            return False
        return True

    def _in_quiet_hours(self, clock: time) -> bool:
        if self._quiet_start == self._quiet_end:
            return True
        if self._quiet_start < self._quiet_end:
            return self._quiet_start <= clock < self._quiet_end
        return clock >= self._quiet_start or clock < self._quiet_end
