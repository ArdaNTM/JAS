"""One bounded, consent-scoped warm request; it never includes user content."""
from __future__ import annotations

import asyncio
import json
from collections.abc import Awaitable, Callable
from enum import StrEnum

import httpx
from anyio import move_on_after


class WarmupState(StrEnum):
    NOT_REQUESTED = "not_requested"
    PENDING = "pending"
    ACKNOWLEDGED = "acknowledged"
    UNAVAILABLE = "unavailable"
    PREEMPTED = "preempted"


class LiveVoiceWarmup:
    def __init__(self, warm: Callable[[], Awaitable[None]]) -> None:
        self._warm = warm
        self._current: tuple[str, asyncio.Task] | None = None
        self._state = WarmupState.NOT_REQUESTED
        self._ack_at: float | None = None

    def start(self, session_id: str) -> None:
        if self._current is not None:
            # There is only one explicit acoustic session. Do not warm again
            # while its request is in flight.
            return
        self._state = WarmupState.PENDING
        self._ack_at = None
        task = asyncio.create_task(self._run())
        self._current = (session_id, task)
        task.add_done_callback(self._clear_exact)

    async def _run(self) -> None:
        async with asyncio.timeout(8):
            await self._warm()

    def _clear_exact(self, task: asyncio.Task) -> None:
        # Always observe an exception; warming is optional and user-free.
        error = task.exception() if not task.cancelled() else None
        if self._current is None or self._current[1] is not task:
            return
        self._current = None
        if task.cancelled():
            self._state = WarmupState.PREEMPTED
        elif error is not None:
            self._state = WarmupState.UNAVAILABLE
        else:
            self._state = WarmupState.ACKNOWLEDGED
            self._ack_at = asyncio.get_running_loop().time()

    def public_snapshot(self) -> str:
        # A previous ACK is not evidence that the runner remains resident.
        if self._ack_at is not None and asyncio.get_running_loop().time() - self._ack_at > 300:
            return WarmupState.NOT_REQUESTED
        return self._state

    async def cancel(self, session_id: str | None = None) -> None:
        if self._current is None or (session_id is not None and self._current[0] != session_id):
            return
        _, task = self._current
        self._current = None
        self._state = WarmupState.PREEMPTED
        task.cancel()
        with move_on_after(0.5, shield=True):
            await asyncio.gather(task, return_exceptions=True)


async def warm_local_ollama(
    base: str, model: str, *, system_prefix: str | None = None,
    temperature: float | None = None,
) -> None:
    # The caller binds 'base' to the same numeric loopback validated for the
    # actual voice turn. No arbitrary URL, authentication, proxy or redirect.
    prepared: dict[str, object] = {
        "model": model, "messages": [], "stream": False, "keep_alive": "5m",
    }
    expected_reasons = {"load"}
    if system_prefix is not None:
        # Fixed authored probe, no user's captured audio/transcript/history.
        # Same mode and stable prompt as the real local path. Provider reuse
        # is deliberately NOT inferred from this completion.
        prepared["messages"] = [
            {"role": "system", "content": system_prefix},
            {"role": "user", "content": "Merhaba."},
        ]
        prepared["think"] = False
        options: dict[str, float | int] = {"num_predict": 1}
        if temperature is not None:
            options["temperature"] = temperature
        prepared["options"] = options
        expected_reasons = {"stop", "length"}

    async with httpx.AsyncClient(
        timeout=8, trust_env=False, follow_redirects=False,
    ) as client:
        async with client.stream("POST", f"{base}/api/chat", json=prepared,
                                 headers={"Accept-Encoding": "identity"}) as result:
            result.raise_for_status()
            if result.headers.get("content-encoding", "identity") != "identity":
                raise ValueError("Invalid local warm-up acknowledgment")
            payload = bytearray()
            async for segment in result.aiter_raw(chunk_size=4096):
                payload.extend(segment)
                if len(payload) > 8192:
                    raise ValueError("Invalid local warm-up acknowledgment size")
            body = json.loads(payload)
            if (not isinstance(body, dict) or body.get("done") is not True
                    or not isinstance(body.get("done_reason"), str)
                    or body["done_reason"] not in expected_reasons
                    or "error" in body):
                raise ValueError("Invalid local warm-up acknowledgment")
