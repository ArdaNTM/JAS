"""Optional local acoustic headroom, without increasing the provider slot budget."""
from __future__ import annotations

import asyncio
from collections import deque
from dataclasses import dataclass


@dataclass(slots=True)
class StreamPermit:
    gate: AssistantStreamCapacity
    voice: bool
    _released: bool = False

    def release(self) -> None:
        if not self._released:
            self._released = True
            self.gate.release(self.voice)


@dataclass(slots=True)
class _Waiter:
    order: int
    granted: asyncio.Future[StreamPermit]


class AssistantStreamCapacity:
    """Event-loop owned. Holds one spare slot only during confirmed local capture.

    Reserving never interrupts active streams. Outside acoustic capture, both
    slots are shared in arrival order, exactly as with the old semaphore.
    """

    def __init__(self, *, lease_seconds: float = 6.0) -> None:
        self._lease_seconds = lease_seconds
        self._acoustic_session: str | None = None
        self._acoustic_until = 0.0
        self._lease_timer: asyncio.TimerHandle | None = None
        self._ordinary_active = 0
        self._voice_active = 0
        self._order = 0
        self._ordinary_waiters: deque[_Waiter] = deque()
        self._voice_waiters: deque[_Waiter] = deque()

    def reserve_for_acoustic(self, session_id: str) -> None:
        if session_id:
            self._acoustic_session = session_id
            self.refresh_acoustic(session_id)

    def refresh_acoustic(self, session_id: str) -> None:
        if self._acoustic_session != session_id:
            return
        loop = asyncio.get_running_loop()
        self._acoustic_until = loop.time() + self._lease_seconds
        if self._lease_timer is None:
            self._lease_timer = loop.call_at(self._acoustic_until, self._lease_elapsed)

    def _lease_elapsed(self) -> None:
        self._lease_timer = None
        loop = asyncio.get_running_loop()
        if loop.time() < self._acoustic_until:
            self._lease_timer = loop.call_at(self._acoustic_until, self._lease_elapsed)
        else:
            # A vanished browser cannot leave written work throttled. Valid
            # PCM from the same authorized session can restore the headroom.
            self._grant()

    def clear_acoustic(self, session_id: str) -> None:
        if self._acoustic_session == session_id:
            self._acoustic_session = None
            self._acoustic_until = 0.0
            if self._lease_timer is not None:
                self._lease_timer.cancel()
                self._lease_timer = None
            self._grant()

    def _grant(self) -> None:
        reserved = self._acoustic_session is not None and asyncio.get_running_loop().time() < self._acoustic_until
        while self._ordinary_active + self._voice_active < 2:
            ordinary = (self._ordinary_waiters[0] if self._ordinary_waiters
                        and (not reserved or self._ordinary_active < 1) else None)
            voice = self._voice_waiters[0] if self._voice_waiters else None
            if ordinary is None and voice is None:
                return
            voice_turn = voice is not None and (ordinary is None or voice.order < ordinary.order)
            lane = self._voice_waiters if voice_turn else self._ordinary_waiters
            waiter = lane.popleft()
            if voice_turn:
                self._voice_active += 1
            else:
                self._ordinary_active += 1
            waiter.granted.set_result(StreamPermit(self, voice_turn))

    async def acquire(self, *, voice: bool) -> StreamPermit:
        self._order += 1
        future = asyncio.get_running_loop().create_future()
        waiter = _Waiter(self._order, future)
        lane = self._voice_waiters if voice else self._ordinary_waiters
        lane.append(waiter)
        self._grant()
        try:
            # Grant and cancellation can cross a scheduling boundary. The
            # permit is owned here until it is handed to the actual route.
            return await asyncio.shield(future)
        except asyncio.CancelledError:
            if future.done():
                future.result().release()
            else:
                lane.remove(waiter)
                future.cancel()
                self._grant()
            raise

    def release(self, voice: bool) -> None:
        if voice:
            self._voice_active -= 1
        else:
            self._ordinary_active -= 1
        self._grant()
