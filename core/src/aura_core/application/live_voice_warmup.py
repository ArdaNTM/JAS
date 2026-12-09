"""One bounded, consent-scoped warm request; it never includes user content."""
from __future__ import annotations

import asyncio
import json
from collections.abc import Awaitable, Callable
from enum import StrEnum

import httpx
from anyio import move_on_after

from aura_core.runtime.adapter import REVIEWED_VOICE_CONTEXT_TOKENS, REVIEWED_VOICE_KEEP_ALIVE


class WarmupState(StrEnum):
    NOT_REQUESTED = "not_requested"
    PENDING = "pending"
    ACKNOWLEDGED = "acknowledged"
    UNAVAILABLE = "unavailable"
    PREEMPTED = "preempted"


class LiveVoiceWarmup:
    _RETIREMENT_SECONDS = 0.5

    def __init__(self, warm: Callable[[], Awaitable[None]]) -> None:
        self._warm = warm
        self._current: tuple[str, asyncio.Task] | None = None
        self._retiring: dict[asyncio.Task, float] = {}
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
        self._retiring.pop(task, None)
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

    def cancel_nowait(self, session_id: str | None = None) -> asyncio.Task | None:
        """Detach this exact warm job so local session close can proceed."""
        if self._current is None or (session_id is not None and self._current[0] != session_id):
            return None
        _, task = self._current
        self._current = None
        self._state = WarmupState.PREEMPTED
        # Own scoped cleanup even if its requesting turn never acquires the
        # shared slot (or its client disconnects). The callback observes its
        # exception and clears only this retired job.
        self._retiring[task] = asyncio.get_running_loop().time() + self._RETIREMENT_SECONDS
        task.cancel()
        return task

    async def _wait_until_retired(self, deadlines: dict[asyncio.Task, float]) -> None:
        loop = asyncio.get_running_loop()
        while deadlines:
            now = loop.time()
            deadlines = {task: end for task, end in deadlines.items() if not task.done() and end > now}
            if deadlines:
                remaining = min(deadlines.values()) - now
                # Timeout or waiter cancellation must not cancel the exact
                # already-cancelled worker again during its socket cleanup.
                await asyncio.wait(set(deadlines), timeout=remaining, return_when=asyncio.FIRST_COMPLETED)

    async def wait_for_cancelled(self, task: asyncio.Task | None) -> None:
        if task is not None and (deadline := self._retiring.get(task)) is not None:
            await self._wait_until_retired({task: deadline})

    async def wait_for_retiring(self) -> None:
        # A previous admission may have left its fence before getting a
        # slot. Observe all known cancelled jobs without extending deadlines
        # or letting new warm work join the wait midway.
        await self._wait_until_retired(dict(self._retiring))

    async def cancel(self, session_id: str | None = None) -> None:
        await self.wait_for_cancelled(self.cancel_nowait(session_id))


async def warm_local_ollama(
    base: str, model: str, *, reviewed_voice_profile: bool = False,
    client: httpx.AsyncClient | None = None,
) -> None:
    # The caller binds 'base' to the same numeric loopback validated for the
    # actual voice turn. No arbitrary URL, authentication, proxy or redirect.
    if client is None:
        async with httpx.AsyncClient(timeout=8, trust_env=False, follow_redirects=False) as owned:
            await warm_local_ollama(base, model, reviewed_voice_profile=reviewed_voice_profile, client=owned)
        return
    request = httpx.Request("POST", f"{base}/api/chat", json={
        "model": model, "messages": [], "stream": False, "keep_alive": REVIEWED_VOICE_KEEP_ALIVE,
        **({"options": {"num_ctx": REVIEWED_VOICE_CONTEXT_TOKENS}} if reviewed_voice_profile else {}),
    }, headers={"Accept-Encoding": "identity"}, extensions={"timeout": httpx.Timeout(8).as_dict()})
    result = await client.send(request, stream=True, follow_redirects=False)
    try:
        result.raise_for_status()
        if result.headers.get("content-encoding", "identity").lower() != "identity":
            raise ValueError("Invalid local warm-up acknowledgment")
        payload = bytearray()
        async for segment in result.aiter_raw():
            if len(payload) + len(segment) > 8192:
                raise ValueError("Invalid local warm-up acknowledgment size")
            payload.extend(segment)
        body = json.loads(payload)
        if (not isinstance(body, dict) or body.get("done") is not True
                or body.get("done_reason") != "load"):
            raise ValueError("Invalid local warm-up acknowledgment")
    finally:
        with move_on_after(.1, shield=True):
            await result.aclose()
