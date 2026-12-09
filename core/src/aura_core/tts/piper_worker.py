"""One warm, interruptible child behind the existing bundled Piper MCP server."""
from __future__ import annotations

import asyncio
import json
from collections.abc import Sequence

from anyio import move_on_after

from aura_core.tts.piper_continuity import PiperContinuityState


# When enabled for the built-in child, no native work starts before its
# parent owns the exact OS handle. EOF without activation is a quiet exit.
PIPER_BOOT_SIGNAL = b"AURA_PIPER_PREPARE_V1\n"

_RECOVERY_TIMEOUT_SECONDS = 4.0
_RECOVERY_COOLDOWN_SECONDS = 3.0
# A foreground retry need not hang behind the OS returning a child handle.
# The cleanup retains its ownership after this caller stops waiting.
_SPAWN_RETIREMENT_WAIT_SECONDS = .85


class PiperWorker:
    def __init__(
        self, argv: Sequence[str], *, max_reply: int = 16_002_000, recover_warm_after_cut: bool = False,
        activate_on_handle: bool = False,
    ):
        self._argv = tuple(argv)
        self._maximum_reply = max_reply
        self._activate_on_handle = activate_on_handle
        self._lock = asyncio.Lock()
        self._process: asyncio.subprocess.Process | None = None
        self._recover_warm_after_cut = recover_warm_after_cut
        self._recovery: asyncio.Task[None] | None = None
        self._next_recovery_at = 0.0
        self._closed = False
        self._confirmed: asyncio.subprocess.Process | None = None
        self._retiring_process: asyncio.subprocess.Process | None = None
        self._retiring_spawn: asyncio.Task[None] | None = None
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
            # Retain this handle before awaiting reaping. Failure or another
            # cancellation cannot loosen the one-child invariant.
            self._retiring_process = process
            if not timed_out_recovery:
                self._continuity = PiperContinuityState.UNCONFIRMED
            if not await self._dispose(process):
                self._continuity = PiperContinuityState.UNCONFIRMED
                return False
            self._retiring_process = None
        if self._retiring_spawn is not None or self._retiring_process is not None:
            self._continuity = PiperContinuityState.UNCONFIRMED
            return False
        self._continuity = (PiperContinuityState.TIMEOUT if timed_out_recovery
                            else PiperContinuityState.COLD)
        return True

    async def _retire_late_spawn(self, spawn: asyncio.Task[asyncio.subprocess.Process]) -> None:
        # Keep the exact handle under the worker's ownership across caller
        # cancellation. A completed failed spawn (no handle) needs no reap.
        try:
            process = await asyncio.shield(spawn)
        except Exception:
            return
        self._retiring_process = process
        if await self._dispose(process):
            self._retiring_process = None

    @staticmethod
    def _observe_retirement(task: asyncio.Task[None]) -> None:
        # Even if this worker is never called again, keep failures observed.
        if not task.cancelled():
            task.exception()

    async def _await_retirement(self) -> None:
        task = self._retiring_spawn
        if task is not None:
            # A second retry/cut can cancel its own wait, not cleanup.
            complete, _ = await asyncio.wait({task}, timeout=_SPAWN_RETIREMENT_WAIT_SECONDS)
            if task not in complete or task.cancelled() or task.exception() is not None:
                self._continuity = PiperContinuityState.UNCONFIRMED
                raise RuntimeError("Yerel ses için önceki Piper işlemi henüz kapanmadı.")
            self._retiring_spawn = None
        if (previous := self._retiring_process) is not None:
            if previous.returncode is None:
                self._continuity = PiperContinuityState.UNCONFIRMED
                raise RuntimeError("Yerel ses için önceki Piper işlemi henüz kapanmadı.")
            self._retiring_process = None

    async def _ready(self) -> asyncio.subprocess.Process:
        if self._closed:
            raise RuntimeError("Local voice worker is closed")
        if self._retiring_spawn is not None or self._retiring_process is not None:
            await self._await_retirement()
            if self._closed:
                raise RuntimeError("Local voice worker is closed")
        process = self._process
        if process is not None and process.returncode is None and process is self._confirmed:
            return process
        if process is not None and not await self._stop():
            # No eager replacement if the previous handle could not be retired.
            raise RuntimeError("Yerel ses için önceki Piper işlemi henüz kapanmadı.")
        if self._continuity is not PiperContinuityState.RESTARTING:
            self._continuity = PiperContinuityState.COLD
        spawn = asyncio.create_task(asyncio.create_subprocess_exec(
            *self._argv, stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL, limit=self._maximum_reply,
        ))
        try:
            process = await asyncio.shield(spawn)
        except asyncio.CancelledError:
            retirement = asyncio.create_task(self._retire_late_spawn(spawn), name="aura-piper-retire-spawn")
            self._retiring_spawn = retirement
            retirement.add_done_callback(self._observe_retirement)
            self._continuity = PiperContinuityState.UNCONFIRMED
            raise
        self._process = process
        if self._closed:
            raise RuntimeError("Local voice worker is closed")
        if self._activate_on_handle:
            assert process.stdin is not None
            process.stdin.write(PIPER_BOOT_SIGNAL)
            await process.stdin.drain()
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
            if not await self._stop():
                try:
                    await self._await_retirement()
                except RuntimeError:
                    # An unconfirmed remote process never has a successor.
                    # The exact retirement still owns any late handle.
                    return
                self._continuity = PiperContinuityState.COLD
