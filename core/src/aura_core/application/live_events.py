"""Bounded in-process projection of Kernel events; never invokes providers."""

from __future__ import annotations

import asyncio
from collections import deque
from collections.abc import Callable
from typing import Any

from aura_core.kernel.events import KernelEvent


# These events carry private session audio or its ordering/revocation. Neither
# type is a replayable event, even after the only listener has disconnected.
_TRANSIENT_VOICE = frozenset({"SpeechAudioReady", "SpeechAudioStop"})
_SUBSCRIBER_ITEMS = 64
# Base64 ASCII from the local audio player is already capped at 16 million
# characters per response. Bound queued audio cumulatively as well.
_SUBSCRIBER_AUDIO_CHARS = 16_000_000

Event = dict[str, Any]


class LiveEventSubscription:
    """A single ordered consumer; closure drops buffered private payloads."""

    def __init__(
        self, detach: Callable[[LiveEventSubscription], None],
        *, accepts: Callable[[str], bool], queue_items: int, voice_chars: int,
        accepts_event: Callable[[KernelEvent], bool] | None = None,
    ) -> None:
        self._detach = detach
        self._accepts = accepts
        self._accepts_event = accepts_event
        self._queue: asyncio.Queue[tuple[Event, int] | None] = asyncio.Queue(maxsize=queue_items)
        self._voice_chars = voice_chars
        self._queued_voice_chars = 0
        self._closed = False

    @property
    def closed(self) -> bool:
        return self._closed

    def offer(self, event: KernelEvent, payload: Event, *, transient: bool, voice_size: int) -> None:
        if (self._closed or not self._accepts(event.event_type)
                or (self._accepts_event is not None and not self._accepts_event(event))):
            return
        if self._queue.full() or self._queued_voice_chars + voice_size > self._voice_chars:
            # Dropping an audio piece or a stop would leave this observer with
            # an incoherent voice sequence. Disconnect so its current session
            # cancels pending/future sound. Never stall the publisher.
            if transient:
                self.close()
            return
        self._queue.put_nowait((payload, voice_size))
        self._queued_voice_chars += voice_size

    def __aiter__(self) -> LiveEventSubscription:
        return self

    async def __anext__(self) -> Event:
        if self._closed:
            raise StopAsyncIteration
        item = await self._queue.get()
        self._queue.task_done()
        if self._closed or item is None:
            raise StopAsyncIteration
        payload, voice_size = item
        self._queued_voice_chars -= voice_size
        return payload

    def close(self) -> None:
        if self._closed:
            return
        self._closed = True
        self._detach(self)
        # Release payloads immediately even if the HTTP transport is stalled.
        while not self._queue.empty():
            self._queue.get_nowait()
            self._queue.task_done()
        self._queued_voice_chars = 0
        self._queue.put_nowait(None)


class LiveEventBroker:
    def __init__(
        self, max_events: int = 256,
        *, subscriber_items: int = _SUBSCRIBER_ITEMS,
        subscriber_audio_chars: int = _SUBSCRIBER_AUDIO_CHARS,
    ) -> None:
        if max_events < 0 or subscriber_items < 1 or subscriber_audio_chars < 1:
            raise ValueError("Invalid live event limits")
        self._subscribers: set[LiveEventSubscription] = set()
        self._history: deque[Event] = deque(maxlen=max_events)
        self._subscriber_items = subscriber_items
        self._subscriber_audio_chars = subscriber_audio_chars

    def publish(self, event: KernelEvent) -> None:
        name = event.event_type
        transient = name in _TRANSIENT_VOICE
        audio = event.payload.get("audio_base64") if name == "SpeechAudioReady" else None
        voice_size = len(audio) if isinstance(audio, str) else 0
        payload = {
            "id": event.event_id,
            "event": name,
            "source": event.source_component,
            "timestamp": event.timestamp.isoformat(),
            "correlation_id": event.correlation_id,
            "data": dict(event.payload),
            "metadata": dict(event.metadata),
        }
        if not transient:
            self._history.append(payload)
        for subscriber in tuple(self._subscribers):
            subscriber.offer(event, payload, transient=transient, voice_size=voice_size)

    def subscribe_live(
        self, accepts: Callable[[str], bool], *, accepts_event: Callable[[KernelEvent], bool] | None = None,
    ) -> LiveEventSubscription:
        """Attach synchronously, before a streaming response can send headers."""
        subscription = LiveEventSubscription(
            self._subscribers.discard, accepts=accepts, queue_items=self._subscriber_items,
            voice_chars=self._subscriber_audio_chars, accepts_event=accepts_event,
        )
        self._subscribers.add(subscription)
        return subscription

    async def stream(self, *, include_voice: bool = True):
        # Generic projected clients retain their prior non-voice replay.
        # Only voice clients should have private live audio in their queues.
        subscriber = self.subscribe_live(lambda name: include_voice or name not in _TRANSIENT_VOICE)
        try:
            for event in tuple(self._history):
                yield event
            async for event in subscriber:
                yield event
        finally:
            subscriber.close()
