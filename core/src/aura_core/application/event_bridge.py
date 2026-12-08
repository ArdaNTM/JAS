from __future__ import annotations

import asyncio
from typing import Callable

from aura_core.application.live_events import LiveEventBroker
from aura_core.application.voice_event_wake import track_idle_bridge
from aura_core.kernel.events import EventBus, KernelEvent
from aura_core.application.proactive_store import ProactiveSuggestionStore
from aura_core.application.jarvis_intelligence import InitiativeEngine, SelfAdaptationEngine


class EventBusLiveBridge:
    """
    Bridges Kernel EventBus events to the read-only UI event stream.

    This component has no provider access and cannot alter authorization.
    """

    def __init__(
        self,
        event_bus: EventBus,
        broker: LiveEventBroker,
        interval_seconds: float = 0.05,
        suggestion_store: ProactiveSuggestionStore | None = None,
        initiative_engine: InitiativeEngine | None = None,
        adaptation_engine: SelfAdaptationEngine | None = None,
    ) -> None:
        if interval_seconds <= 0:
            raise ValueError("interval_seconds must be positive")

        self._event_bus = event_bus
        self._broker = broker
        self._interval = interval_seconds
        self._suggestion_store = suggestion_store
        self._initiative_engine = initiative_engine
        self._adaptation_engine = adaptation_engine
        self._unsubscribe: Callable[[], None] | None = None
        self._task: asyncio.Task[None] | None = None
        self._untrack_idle: Callable[[], None] | None = None
        self._running = False

    async def start(self) -> None:
        if self._running:
            return

        self._running = True
        self._unsubscribe = self._event_bus.subscribe(
            "*",
            self._handle,
        )
        activity = asyncio.Event()
        self._untrack_idle = track_idle_bridge(self._event_bus, activity)
        self._task = asyncio.create_task(
            self._dispatch_loop(activity),
            name="aura-eventbus-live-bridge",
        )

    async def stop(self) -> None:
        self._running = False

        if self._unsubscribe is not None:
            self._unsubscribe()
            self._unsubscribe = None

        if self._untrack_idle is not None:
            self._untrack_idle()
            self._untrack_idle = None

        task, self._task = self._task, None
        if task is not None:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass

    async def _dispatch_loop(self, activity: asyncio.Event) -> None:
        while self._running:
            # Clear before draining: publication between the drain and wait
            # is therefore never lost. Unhinted events retain the old cadence
            # and prioritization, including dispatch retries.
            activity.clear()
            dispatched = await self._event_bus.dispatch_once()
            if not dispatched:
                try:
                    async with asyncio.timeout(self._interval):
                        await activity.wait()
                except TimeoutError:
                    pass

    async def _handle(self, event: KernelEvent) -> None:
        self._broker.publish(event)
        if self._suggestion_store is not None:
            self._suggestion_store.observe(event)