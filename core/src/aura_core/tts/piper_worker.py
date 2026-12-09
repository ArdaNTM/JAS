"""One warm, interruptible child behind the existing bundled Piper MCP server."""
from __future__ import annotations

import asyncio
import json
from collections.abc import Sequence

from anyio import move_on_after

from aura_core.tts.piper_continuity import PiperContinuityState


_RECOVERY_TIMEOUT_SECONDS = 4.0
_RECOVERY_COOLDOWN_SECONDS = 3.0


class PiperWorker:
    def __init__(
        self, argv: Sequence[str], *, max_reply: int = 16_002_000, recover_warm_after_cut: bool = False,
    ):
        self._argv = tuple(argv)
        self._maximum_reply = max_reply
        self._lock = asyncio.Lock()
        self._process: asyncio.subprocess.Process | None = None
        self._recover_warm_after_cut = recover_warm_after_cut
        self._recovery: asyncio.Task[None] | None = None
        self._next_recovery_at = 0.0
        self._closed = False
        self._confirmed: asyncio.subprocess.Process | None = None
        self._continuity = PiperContinuityState.COLD

    def continuity_snapshot(self) -> tuple[PiperContinuityState, bool]:
        # A read never acquires the speech lock or starts a process.
        state = self._continuity
        if state is PiperContinuityState.READY and (
            self._closed or self._confirmed is None or self._confirmed is not self._process
            or self._confirmed.returncode is not None
        ):
            state = PiperContinuityState.UNCONFIRMED
        return state, self._recover_warm_after_cut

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
    async def _dispose(process: asyncio.subprocess.Process) -> bool:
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
        return process.returncode is not None

    async def _stop(self, *, timed_out_recovery: bool = False) -> bool:
        process, self._process = self._process, None
        self._confirmed = None
        if process is not None:
            # A timed-out restart is still in progress until retirement is
            # confirmed. A lock-free diagnostics read must not mistake cleanup
            # for a terminal, unconfirmed outcome.
            if not timed_out_recovery:
                self._continuity = PiperContinuityState.UNCONFIRMED
            if not await self._dispose(process):
                self._continuity = PiperContinuityState.UNCONFIRMED
                return False
        self._continuity = (PiperContinuityState.TIMEOUT if timed_out_recovery
                            else PiperContinuityState.COLD)
        return True

    def _retire_late_spawn(self, spawn: asyncio.Task) -> None:
        # A caller may leave before the process object becomes available. The
        # spawn task retains ownership until this callback receives the handle.
        if not spawn.cancelled() and spawn.exception() is None:
            asyncio.create_task(self._dispose(spawn.result()))

    async def _ready(self) -> asyncio.subprocess.Process:
        if self._closed:
            raise RuntimeError("Local voice worker is closed")
        process = self._process
        if process is not None and process.returncode is None and process is self._confirmed:
            return process
        if process is not None:
            await self._stop()
        if self._continuity is not PiperContinuityState.RESTARTING:
            self._continuity = PiperContinuityState.COLD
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
        if await self._read(process) != {"ready": True} or process.returncode is not None:
            raise RuntimeError("Local voice worker failed readiness")
        self._confirmed = process
        self._continuity = PiperContinuityState.READY
        return process

    def _schedule_recovery(self) -> None:
        if not self._recover_warm_after_cut or self._closed or self._recovery is not None:
            return
        if asyncio.get_running_loop().time() < self._next_recovery_at:
            return
        self._continuity = PiperContinuityState.RESTARTING
        task = asyncio.create_task(self._recover_once())
        self._recovery = task
        task.add_done_callback(self._observed_recovery)

    def _observed_recovery(self, task: asyncio.Task[None]) -> None:
        if self._recovery is task:
            self._recovery = None
        if not task.cancelled():
            task.exception()  # Optional background failure must not escape.

    async def _recover_once(self) -> None:
        # A previously queued real request is not displaced. If it already
        # restored the worker, the background job does nothing.
        async with self._lock:
            if self._closed or (self._process is not None and self._process.returncode is None):
                return
            self._next_recovery_at = asyncio.get_running_loop().time() + _RECOVERY_COOLDOWN_SECONDS
            try:
                async with asyncio.timeout(_RECOVERY_TIMEOUT_SECONDS):
                    # Only the existing local readiness handshake; no text,
                    # generated audio, playback or test phrase.
                    await self._ready()
            except asyncio.CancelledError:
                await self._stop()
                raise
            except TimeoutError:
                await self._stop(timed_out_recovery=True)
            except Exception:
                # A warm-up failure cannot retry on its own or leave a
                # partially initialized child for a real turn to inherit.
                await self._stop()
                self._continuity = PiperContinuityState.UNCONFIRMED

    async def warm(self) -> None:
        async with self._lock:
            try:
                await self._ready()
            except BaseException:
                await self._stop()
                self._continuity = PiperContinuityState.UNCONFIRMED
                raise

    async def synthesize(self, text: str) -> dict:
        if not text.strip() or len(text) > 4000:
            raise ValueError("Speech text must have 1..4000 characters")
        async with self._lock:
            sent = False
            try:
                process = await self._ready()
                assert process.stdin is not None
                process.stdin.write(json.dumps({"text": text}, ensure_ascii=False).encode("utf-8") + b"\n")
                sent = True
                await process.stdin.drain()
                reply = await self._read(process)
            except asyncio.CancelledError:
                retired = await self._stop()
                # A queued or not-yet-dispatched turn cannot restart Piper.
                # No eager replacement if the OS did not confirm reaping.
                if sent and retired:
                    self._schedule_recovery()
                raise
            except BaseException:
                await self._stop()
                self._continuity = PiperContinuityState.UNCONFIRMED
                raise
            if reply.get("error"):
                raise RuntimeError("Local voice synthesis failed")
            return reply

    async def close(self) -> None:
        self._closed = True
        if (recovery := self._recovery) is not None:
            recovery.cancel()
            await asyncio.gather(recovery, return_exceptions=True)
        async with self._lock:
            await self._stop()
