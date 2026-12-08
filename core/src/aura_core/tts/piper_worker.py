"""One warm, interruptible child behind the existing bundled Piper MCP server."""
from __future__ import annotations

import asyncio
import json
from collections.abc import Sequence

from anyio import move_on_after


class PiperWorker:
    def __init__(self, argv: Sequence[str], *, max_reply: int = 16_002_000):
        self._argv = tuple(argv)
        self._maximum_reply = max_reply
        self._lock = asyncio.Lock()
        self._process: asyncio.subprocess.Process | None = None

    async def _read(self, process: asyncio.subprocess.Process) -> dict:
        assert process.stdout is not None
        raw = await process.stdout.readline()
        if not raw or len(raw) > self._maximum_reply:
            raise RuntimeError("Local voice worker ended or exceeded its reply limit")
        reply = json.loads(raw)
        if not isinstance(reply, dict):
            raise RuntimeError("Invalid local voice worker reply")
        return reply

    @staticmethod
    async def _dispose(process: asyncio.subprocess.Process) -> None:
        if process.returncode is None:
            try:
                process.kill()
            except ProcessLookupError:
                pass
        if process.stdin is not None:
            process.stdin.close()
        # The child has been signalled before awaiting cancellation cleanup.
        # Drain buffered stdout (a cancelled reader may have paused the pipe).
        with move_on_after(0.75, shield=True):
            await process.communicate()

    async def _stop(self) -> None:
        process, self._process = self._process, None
        if process is not None:
            await self._dispose(process)

    def _retire_late_spawn(self, spawn: asyncio.Task) -> None:
        # A caller may leave before the process object becomes available. The
        # spawn task retains ownership until this callback receives the handle.
        if not spawn.cancelled() and spawn.exception() is None:
            asyncio.create_task(self._dispose(spawn.result()))

    async def _ready(self) -> asyncio.subprocess.Process:
        process = self._process
        if process is not None and process.returncode is None:
            return process
        if process is not None:
            await self._stop()
        spawn = asyncio.create_task(asyncio.create_subprocess_exec(
            *self._argv, stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL, limit=self._maximum_reply,
        ))
        try:
            process = await asyncio.shield(spawn)
        except asyncio.CancelledError:
            spawn.add_done_callback(self._retire_late_spawn)
            raise
        self._process = process
        if await self._read(process) != {"ready": True}:
            raise RuntimeError("Local voice worker failed readiness")
        return process

    async def warm(self) -> None:
        async with self._lock:
            try:
                await self._ready()
            except BaseException:
                await self._stop()
                raise

    async def synthesize(self, text: str) -> dict:
        if not text.strip() or len(text) > 4000:
            raise ValueError("Speech text must have 1..4000 characters")
        async with self._lock:
            try:
                process = await self._ready()
                assert process.stdin is not None
                process.stdin.write(json.dumps({"text": text}, ensure_ascii=False).encode("utf-8") + b"\n")
                await process.stdin.drain()
                reply = await self._read(process)
            except BaseException:
                # The lock associates this child only with the cancelled current
                # turn. A cancelled queued waiter cannot hit this block.
                await self._stop()
                raise
            if reply.get("error"):
                raise RuntimeError("Local voice synthesis failed")
            return reply

    async def close(self) -> None:
        async with self._lock:
            await self._stop()
