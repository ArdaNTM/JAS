"""One bounded, consent-scoped warm request; it never includes user content."""
from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable

import httpx
from anyio import move_on_after


class LiveVoiceWarmup:
    def __init__(self, warm: Callable[[], Awaitable[None]]) -> None:
        self._warm = warm
        self._current: tuple[str, asyncio.Task] | None = None

    def start(self, session_id: str) -> None:
        if self._current is not None:
            # There is only one explicit acoustic session. Do not warm again
            # while its request is in flight.
            return
        task = asyncio.create_task(self._run())
        self._current = (session_id, task)
        task.add_done_callback(self._clear_exact)

    async def _run(self) -> None:
        try:
            async with asyncio.timeout(8):
                await self._warm()
        except (TimeoutError, httpx.HTTPError):
            # A warm-up failure must never delay/use up a turn or imply readiness.
            return

    def _clear_exact(self, task: asyncio.Task) -> None:
        if self._current is not None and self._current[1] is task:
            self._current = None
        # Always observe an exception; warming is optional and user-free.
        if not task.cancelled():
            task.exception()

    async def cancel(self, session_id: str | None = None) -> None:
        if self._current is None or (session_id is not None and self._current[0] != session_id):
            return
        _, task = self._current
        self._current = None
        task.cancel()
        with move_on_after(0.5, shield=True):
            await asyncio.gather(task, return_exceptions=True)


async def warm_local_ollama(base: str, model: str) -> None:
    # The caller binds 'base' to the same numeric loopback validated for the
    # actual voice turn. No arbitrary URL, authentication, proxy or redirect.
    async with httpx.AsyncClient(
        timeout=8, trust_env=False, follow_redirects=False,
    ) as client:
        async with client.stream("POST", f"{base}/api/chat", json={
            "model": model, "messages": [], "stream": False, "keep_alive": "5m",
        }) as result:
            result.raise_for_status()
