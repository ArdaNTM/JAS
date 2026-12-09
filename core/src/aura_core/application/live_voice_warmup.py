"""One bounded, consent-scoped warm request; it never includes user content."""
from __future__ import annotations

import asyncio
import json
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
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


@dataclass(slots=True)
class _WarmAttempt:
    session_id: str
    task: asyncio.Task[None] | None = None
    load_entered: bool = False


@dataclass(frozen=True, slots=True)
class _WarmRetirement:
    deadline: float
    load_entered: bool


class LiveVoiceWarmup:
    _RETIREMENT_SECONDS = 0.5

    def __init__(
        self, warm: Callable[[], Awaitable[None]] | None = None, *,
        guarded_warm: Callable[[Callable[[], bool]], Awaitable[None]] | None = None,
    ) -> None:
        if (warm is None) == (guarded_warm is None):
            raise ValueError("Provide exactly one local voice prewarmer")
        self._warm = warm
        self._guarded_warm = guarded_warm
        self._current: _WarmAttempt | None = None
        self._retiring: dict[asyncio.Task, _WarmRetirement] = {}
        self._state = WarmupState.NOT_REQUESTED
        self._ack_at: float | None = None

    def start(self, session_id: str) -> None:
        if self._current is not None or (self._guarded_warm is not None and self._retiring):
            # One optional scoped operation. A new accepted capture need not
            # start another preflight while an old one is still retiring.
            return
        self._state = WarmupState.PENDING
        self._ack_at = None
        attempt = _WarmAttempt(session_id, load_entered=self._warm is not None)
        self._current = attempt
        task = asyncio.create_task(self._run(attempt))
        attempt.task = task
        task.add_done_callback(self._clear_exact)

    async def _run(self, attempt: _WarmAttempt) -> None:
        def begin_load() -> bool:
            # Synchronous single use at the empty POST boundary, only from
            # the task that owns this exact owner-confirmed capture attempt.
            if (self._current is not attempt or attempt.task is not asyncio.current_task()
                    or attempt.load_entered):
                return False
            attempt.load_entered = True
            return True

        async with asyncio.timeout(8):
            if self._guarded_warm is not None:
                await self._guarded_warm(begin_load)
            elif self._warm is not None:
                await self._warm()

    def _clear_exact(self, task: asyncio.Task) -> None:
        self._retiring.pop(task, None)
        # Always observe an exception; warming is optional and user-free.
        error = task.exception() if not task.cancelled() else None
        if self._current is None or self._current.task is not task:
            return
        entered = self._current.load_entered
        self._current = None
        if task.cancelled():
            self._state = WarmupState.PREEMPTED
        elif error is not None or not entered:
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
        attempt = self._current
        if attempt is None or attempt.task is None or (session_id is not None and attempt.session_id != session_id):
            return None
        task = attempt.task
        self._current = None  # Revokes begin_load() before cancelling the worker.
        self._state = WarmupState.PREEMPTED
        # Own scoped cleanup even if its requesting turn never acquires the
        # shared slot (or its client disconnects). The callback observes its
        # exception and clears only this retired job.
        self._retiring[task] = _WarmRetirement(
            asyncio.get_running_loop().time() + self._RETIREMENT_SECONDS, attempt.load_entered,
        )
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
        if task is not None and (retirement := self._retiring.get(task)) is not None:
            await self._wait_until_retired({task: retirement.deadline})

    async def wait_for_retiring(self) -> None:
        # Read-only catalog preflight has lost its authority to start a
        # model load. Still own its teardown, but only an actually entered
        # empty POST fences the independently reviewed new conversation.
        await self._wait_until_retired({
            task: retirement.deadline for task, retirement in self._retiring.items() if retirement.load_entered
        })

    async def cancel(self, session_id: str | None = None) -> None:
        await self.wait_for_cancelled(self.cancel_nowait(session_id))


async def warm_local_ollama(
    base: str, model: str, *, reviewed_voice_profile: bool = False,
    client: httpx.AsyncClient | None = None,
    begin_load: Callable[[], bool] | None = None,
) -> None:
    # The caller binds 'base' to the same numeric loopback validated for the
    # actual voice turn. No arbitrary URL, authentication, proxy or redirect.
    if client is None:
        async with httpx.AsyncClient(timeout=8, trust_env=False, follow_redirects=False) as owned:
            await warm_local_ollama(base, model, reviewed_voice_profile=reviewed_voice_profile,
                                     client=owned, begin_load=begin_load)
        return
    request = httpx.Request("POST", f"{base}/api/chat", json={
        "model": model, "messages": [], "stream": False, "keep_alive": REVIEWED_VOICE_KEEP_ALIVE,
        **({"options": {"num_ctx": REVIEWED_VOICE_CONTEXT_TOKENS}} if reviewed_voice_profile else {}),
    }, headers={"Accept-Encoding": "identity"}, extensions={"timeout": httpx.Timeout(8).as_dict()})
    if begin_load is not None and not begin_load():
        return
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
