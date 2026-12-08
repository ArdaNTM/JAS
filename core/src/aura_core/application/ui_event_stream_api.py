"""Local-only SSE projection for explicitly approved UI event types."""
from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncGenerator, AsyncIterator
from datetime import UTC, datetime

from anyio import CancelScope
from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from aura_core.application.live_events import LiveEventBroker, LiveEventSubscription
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

    connected_at = datetime.now(UTC)
    # EventSource onopen can fire on headers. Attach before returning the
    # ASGI response, not after the first body/connected comment is pulled.
    event_iterator = broker.subscribe_live(lambda name: name in _UI_EVENT_ALLOWLIST or name in _OPERATIONAL_WARNING_CODES)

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
                try:
                    event_time = datetime.fromisoformat(str(event.get("timestamp", "")))
                    if event_time.tzinfo is None:
                        event_time = event_time.replace(tzinfo=UTC)
                    if event_time < connected_at:
                        continue
                except ValueError:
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
