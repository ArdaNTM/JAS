from __future__ import annotations

import asyncio
from types import SimpleNamespace

import pytest

from aura_core.application import ui_event_stream_api
from aura_core.application.live_events import LiveEventBroker
from aura_core.kernel.events import KernelEvent


class FakeLocalRequest:
    def __init__(self, broker: LiveEventBroker) -> None:
        self.client = SimpleNamespace(host="127.0.0.1")
        self.headers = {"host": "127.0.0.1:8765"}
        self.app = SimpleNamespace(state=SimpleNamespace(live_events=broker))

    async def is_disconnected(self) -> bool:
        return False


def test_sse_sends_initial_comment_heartbeat_and_allowlisted_events(monkeypatch) -> None:
    monkeypatch.setenv("AURA_CORE_PORT", "8765")
    monkeypatch.setattr(ui_event_stream_api, "SSE_HEARTBEAT_SECONDS", 0.01)

    async def scenario() -> None:
        broker = LiveEventBroker()
        response = await ui_event_stream_api.ui_event_stream(FakeLocalRequest(broker))
        iterator = response.body_iterator

        try:
            first = await anext(iterator)
            assert first == ": connected\n\n"

            heartbeat = await asyncio.wait_for(anext(iterator), timeout=0.2)
            assert heartbeat == ": keep-alive\n\n"

            broker.publish(KernelEvent(
                event_type="SpeechAudioReady",
                source_component="test",
                payload={"principal_id": "local_owner", "session_id": "test-session"},
            ))
            event_frame = await asyncio.wait_for(anext(iterator), timeout=0.2)
            assert event_frame.startswith("data: ")
            assert '"event":"SpeechAudioReady"' in event_frame
        finally:
            await iterator.aclose()

    asyncio.run(scenario())


def test_sse_does_not_forward_non_allowlisted_kernel_events(monkeypatch) -> None:
    monkeypatch.setenv("AURA_CORE_PORT", "8765")
    monkeypatch.setattr(ui_event_stream_api, "SSE_HEARTBEAT_SECONDS", 0.01)

    async def scenario() -> None:
        broker = LiveEventBroker()
        response = await ui_event_stream_api.ui_event_stream(FakeLocalRequest(broker))
        iterator = response.body_iterator

        try:
            assert await anext(iterator) == ": connected\n\n"
            broker.publish(KernelEvent(
                event_type="TaskCreated",
                source_component="test",
                payload={"task_id": "private-task"},
            ))
            # The task event is deliberately filtered; the next frame is a heartbeat.
            frame = await asyncio.wait_for(anext(iterator), timeout=0.2)
            assert frame == ": keep-alive\n\n"
        finally:
            await iterator.aclose()

    asyncio.run(scenario())


def _audio(voice_id: str, text: str = "YQ==") -> KernelEvent:
    return KernelEvent(
        event_type="SpeechAudioReady", source_component="test",
        payload={"session_id": "test-acoustic", "speech_request_id": voice_id, "audio_base64": text},
    )


def _cut(voice_id: str) -> KernelEvent:
    return KernelEvent(
        event_type="SpeechAudioStop", source_component="test",
        payload={"session_id": "test-acoustic", "target_speech_request_id": voice_id},
    )


def test_registered_sse_receives_events_published_between_headers_and_body(monkeypatch) -> None:
    monkeypatch.setenv("AURA_CORE_PORT", "8765")

    async def scenario() -> None:
        broker = LiveEventBroker()
        response = await ui_event_stream_api.ui_event_stream(FakeLocalRequest(broker))
        frames: list[bytes] = []
        response_started = asyncio.Event()
        hang_transport = asyncio.Event()

        async def send(message: dict) -> None:
            if message["type"] == "http.response.start":
                # Header delivery and body scheduling are different steps:
                # publish a normal reply as soon as the connection is open.
                broker.publish(_audio("first", "QUJD"))
                broker.publish(_cut("first"))
                response_started.set()
                await hang_transport.wait()
            else:
                frames.append(message["body"])
                if len(frames) == 3:
                    raise OSError("test connection closed")

        async def receive() -> dict:
            await asyncio.Future()
            raise AssertionError("unreachable")

        from starlette.requests import ClientDisconnect
        with pytest.raises(ClientDisconnect):
            call = asyncio.create_task(response({"type": "http", "asgi": {"spec_version": "2.4"}}, receive, send))
            try:
                await asyncio.wait_for(response_started.wait(), 0.3)
                assert not frames
                hang_transport.set()
                await asyncio.wait_for(call, 0.4)
            finally:
                call.cancel()
                await asyncio.gather(call, return_exceptions=True)

        assert frames[0] == b": connected\n\n"
        assert b'"SpeechAudioReady"' in frames[1] and b'"QUJD"' in frames[1]
        assert b'"SpeechAudioStop"' in frames[2] and b'"target_speech_request_id":"first"' in frames[2]
        assert not broker._subscribers
        assert response.headers["cache-control"].startswith("no-store")
        with pytest.raises(StopAsyncIteration):
            await anext(response.body_iterator)

    asyncio.run(scenario())


def test_no_prior_session_audio_replay_and_new_connection_uses_only_new_events(monkeypatch) -> None:
    monkeypatch.setenv("AURA_CORE_PORT", "8765")
    monkeypatch.setattr(ui_event_stream_api, "SSE_HEARTBEAT_SECONDS", 0.01)

    async def scenario() -> None:
        broker = LiveEventBroker()
        broker.publish(_audio("retired", "QUJD"))
        broker.publish(_cut("retired"))
        broker.publish(KernelEvent(event_type="TaskCreated", source_component="test"))
        historical = broker.stream()
        try:
            assert (await asyncio.wait_for(anext(historical), 0.2))["event"] == "TaskCreated"
        finally:
            await historical.aclose()
        response = await ui_event_stream_api.ui_event_stream(FakeLocalRequest(broker))
        iterator = response.body_iterator
        try:
            assert (await anext(iterator)) == ": connected\n\n"
            assert (await asyncio.wait_for(anext(iterator), 0.2)) == ": keep-alive\n\n"
            broker.publish(_audio("new"))
            assert '"speech_request_id":"new"' in await asyncio.wait_for(anext(iterator), 0.2)
            assert all(event["event"] not in {"SpeechAudioReady", "SpeechAudioStop"} for event in broker._history)
        finally:
            await iterator.aclose()
        assert not broker._subscribers

    asyncio.run(scenario())


def test_normal_queue_pressure_closes_only_the_behind_voice_observer_then_accepts_fresh_stream(monkeypatch) -> None:
    monkeypatch.setenv("AURA_CORE_PORT", "8765")

    async def scenario() -> None:
        broker = LiveEventBroker(subscriber_items=4, subscriber_audio_chars=8)
        slow = await ui_event_stream_api.ui_event_stream(FakeLocalRequest(broker))
        steady = await ui_event_stream_api.ui_event_stream(FakeLocalRequest(broker))
        slow_stream, steady_stream = slow.body_iterator, steady.body_iterator
        with pytest.raises(StopAsyncIteration):
            async def begin():
                assert (await anext(slow_stream)) == ": connected\n\n"
                assert (await anext(steady_stream)) == ": connected\n\n"
                for voice_id in ("one", "two", "three"):
                    broker.publish(_audio(voice_id, "QUJD"))
                    frame = await asyncio.wait_for(anext(steady_stream), 0.2)
                    assert f'"speech_request_id":"{voice_id}"' in frame
                await asyncio.wait_for(anext(slow_stream), 0.2)
            await begin()

        broker.publish(_cut("three"))
        assert '"target_speech_request_id":"three"' in await asyncio.wait_for(anext(steady_stream), 0.2)
        resumed = await ui_event_stream_api.ui_event_stream(FakeLocalRequest(broker))
        resumed_stream = resumed.body_iterator
        try:
            assert (await anext(resumed_stream)) == ": connected\n\n"
            broker.publish(_audio("fresh"))
            assert '"speech_request_id":"fresh"' in await asyncio.wait_for(anext(resumed_stream), 0.2)
            assert '"speech_request_id":"fresh"' in await asyncio.wait_for(anext(steady_stream), 0.2)
        finally:
            await steady_stream.aclose()
            await resumed_stream.aclose()
        assert not broker._subscribers

    asyncio.run(scenario())


def test_close_with_full_live_queue_releases_ctxt_and_pending_wait() -> None:

    async def scenario() -> None:
        broker = LiveEventBroker(subscriber_items=1, subscriber_audio_chars=8)
        stalled = broker.subscribe_live(lambda _: True)
        broker.publish(_audio("first"))
        broker.publish(_cut("first"))
        with pytest.raises(StopAsyncIteration):
            await anext(stalled)
        assert not broker._subscribers

        waiting = broker.subscribe_live(lambda _: True)
        pending = asyncio.create_task(anext(waiting))
        await asyncio.sleep(0)
        waiting.close()
        with pytest.raises(StopAsyncIteration):
            await asyncio.wait_for(pending, 0.2)
        assert not broker._subscribers

    asyncio.run(scenario())


@pytest.mark.parametrize("spec", ["2.3", "2.4"])
def test_failed_initial_transport_retires_registered_subscription_without_body(monkeypatch, spec) -> None:
    monkeypatch.setenv("AURA_CORE_PORT", "8765")

    async def scenario() -> None:
        broker = LiveEventBroker()
        response = await ui_event_stream_api.ui_event_stream(FakeLocalRequest(broker))

        async def send(message: dict) -> None:
            assert message["type"] == "http.response.start"
            voice = _audio("valid-first")
            broker.publish(voice)
            raise OSError("closed while writing headers")

        async def receive() -> dict:
            await asyncio.Future()
            raise AssertionError("unreachable")

        # ASGI versions differ in how they surface connection failure; the
        # registered subscriber and already-enqueued packet must retire in both.
        with pytest.raises(Exception) as caught:
            await response({"type":"http","asgi":{"spec_version":spec}},receive,send)
        assert any(token in type(caught.value).__name__ for token in ("Disconnect", "ExceptionGroup", "OSError"))
        assert not broker._subscribers
        assert not broker._history
        with pytest.raises(StopAsyncIteration):
            await anext(response.body_iterator)

    asyncio.run(scenario())


def test_non_voice_observer_stays_available_and_keeps_generic_history() -> None:
    async def scenario() -> None:
        broker = LiveEventBroker(max_events=2, subscriber_items=2, subscriber_audio_chars=4)
        for name in ("PlanStepStarted", "TaskCreated", "TaskUpdated"):
            broker.publish(KernelEvent(event_type=name, source_component="test"))
        observer = broker.stream(include_voice=False)
        try:
            assert (await anext(observer))["event"] == "TaskCreated"
            assert (await anext(observer))["event"] == "TaskUpdated"
            for name in ("a", "b", "c"):
                broker.publish(_audio(name))
            broker.publish(_cut("c"))
            broker.publish(KernelEvent(event_type="PlanStepStarted", source_component="test"))
            available = await asyncio.wait_for(anext(observer), 0.2)
            assert available["event"] == "PlanStepStarted"
        finally:
            await observer.aclose()
        assert not broker._subscribers
        assert [event["event"] for event in broker._history] == ["TaskUpdated", "PlanStepStarted"]

    asyncio.run(scenario())
