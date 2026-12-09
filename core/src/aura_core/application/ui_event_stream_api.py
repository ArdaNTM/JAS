"""Local-only SSE projection for explicitly approved UI event types."""
from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncGenerator, AsyncIterator
from datetime import UTC, datetime
from time import monotonic_ns

from anyio import CancelScope
from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from aura_core.application.live_events import LiveEventBroker, LiveEventSubscription
from aura_core.application.voice_event_wake import CorrelatedVoiceEvent
from aura_core.kernel.events import KernelEvent
from aura_core.security.local_only import require_local_http_request


router = APIRouter(tags=["ui-live-events"])

# Never expose the unrestricted Kernel EventBus to browser clients.
_UI_EVENT_ALLOWLIST = frozenset({
    "SpeechAudioReady",
    "SpeechAudioStop",
    "ProactiveNotificationReady",
    "HUDPanelShown",
    "HUDVisionScanStarted",
    "HUDVisionScanEnded",
})
_OPERATIONAL_WARNING_CODES = {
    "ServiceFailed": "service_failed",
    "CapabilityUnavailable": "capability_unavailable",
}


def project_ui_event(event: dict[str, object]) -> dict[str, object] | None:
    name = event.get("event")
    if type(name) is not str:
        return None
    if name in _OPERATIONAL_WARNING_CODES:
        # Keep identifiers, provider errors, text and credentials out of this stream.
        return {"event": "AURAOperationalWarning", "timestamp": event.get("timestamp"),
                "data": {"code": _OPERATIONAL_WARNING_CODES[name]}}
    return event if name in _UI_EVENT_ALLOWLIST else None


SSE_HEARTBEAT_SECONDS = 15.0


class _SubscribedResponse(StreamingResponse):
    def __init__(self, content: AsyncGenerator[str, None], subscription: LiveEventSubscription) -> None:
        super().__init__(content, media_type="text/event-stream", headers={
            "Cache-Control": "no-store, no-transform",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        })
        self._subscription = subscription
        self._source_content = content

    async def __call__(self, scope, receive, send) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            # Disconnect before any body iteration also releases a subscription.
            self._subscription.close()
            # Release the currently suspended frame as well, even if a proxy
            # disconnected during await send() rather than during __anext__.
            with CancelScope(shield=True):
                await self._source_content.aclose()


@router.get("/api/events/stream")
async def ui_event_stream(request: Request) -> StreamingResponse:
    require_local_http_request(request)
    broker = getattr(request.app.state, "live_events", None)
    if not isinstance(broker, LiveEventBroker):
        # Keep the route available during degraded startup, but fail closed.
        async def unavailable() -> AsyncIterator[str]:
            yield "event: error\ndata: {\"error\":\"event_stream_unavailable\"}\n\n"
        return StreamingResponse(unavailable(), media_type="text/event-stream", status_code=503)

    connected_order = monotonic_ns()
    connected_at = datetime.now(UTC)

    def after_connection(event: KernelEvent) -> bool:
        # Only the stock correlated voice publisher can carry this process-
        # local ordering proof. Wall time remains visible as display data;
        # it cannot lose fresh audio or revive an old queued voice frame.
        if (isinstance(event, CorrelatedVoiceEvent)
                and event.event_type in ("SpeechAudioReady", "SpeechAudioStop")
                and event.source_component == "aura.audio_player"):
            return event.published_order_ns > connected_order
        timestamp = event.timestamp
        if timestamp.tzinfo is None:
            timestamp = timestamp.replace(tzinfo=UTC)
        return timestamp >= connected_at

    # Attach before returning the ASGI response (headers may notify the
    # browser); discard stale Kernel backlog before it takes queue capacity.
    event_iterator = broker.subscribe_live(
        lambda name: name in _UI_EVENT_ALLOWLIST or name in _OPERATIONAL_WARNING_CODES,
        accepts_event=after_connection,
    )

    async def stream() -> AsyncGenerator[str, None]:
        pending_event: asyncio.Task[dict[str, object]] | None = None
        try:
            # Tell clients immediately that the stream is established. This is an
            # SSE comment, not an application event, and does not expose Kernel events.
            yield ": connected\n\n"
            while True:
                if pending_event is None:
                    pending_event = asyncio.create_task(event_iterator.__anext__())
                done, _ = await asyncio.wait(
                    {pending_event},
                    timeout=SSE_HEARTBEAT_SECONDS,
                )
                if not done:
                    if await request.is_disconnected():
                        break
                    # Heartbeats make idle connections observable and prevent
                    # intermediaries from treating a healthy stream as stalled.
                    yield ": keep-alive\n\n"
                    continue

                try:
                    event = pending_event.result()
                except StopAsyncIteration:
                    break
                pending_event = None
                if event_iterator.closed or await request.is_disconnected():
                    break
                projected = project_ui_event(event)
                if projected is None:
                    continue
                payload = json.dumps(projected, ensure_ascii=False, separators=(",", ":"))
                # Pull no second large packet while the transport sends this one.
                yield f"data: {payload}\n\n"
        except asyncio.CancelledError:
            raise
        finally:
            if pending_event is not None and not pending_event.done():
                pending_event.cancel()
                await asyncio.gather(pending_event, return_exceptions=True)
            event_iterator.close()

    return _SubscribedResponse(stream(), event_iterator)
