"""Bound execution of the stock local spoken-turn provider, not general chat.

All state is process-local, event-loop owned, and content-free. Reported
timestamps concern text on the Core boundary, never synthesized/audible audio.
"""
from __future__ import annotations

import asyncio
import math
from collections import Counter, deque
from dataclasses import dataclass
from enum import StrEnum

from aura_core.runtime.ollama_stage_timing import OllamaStageTiming


class TurnOutcome(StrEnum):
    COMPLETE = "complete"
    TOKEN_LIMIT = "token_limit"
    BUSY = "busy"
    MODEL_UNVERIFIED = "model_unverified"
    FIRST_TEXT_TIMEOUT = "first_text_timeout"
    STALLED = "stalled"
    TOTAL_TIMEOUT = "total_timeout"
    DISCONNECTED = "disconnected"
    PROVIDER_ERROR = "provider_error"


class LiveVoiceTurnError(RuntimeError):
    def __init__(self, outcome: TurnOutcome) -> None:
        super().__init__(outcome)
        self.outcome = outcome


@dataclass(frozen=True, slots=True)
class LiveVoiceLimits:
    # The target is a one-second audible turn; these are failure ceilings
    # (not service targets) which allow a slow cold start without a 60s hang.
    admission_seconds: float = 1.0
    first_text_seconds: float = 12.0
    text_idle_seconds: float = 6.0
    total_seconds: float = 26.0

    def __post_init__(self) -> None:
        for value in (self.admission_seconds, self.first_text_seconds,
                      self.text_idle_seconds, self.total_seconds):
            if not math.isfinite(value) or value <= 0:
                raise ValueError("Live voice limits require finite positive values")
        if self.first_text_seconds > self.total_seconds:
            raise ValueError("First text budget cannot exceed the total turn budget")


class LiveVoiceTurn:
    """A reserved turn owns its slot until the local socket has been closed."""

    def __init__(self, limits: LiveVoiceLimits, offered_at: float) -> None:
        self.limits = limits
        self.offered_at = offered_at
        self.provider_started_at: float | None = None
        self.first_text_at: float | None = None
        self.last_text_at: float | None = None
        self.outcome = TurnOutcome.PROVIDER_ERROR
        self.ollama_timing: OllamaStageTiming | None = None
        # Internal ASGI write fence; never entrusted to the upstream result.
        self.output_deadline_hit = False
        self.first_local_write_ms: int | None = None

    def observe_local_write(self, elapsed_seconds: float) -> None:
        if self.first_local_write_ms is None and math.isfinite(elapsed_seconds) and elapsed_seconds >= 0:
            self.first_local_write_ms = round(elapsed_seconds * 1_000)

    @property
    def admission_deadline(self) -> float:
        return self.offered_at + self.limits.admission_seconds

    def provider_started(self) -> None:
        self.provider_started_at = asyncio.get_running_loop().time()

    def visible_text(self, fragment: str) -> None:
        # Keep leading spaces in output, but they are not responsiveness.
        if not fragment.strip():
            return
        now = asyncio.get_running_loop().time()
        if self.first_text_at is None:
            self.first_text_at = now
        self.last_text_at = now

    def next_deadline(self) -> tuple[float, TurnOutcome]:
        if self.provider_started_at is None:
            raise RuntimeError("Live voice provider was not started")
        total = self.provider_started_at + self.limits.total_seconds
        if self.last_text_at is None:
            stage = self.provider_started_at + self.limits.first_text_seconds
            reason = TurnOutcome.FIRST_TEXT_TIMEOUT
        else:
            stage = self.last_text_at + self.limits.text_idle_seconds
            reason = TurnOutcome.STALLED
        return (total, TurnOutcome.TOTAL_TIMEOUT) if total < stage else (stage, reason)

    async def await_item(self, pending: asyncio.Task):
        deadline, reason = self.next_deadline()
        # This timeout controls waiting, not the Starlette yield/response send.
        # The route explicitly cancels/joins the same pending read and closes
        # the socket before releasing the slot on all exit paths.
        if asyncio.get_running_loop().time() >= deadline:
            raise LiveVoiceTurnError(reason)
        try:
            async with asyncio.timeout_at(deadline) as timeout:
                return await asyncio.shield(pending)
        except TimeoutError:
            if timeout.expired():
                raise LiveVoiceTurnError(reason) from None
            raise


class LiveVoiceTurnGovernor:
    """One local acoustic inference, one waiting admission; refuse any excess."""

    _SAMPLE_LIMIT = 32

    def __init__(self, limits: LiveVoiceLimits = LiveVoiceLimits()) -> None:
        self.limits = limits
        self._slot = asyncio.Lock()
        self._active: LiveVoiceTurn | None = None
        self._waiting = False
        self._outcomes: Counter[TurnOutcome] = Counter()
        self._model_verified_ms: deque[int] = deque(maxlen=self._SAMPLE_LIMIT)
        self._model_refused_ms: deque[int] = deque(maxlen=self._SAMPLE_LIMIT)
        self._admission_ms: deque[int] = deque(maxlen=self._SAMPLE_LIMIT)
        self._first_text_ms: deque[int] = deque(maxlen=self._SAMPLE_LIMIT)
        self._first_local_write_ms: deque[int] = deque(maxlen=self._SAMPLE_LIMIT)
        self._output_deadlines: Counter[TurnOutcome] = Counter()
        self._successful_total_ms: deque[int] = deque(maxlen=self._SAMPLE_LIMIT)
        self._reported_load_ms: deque[int] = deque(maxlen=self._SAMPLE_LIMIT)
        self._reported_prompt_ms: deque[int] = deque(maxlen=self._SAMPLE_LIMIT)
        self._reported_generation_ms: deque[int] = deque(maxlen=self._SAMPLE_LIMIT)

    async def offer(self) -> LiveVoiceTurn:
        now = asyncio.get_running_loop().time()
        turn = LiveVoiceTurn(self.limits, now)
        if self._waiting:
            self._outcomes[TurnOutcome.BUSY] += 1
            raise LiveVoiceTurnError(TurnOutcome.BUSY)
        self._waiting = True
        try:
            try:
                async with asyncio.timeout_at(turn.admission_deadline):
                    await self._slot.acquire()
            except TimeoutError:
                self._outcomes[TurnOutcome.BUSY] += 1
                raise LiveVoiceTurnError(TurnOutcome.BUSY) from None
            except asyncio.CancelledError:
                self._outcomes[TurnOutcome.DISCONNECTED] += 1
                raise
            self._active = turn
        finally:
            self._waiting = False
        return turn

    def retire(self, turn: LiveVoiceTurn) -> None:
        if self._active is not turn:
            raise RuntimeError("Live voice slot ownership mismatch")
        try:
            now = asyncio.get_running_loop().time()
            self._outcomes[turn.outcome] += 1
            if turn.output_deadline_hit:
                self._output_deadlines[turn.outcome] += 1
            if turn.first_local_write_ms is not None:
                self._first_local_write_ms.append(turn.first_local_write_ms)
            if (start := turn.provider_started_at) is not None:
                self._admission_ms.append(round((start - turn.offered_at) * 1000))
                if (first := turn.first_text_at) is not None:
                    self._first_text_ms.append(round((first - start) * 1000))
                if turn.outcome == TurnOutcome.COMPLETE:
                    self._successful_total_ms.append(round((now - start) * 1000))
                    if (reported := turn.ollama_timing) is not None:
                        for value, destination in (
                            (reported.load_ms, self._reported_load_ms),
                            (reported.prompt_ms, self._reported_prompt_ms),
                            (reported.generation_ms, self._reported_generation_ms),
                        ):
                            if value is not None:
                                destination.append(value)
        finally:
            self._active = None
            self._slot.release()

    def record_model_verification(self, milliseconds: float, *, verified: bool) -> None:
        if not math.isfinite(milliseconds) or milliseconds < 0:
            return
        (self._model_verified_ms if verified else self._model_refused_ms).append(round(milliseconds))

    @staticmethod
    def _summary(samples: deque[int]) -> dict[str, int | None]:
        ordered = sorted(samples)
        size = len(ordered)
        return {"samples": size,
                "median_ms": ordered[math.ceil(size / 2) - 1] if size else None,
                "p95_ms": ordered[math.ceil(size * .95) - 1] if size else None}

    @property
    def occupied(self) -> bool:
        return self._active is not None or self._waiting

    def public_snapshot(self) -> dict[str, object]:
        return {
            "active": self._active is not None,
            "waiting": self._waiting,
            "outcomes": {result.value: self._outcomes[result] for result in TurnOutcome},
            "sample_limit": self._SAMPLE_LIMIT,
            "admission": self._summary(self._admission_ms),
            "model_catalog_check": {
                "accepted": self._summary(self._model_verified_ms),
                "refused": self._summary(self._model_refused_ms),
            },
            "provider_to_visible_text": self._summary(self._first_text_ms),
            "local_stream_delivery": {
                "first_interim_write": self._summary(self._first_local_write_ms),
                "deadlines": {key.value: self._output_deadlines[key] for key in
                              (TurnOutcome.FIRST_TEXT_TIMEOUT, TurnOutcome.STALLED, TurnOutcome.TOTAL_TIMEOUT)},
            },
            "completed_provider_to_cleanup": self._summary(self._successful_total_ms),
            "ollama_reported": {
                "load": self._summary(self._reported_load_ms),
                "prompt": self._summary(self._reported_prompt_ms),
                "generation": self._summary(self._reported_generation_ms),
            },
        }
