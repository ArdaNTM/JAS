"""A local scheduling hint, not an event route or an authorization decision."""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from dataclasses import dataclass, field
from time import monotonic_ns
from typing import NamedTuple
from weakref import WeakKeyDictionary

from aura_core.kernel.events import EventBus, KernelEvent


@dataclass(frozen=True, slots=True)
class CorrelatedVoiceEvent(KernelEvent):
    """Ordering proof for local player events, never part of the SSE payload."""

    published_order_ns: int = field(default_factory=monotonic_ns, init=False, repr=False, compare=False)


class _IdleBridge(NamedTuple):
    loop: asyncio.AbstractEventLoop
    activity: asyncio.Event


# Entries carry no event payload or reference to their weakly keyed bus.
# All operations on a bus's listeners happen on its live application's loop.
_idle_bridges: WeakKeyDictionary[EventBus, set[_IdleBridge]] = WeakKeyDictionary()


def track_idle_bridge(bus: EventBus, activity: asyncio.Event) -> Callable[[], None]:
    listener = _IdleBridge(asyncio.get_running_loop(), activity)
    _idle_bridges.setdefault(bus, set()).add(listener)

    def untrack() -> None:
        listeners = _idle_bridges.get(bus)
        if listeners is not None:
            listeners.discard(listener)
            if not listeners:
                _idle_bridges.pop(bus, None)

    return untrack


def wake_idle_voice_bridge(bus: EventBus) -> None:
    """Only call after successful ordinary publication of a correlated voice event."""
    listeners = _idle_bridges.get(bus)
    if not listeners:
        return
    loop = asyncio.get_running_loop()
    for listener in tuple(listeners):
        # Do not signal a different loop; the normal bounded poll remains.
        if listener.loop is loop:
            listener.activity.set()
