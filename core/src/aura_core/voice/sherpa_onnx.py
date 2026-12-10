"""Independent sherpa-onnx KWS and streaming transducer ASR.

Only owner-provisioned models are accepted. Input is float32 mono PCM at
16kHz, in bounded 100ms chunks. KWS never feeds its wake audio back into ASR.
No remote calls or automatic model downloads occur in the provider.
"""
from __future__ import annotations

import asyncio
import importlib.util
from importlib.metadata import PackageNotFoundError, version
import io
import os
import re
import threading
import time
import numpy as np
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, TypeVar

from aura_core.voice import AcousticTurnLost


def _path(key: str) -> Path | None:
    value = os.getenv(key, "").strip()
    return Path(value).expanduser() if value else None


@dataclass(frozen=True, slots=True)
class SherpaOnnxConfig:
    enabled: bool
    license_accepted: bool
    kws_tokens_path: Path | None
    kws_encoder_path: Path | None
    kws_decoder_path: Path | None
    kws_joiner_path: Path | None
    kws_keywords_path: Path | None
    asr_tokens_path: Path | None
    asr_encoder_path: Path | None
    asr_decoder_path: Path | None
    asr_joiner_path: Path | None
    asr_profile: str = "legacy-en"
    runtime_privacy_accepted: bool = False
    runtime_privacy_version: str = ""

    @classmethod
    def from_env(cls) -> "SherpaOnnxConfig":
        return cls(
            enabled=os.getenv("AURA_NIRVANA_VOICE_ENABLED", "0").strip().lower() in {"1", "true", "yes"},
            license_accepted=os.getenv("AURA_SHERPA_MODEL_LICENSE_ACCEPTED", "0") == "1",
            kws_tokens_path=_path("AURA_SHERPA_KWS_TOKENS_PATH"),
            kws_encoder_path=_path("AURA_SHERPA_KWS_ENCODER_PATH"),
            kws_decoder_path=_path("AURA_SHERPA_KWS_DECODER_PATH"),
            kws_joiner_path=_path("AURA_SHERPA_KWS_JOINER_PATH"),
            kws_keywords_path=_path("AURA_SHERPA_KWS_KEYWORDS_PATH"),
            asr_tokens_path=_path("AURA_SHERPA_ASR_TOKENS_PATH"),
            asr_encoder_path=_path("AURA_SHERPA_ASR_ENCODER_PATH"),
            asr_decoder_path=_path("AURA_SHERPA_ASR_DECODER_PATH"),
            asr_joiner_path=_path("AURA_SHERPA_ASR_JOINER_PATH"),
            asr_profile=os.getenv("AURA_SHERPA_ASR_PROFILE", "legacy-en").strip().casefold(),
            runtime_privacy_accepted=os.getenv("AURA_SHERPA_RUNTIME_PRIVACY_ACCEPTED", "0") == "1",
            runtime_privacy_version=os.getenv("AURA_SHERPA_RUNTIME_PRIVACY_VERSION", "").strip(),
        )

    @property
    def turkish(self) -> bool:
        return self.asr_profile == "nemotron-tr"

    def _turkish_wake_configured(self) -> bool:
        path = self.kws_keywords_path
        if path is None:
            return False
        try:
            with path.open(encoding="utf-8-sig") as file:
                text = file.read(32769)
            return len(text) <= 32768 and re.search(r"(?:^|\s)@HEY_AURA(?:\s|$)", text, re.I) is not None
        except (OSError, UnicodeError):
            return False

    @staticmethod
    def _supported_turkish_version() -> str | None:
        # 1.13.5 includes the documented multilingual re-export and greedy
        # streaming transducer fix. Version is necessary, not privacy evidence.
        try:
            installed = version("sherpa-onnx")
            match = re.fullmatch(r"(\d+)\.(\d+)\.(\d+)(?:\+[-.a-zA-Z0-9]+)?", installed)
        except PackageNotFoundError:
            return None
        return installed if match and tuple(map(int, match.groups())) >= (1, 13, 5) else None

    @staticmethod
    def _configured_local_path(path: Path | None) -> bool:
        # Never probe a relative location or Windows UNC/device path.
        return path is not None and path.is_absolute() and not str(path).startswith(("//", "\\"))

    def health(self) -> dict[str, object]:
        keys = ("kws_tokens", "kws_encoder", "kws_decoder", "kws_joiner",
                "kws_keywords", "asr_tokens", "asr_encoder", "asr_decoder", "asr_joiner")
        privacy_recorded = self.runtime_privacy_accepted and bool(self.runtime_privacy_version)
        can_inspect = self.enabled and self.license_accepted and (not self.turkish or privacy_recorded)
        installed = self._supported_turkish_version() if self.turkish and can_inspect else None
        paths = {key: getattr(self, key + "_path") for key in keys} if can_inspect else {}
        invalid = self.turkish and any(not self._configured_local_path(path) for path in paths.values())
        missing = [key for key, path in paths.items() if path is None or not path.is_file()] if not invalid else []
        package = can_inspect and importlib.util.find_spec("sherpa_onnx") is not None
        # A KWS model is NOT interchangeable with an ASR model.
        same = (self.kws_encoder_path is not None and
                self.kws_encoder_path == self.asr_encoder_path)
        if self.turkish and paths and not missing and not invalid:
            try:
                same = same or any(paths["kws_" + k].samefile(paths["asr_" + k])
                                   for k in ("encoder", "decoder", "joiner", "tokens"))
            except OSError:
                same = True
        if not self.enabled:
            reason = "disabled_by_feature_flag"
        elif not self.license_accepted:
            reason = "model_license_not_acknowledged"
        elif self.asr_profile not in {"legacy-en", "nemotron-tr"}:
            reason = "unknown_asr_profile"
        elif self.turkish and not privacy_recorded:
            reason = "runtime_privacy_review_required"
        elif not package:
            reason = "python_package_unavailable"
        elif self.turkish and installed is None:
            reason = "turkish_runtime_version_unavailable"
        elif self.turkish and installed != self.runtime_privacy_version:
            reason = "runtime_privacy_review_required"
        elif invalid:
            reason = "absolute_local_model_paths_required"
        elif missing:
            reason = "model_files_unavailable"
        elif same:
            reason = "kws_and_asr_models_must_be_separate"
        elif self.turkish and not self._turkish_wake_configured():
            reason = "hey_aura_keyword_not_configured"
        else:
            reason = "ready"
        return {"provider": "sherpa-onnx", "enabled": self.enabled, "available": reason == "ready",
                "reason": reason, "missing": missing, "license_acknowledged": self.license_accepted,
                "kws_language": "en", "asr_language": "tr-TR" if self.turkish else "en",
                "asr_profile": self.asr_profile if self.turkish else "legacy-en", "sample_rate": 16000,
                "pcm_chunk_ms": 100, "wake_phrase": "Hey AURA" if self.turkish else "AURA"}


class SherpaOnnxRecognizer:
    def __init__(self, config: SherpaOnnxConfig) -> None:
        health = config.health()
        if not health["available"]:
            raise RuntimeError("sherpa-onnx unavailable: " + str(health["reason"]))
        self._config = config
        self._native_lock = threading.Lock()
        self._kws = None
        self._asr = None
        self._validated_empty_asr = None
        self._sessions: dict[str, dict] = {}

    def supports_acoustic_turn_reset(self) -> bool:
        return self._config.turkish

    def _armed_at(self, session_id: str, now: float) -> bool:
        state = self._sessions.get(session_id)
        return bool(state and state["wake"] and now < state.get("armed_until", 0))

    def acoustic_batch_ready(self, session_id: str) -> bool:
        # Never stall the event loop on an old driver. The existing serial
        # path remains valid until a native wake for this exact session.
        if not self._config.turkish or not self._native_lock.acquire(blocking=False):
            return False
        try:
            return self._armed_at(session_id, time.monotonic())
        finally:
            self._native_lock.release()

    def _load(self) -> None:
        import sherpa_onnx
        c = self._config
        kws = sherpa_onnx.KeywordSpotter(
            tokens=str(c.kws_tokens_path), encoder=str(c.kws_encoder_path),
            decoder=str(c.kws_decoder_path), joiner=str(c.kws_joiner_path),
            keywords_file=str(c.kws_keywords_path), num_threads=1,
            sample_rate=16000, feature_dim=80, provider="cpu",
        )
        asr = sherpa_onnx.OnlineRecognizer.from_transducer(
            tokens=str(c.asr_tokens_path), encoder=str(c.asr_encoder_path),
            decoder=str(c.asr_decoder_path), joiner=str(c.asr_joiner_path),
            num_threads=1, sample_rate=16000, feature_dim=80,
            decoding_method="greedy_search", provider="cpu",
        )

        # Commit both handles only after model and per-stream option checks pass.
        validated = self._select_language(asr.create_stream()) if c.turkish else None
        self._kws, self._asr, self._validated_empty_asr = kws, asr, validated

    def _select_language(self, stream):
        if self._config.turkish:
            setter = getattr(stream, "set_option", None)
            if not callable(setter):
                raise RuntimeError("Turkish streaming ASR requires a locale-aware Sherpa runtime")
            setter("language", "tr-TR")
        return stream

    def _new_asr_stream(self):
        return self._select_language(self._asr.create_stream())

    def _stream_for_wake(self):
        # The Turkish runtime validation already built this pristine stream.
        # It is one-use and engine-local. In particular it never becomes a
        # reusable pool of streams that may have consumed PCM.
        stream = self._validated_empty_asr
        if stream is None:
            return self._new_asr_stream()
        self._validated_empty_asr = None
        return stream

    def _serialize(self, operation, *args):
        # Cancelling an asyncio waiter cannot stop an in-progress native call.
        # Hold the lock in the worker itself so another caller never overlaps.
        with self._native_lock:
            return operation(*args)

    def _prepare(self) -> None:
        if self._kws is None:
            self._load()

    async def prepare(self) -> None:
        if self._config.turkish:
            await asyncio.to_thread(self._serialize, self._prepare)

    @staticmethod
    def _result_text(result, attribute: str) -> str:
        # The public Python wrappers return strings; retain compatibility with
        # low-level result objects rather than stringifying unknown objects.
        value = result if isinstance(result, str) else getattr(result, attribute, "")
        return value.strip() if isinstance(value, str) else ""

    def _feed(self, session_id: str, samples: np.ndarray, end: bool, *,
              observed_at: float | None = None) -> dict[str, object]:
        if self._kws is None:
            self._load()
        state = self._sessions.get(session_id)
        if state is None:
            if len(self._sessions) >= 4:
                raise RuntimeError("Too many active recognition sessions")
            state = {"wake": False, "kws_stream": self._kws.create_stream(), "asr_stream": None}
            self._sessions[session_id] = state
        now = time.monotonic() if observed_at is None else observed_at
        if state["wake"] and state.get("armed_until", 0) < now:
            state = {"wake": False, "kws_stream": self._kws.create_stream(), "asr_stream": None}
            self._sessions[session_id] = state
        wake_detected = False
        transcript = ""
        if not state["wake"]:
            kws_stream = state["kws_stream"]
            if samples.size:
                kws_stream.accept_waveform(16000, samples)
            while self._kws.is_ready(kws_stream):
                self._kws.decode_stream(kws_stream)
            keyword = self._result_text(self._kws.get_result(kws_stream), "keyword")
            exact_wake = " ".join(keyword.replace("_", " ").casefold().split()) == "hey aura"
            if keyword and (not self._config.turkish or exact_wake):
                # If allocation/locale selection fails on a later wake,
                # leave the session unarmed rather than pointing at None.
                state["asr_stream"] = self._stream_for_wake()
                state["wake"] = True
                wake_detected = True
                # Never replay wake-word samples as a command: avoids ASR echo.
        else:
            try:
                asr_stream = state["asr_stream"]
                if samples.size:
                    asr_stream.accept_waveform(16000, samples)
                if end:
                    asr_stream.input_finished()
                while self._asr.is_ready(asr_stream):
                    self._asr.decode_stream(asr_stream)
                # For the approved Turkish path Core exposes only the final.
                # Sherpa's GetResult converts/copies decoder output and normalizes
                # text; reading it does not advance the online decoder. Keep
                # decoding every frame but materialize text only on explicit end.
                if end or not self._config.turkish:
                    transcript = self._result_text(self._asr.get_result(asr_stream), "text")[:8000]
            except Exception as exc:
                # A native error can leave the decoder partly fed or already
                # finalized. Retire only this wake state before the PCM lock
                # hands off, so an unrelated next packet cannot inherit it.
                if self._sessions.get(session_id) is state:
                    self._sessions.pop(session_id)
                if self._config.turkish:
                    raise AcousticTurnLost("Yerel sesli istek tamamlanamadı.") from exc
                raise
        if wake_detected:
            state["armed_until"] = time.monotonic() + 10
        if end:
            if state["wake"] and not transcript and time.monotonic() < state.get("armed_until", 0):
                # A wake found on this very end frame never entered ASR at
                # all; its initialized stream is still pristine. A later
                # end flushed the active stream, even with no PCM, and must
                # replace it before listening for the next phrase.
                if not wake_detected:
                    # Do not keep an armed state pointing at a finalized
                    # native stream if the replacement cannot be prepared.
                    self._sessions.pop(session_id, None)
                    state["asr_stream"] = self._new_asr_stream()
                    self._sessions[session_id] = state
            else:
                self._sessions.pop(session_id, None)
        return {"wake_detected": wake_detected, "transcript": transcript,
                "listening": bool(state["wake"]), "complete": end}

    @staticmethod
    def _checked_pcm(payload: bytes, session_id: str, end: bool) -> np.ndarray:
        if not session_id or len(session_id) > 128 or len(payload) > 6400 or len(payload) % 4:
            raise ValueError("Invalid bounded PCM chunk")
        if not payload and not end:
            raise ValueError("PCM chunk must not be empty")
        samples = np.frombuffer(payload, dtype="<f4")
        if not np.all(np.isfinite(samples)) or np.any(np.abs(samples) > 1.25):
            raise ValueError("PCM samples out of range")
        return samples.copy()

    async def consume_pcm(self, payload: bytes, *, session_id: str, end: bool = False) -> dict[str, object]:
        samples = self._checked_pcm(payload, session_id, end)
        return await asyncio.to_thread(self._serialize, self._feed, session_id, samples, end)

    def _feed_acoustic_batch(
        self, session_id: str, frames: tuple[tuple[np.ndarray, bool], ...], current: Callable[[], bool],
    ) -> list[dict[str, object]]:
        results = []
        for samples, end in frames:
            if not current():
                raise RuntimeError("Acoustic PCM batch was retired")
            now = time.monotonic()
            if not self._armed_at(session_id, now):
                # If the first wake expires, return only the processed
                # prefix. Remaining frames retain prompt ordinary KWS
                # handling in the caller, including a new wake event.
                break
            results.append(self._feed(session_id, samples, end, observed_at=now))
        if not current():
            raise RuntimeError("Acoustic PCM batch was retired")
        return results

    async def consume_acoustic_batch(
        self, frames: tuple[tuple[bytes, bool], ...], *, session_id: str, current: Callable[[], bool],
    ) -> list[dict[str, object]]:
        """Serialize one accepted Turkish packet without extra executor round trips.

        Results keep their original wire boundaries. The owner callback is
        observation-only and travels through no
        native API. Cancellation of the Python waiter never starts a new
        frame in this worker, even though its current native call may finish.
        """
        if not self._config.turkish:
            raise RuntimeError("Turkish acoustic packet path is unavailable")
        if (not 2 <= len(frames) <= 3 or any(len(payload) != 6400 for payload, _ in frames)
                or any(end for _, end in frames[:-1])):
            raise ValueError("Invalid bounded acoustic PCM batch")
        checked = tuple((self._checked_pcm(payload, session_id, end), end) for payload, end in frames)
        cancelled = threading.Event()
        try:
            return await asyncio.to_thread(self._serialize, self._feed_acoustic_batch, session_id, checked,
                                           lambda: not cancelled.is_set() and current())
        finally:
            cancelled.set()

    async def close_session(self, session_id: str) -> None:
        await asyncio.to_thread(self._serialize, self._sessions.pop, session_id, None)

    async def transcribe(self, audio: bytes, *, session_id: str) -> str:
        """Legacy completed WebM path, retained for compatibility only."""
        if not audio or len(audio) > 20_000_000:
            raise ValueError("Invalid audio")
        import av
        with av.open(io.BytesIO(audio), "r") as container:
            frames = []
            resampler = av.AudioResampler(format="fltp", layout="mono", rate=16000)
            for frame in container.decode(audio=0):
                frames.extend(resampler.resample(frame))
            frames.extend(resampler.resample(None))
            if not frames:
                return ""
            arr = np.concatenate([x.to_ndarray().reshape(-1) for x in frames]).astype("<f4")
        result = await self.consume_pcm(b"", session_id=session_id, end=True) if not arr.size else None
        if result is not None:
            return str(result["transcript"])
        for offset in range(0, arr.size, 1600):
            result = await self.consume_pcm(arr[offset:offset + 1600].tobytes(),
                                            session_id=session_id, end=False)
        last = await self.consume_pcm(b"", session_id=session_id, end=True)
        return str(last["transcript"])


_Fallback = TypeVar("_Fallback")


def configured_stream_recognizer(
    config: SherpaOnnxConfig, legacy_fallback: Callable[[], _Fallback],
) -> SherpaOnnxRecognizer | _Fallback | None:
    if config.health()["available"]:
        return SherpaOnnxRecognizer(config)
    if config.enabled and config.asr_profile != "legacy-en":
        return None  # never silently switch a selected Turkish profile
    return legacy_fallback()
