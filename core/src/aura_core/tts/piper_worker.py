"""One warm, interruptible child behind the existing bundled Piper MCP server."""
from __future__ import annotations

import asyncio
import base64
import json
from collections.abc import Sequence
from dataclasses import dataclass
from secrets import token_hex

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
# Only a child already writing a computed result can use this window. A
# still-synthesizing child gets the existing immediate hard retirement.
_CANCELLED_FLUSH_SECONDS = .045
_CANCELLED_FLUSH_MAX_BYTES = 256 * 1024


@dataclass(slots=True)
class _NativeReplyProgress:
    ticket: str
    writing: bool = False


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

    def _decode_reply(self, raw: bytes) -> dict:
        if not raw or len(raw) > self._maximum_reply:
            raise RuntimeError("Local voice worker ended or exceeded its reply limit")
        reply = json.loads(raw)
        if not isinstance(reply, dict):
            raise RuntimeError("Invalid local voice worker reply")
        return reply

    async def _read(self, process: asyncio.subprocess.Process) -> dict:
        assert process.stdout is not None
        return self._decode_reply(await process.stdout.readline())

    @staticmethod
    async def _read_owned_reply(process: asyncio.subprocess.Process, progress: _NativeReplyProgress) -> bytes:
        # The pinned child writes a full JSON object only after synthesize
        # returns. This observed byte is not inferred progress, and EOF/other
        # prefixes have no proof of an already-computed reply.
        assert process.stdout is not None
        prefix = await process.stdout.read(1)
        if not prefix or prefix == b"\n":
            return prefix
        progress.writing = prefix == b"{"
        return prefix + await process.stdout.readline()

    def _decode_owned_reply(self, raw: bytes, expected_ticket: str) -> dict:
        if len(raw) > self._maximum_reply or not raw.endswith(b"\n"):
            raise RuntimeError("Incomplete local voice worker reply")

        def exact_object(pairs):
            obj = dict(pairs)
            if len(obj) != len(pairs):
                raise ValueError("Duplicate local voice worker reply field")
            return obj

        reply = json.loads(raw, object_pairs_hook=exact_object)
        if not isinstance(reply, dict) or reply.pop("native_reply_ticket", None) != expected_ticket:
            raise RuntimeError("Unexpected local voice worker reply ticket")
        return reply

    def _completed_discard_is_reusable(self, raw: bytes, expected_ticket: str) -> bool:
        # Bounded framing only, not a proof of audible output. The result is
        # never returned to the MCP caller. Unknown/oversize results do not
        # justify keeping the pin or delaying hard retirement.
        if len(raw) > _CANCELLED_FLUSH_MAX_BYTES:
            return False
        reply = self._decode_owned_reply(raw, expected_ticket)
        audio = reply.get("audio_base64")
        if ("error" in reply or reply.get("provider") != "piper"
                or reply.get("voice_profile") != "antalia" or reply.get("synthetic_voice") is not True
                or reply.get("mime_type") != "audio/wav" or not isinstance(audio, str)
                or len(audio) < 60 or len(audio) % 4 != 0 or not audio.startswith("UklGR")):
            return False
        wav = base64.b64decode(audio, validate=True)
        return len(wav) >= 44 and wav[:4] == b"RIFF" and wav[8:12] == b"WAVE" and int.from_bytes(
            wav[4:8], "little",
        ) == len(wav) - 8

    async def _reuse_after_cancelled_flush(
        self, process: asyncio.subprocess.Process, progress: _NativeReplyProgress,
        wire: asyncio.Task[bytes],
    ) -> bool:
        if not progress.writing or self._closed or self._confirmed is not process or self._process is not process:
            return False
        loop = asyncio.get_running_loop()
        deadline = loop.time() + _CANCELLED_FLUSH_SECONDS
        # One exact reader still owns the line. No successor can enter the
        # locked pipe until it drains or the old child and reader are retired.
        with move_on_after(_CANCELLED_FLUSH_SECONDS, shield=True):
            completed, _ = await asyncio.wait({wire}, timeout=_CANCELLED_FLUSH_SECONDS)
            if wire not in completed or wire.cancelled() or self._closed or process.returncode is not None:
                return False
            try:
                return (loop.time() <= deadline and self._completed_discard_is_reusable(wire.result(), progress.ticket)
                        and loop.time() <= deadline)
            except Exception:
                # The same failed-read/incorrect-message path as ordinary
                # synthesis still kills this child before retry.
                return False
        return False

    @staticmethod
    async def _close_reply_reader(wire: asyncio.Task[bytes] | None) -> None:
        if wire is not None:
            wire.cancel()
            # Await the old StreamReader lease before communicate() drains it.
            # Only a single cancellable local read, never the child computation.
            with move_on_after(.1, shield=True):
                await asyncio.gather(wire, return_exceptions=True)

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
            process: asyncio.subprocess.Process | None = None
            progress: _NativeReplyProgress | None = None
            wire: asyncio.Task[bytes] | None = None
            try:
                process = await self._ready()
                assert process.stdin is not None
                body = {"text": text}
                if self._recover_warm_after_cut and self._activate_on_handle:
                    # Private per-request framing, never returned as MCP tool
                    # output. A stale/duplicate line can't satisfy a successor.
                    progress = _NativeReplyProgress(token_hex(12))
                    body["native_reply_ticket"] = progress.ticket
                process.stdin.write(json.dumps(body, ensure_ascii=False).encode("utf-8") + b"\n")
                sent = True
                await process.stdin.drain()
                if progress is not None:
                    # For the opted-in, activated pinned child only. Other
                    # providers keep the original hard cut and frames.
                    wire = asyncio.create_task(self._read_owned_reply(process, progress))
                    reply = self._decode_owned_reply(await asyncio.shield(wire), progress.ticket)
                else:
                    reply = await self._read(process)
            except asyncio.CancelledError:
                reusable = False
                try:
                    if process is not None and progress is not None and wire is not None:
                        reusable = await self._reuse_after_cancelled_flush(process, progress, wire)
                finally:
                    if not reusable:
                        await self._close_reply_reader(wire)
                        retired = await self._stop()
                        # A queued or not-yet-dispatched turn cannot restart
                        # Piper. Do not warm if the old handle wasn't reaped.
                        if sent and retired:
                            self._schedule_recovery()
                # A drained result is thrown away, never published even as
                # success/ACK at a higher level. This is still a cancellation.
                raise
            except BaseException:
                await self._close_reply_reader(wire)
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
