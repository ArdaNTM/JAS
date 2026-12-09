"""Device-free scheduling tests through the managed publisher and real loopback SSE."""

from __future__ import annotations

import asyncio
import base64
import io
import json
import socket
import wave
from contextlib import asynccontextmanager

import httpx
import uvicorn
from fastapi import FastAPI

from aura_core.application import speech_api, ui_event_stream_api
from aura_core.application.event_bridge import EventBusLiveBridge
from aura_core.application.full_duplex_session import EventBusAudioPlayer, FullDuplexSessionManager
from aura_core.application.live_events import LiveEventBroker
from aura_core.application.voice_event_wake import track_idle_bridge, wake_idle_voice_bridge
from aura_core.kernel.events import EventBus, EventPriority, KernelEvent


class ObservedIdleBus(EventBus):
    """Observe the actual dispatch loop reaching its empty-queue branch."""
    def __init__(self) -> None:
        super().__init__()
        self.idle_count = 0

    async def dispatch_once(self) -> bool:
        progressed = await super().dispatch_once()
        if not progressed:
            self.idle_count += 1
        return progressed


class LocalRecognition:
    async def start_session(self, session_id):
        return None

    async def close_session(self, session_id):
        return None

    async def consume_pcm(self, payload, *, session_id, end):
        raise AssertionError("This fixture must not capture audio")


class LocalVoice:
    async def synthesize(self, text, *, session_id):
        assert text == "Yalnızca test." and session_id == "test-wake-session"
        # Authenticated session -> real publisher; deliberately no native voice
        # service or media device. An encoded payload tests correlation, not sound.
        return {"audio_base64": "QUJD", "mime_type": "audio/wav"}


@asynccontextmanager
async def serve_voice(monkeypatch, idle_interval, *, synthesizer=None):
    monkeypatch.setattr(speech_api, "_voice_readiness", lambda _: {"local_acoustic_conversation_available": True})
    bus = ObservedIdleBus()
    broker = LiveEventBroker()
    bridge = EventBusLiveBridge(bus, broker, interval_seconds=idle_interval)
    manager = FullDuplexSessionManager(recognizer=LocalRecognition(), synthesizer=synthesizer or LocalVoice(),
                                       player=EventBusAudioPlayer(bus))

    app = FastAPI()
    app.include_router(speech_api.router)
    app.include_router(ui_event_stream_api.router)
    app.state.speech_session_manager = manager
    app.state.live_events = broker
    app.state.http_bearer_token = token = "w" * 48  # ephemeral fixture only
    app.state.http_principal_id = "local_owner"
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        monkeypatch.setenv("AURA_CORE_PORT", str(port))
        server = uvicorn.Server(uvicorn.Config(app, lifespan="off", log_level="error", timeout_graceful_shutdown=1))
        job = asyncio.create_task(server.serve(sockets=[sock]))
        try:
            async with asyncio.timeout(4):
                while not server.started and not job.done():
                    await asyncio.sleep(.01)
                assert server.started
            async with httpx.AsyncClient(base_url=f"http://127.0.0.1:{port}", trust_env=False,
                                         headers={"Authorization": f"Bearer {token}"}, timeout=4) as client:
                session = {"session_id": "test-wake-session", "confirmed": True}
                reply = await client.post("/api/speech/sessions", json={**session, "acoustic_chat": True})
                assert reply.status_code == 200 and reply.json()["targeted_interrupt"] is True
                await bridge.start()
                yield client, bus, bridge, session
        finally:
            await bridge.stop()
            server.should_exit = True
            await asyncio.wait_for(job, 4)


async def json_event(lines):
    while True:
        line = await anext(lines)
        if line.startswith("data: "):
            return json.loads(line[6:])


def test_confirmed_speak_and_exact_interrupt_wake_idle_kernel_bridge_over_real_loopback(monkeypatch):
    async def scenario():
        async with serve_voice(monkeypatch, idle_interval=3.0) as (client, bus, _, session):
            async with client.stream("GET", "/api/events/stream") as stream:
                assert stream.status_code == 200
                lines = stream.aiter_lines()
                assert await anext(lines) == ": connected"
                assert bus.idle_count == 1, "production bridge reached idle, not an already-busy drain"

                # The hint wakes the idle bridge; the player uses the
                # existing real-time lane, ahead of queued HUD work.
                bus.publish(KernelEvent(event_type="HUDPanelShown", source_component="fixture",
                                        payload={"slot": "earlier"}))
                speech_id = "ab3a4b99-2489-434f-9f2c-0ed3099d03f0"
                marker = "ac6e1371-37bd-4270-bfe5-fec3ffd78f00"
                before = asyncio.get_running_loop().time()
                # Unpatched idle polling is three seconds; use generous elapsed
                # bounds on local simulated transport, not production timing.
                async with asyncio.timeout(1.5):
                    result = await client.post("/api/speech/sessions/speak",
                                               json={**session, "speech_request_id": speech_id, "text": "Yalnızca test."})
                    assert result.status_code == 200 and result.json()["speech_request_id"] == speech_id
                    reply, earlier = await json_event(lines), await json_event(lines)
                assert asyncio.get_running_loop().time() - before < 1.5
                assert earlier["event"] == "HUDPanelShown" and earlier["data"]["slot"] == "earlier"
                assert reply["event"] == "SpeechAudioReady"
                assert reply["data"]["speech_request_id"] == speech_id
                assert reply["data"]["audio_base64"] == "QUJD"
                assert bus.idle_count == 2

                # A useful targeted call after completed synthesis must still
                # get its STOP before the bridge's next fallback tick.
                async with asyncio.timeout(1.5):
                    cut = await client.post("/api/speech/sessions/interrupt", json={
                        **session, "target_speech_request_id": speech_id, "interrupt_request_id": marker,
                    })
                    assert cut.status_code == 200 and cut.json()["applied"] is True
                    stop = await json_event(lines)
                assert stop["event"] == "SpeechAudioStop"
                assert stop["data"]["target_speech_request_id"] == speech_id
                assert stop["data"]["interrupt_request_id"] == marker
                assert bus.idle_count == 3

    asyncio.run(scenario())


def test_idle_hint_is_scoped_unregisters_exact_listener_and_does_not_replace_poll():
    async def scenario():
        own_bus, other_bus = EventBus(), EventBus()
        own, other = asyncio.Event(), asyncio.Event()
        untrack = track_idle_bridge(own_bus, own)
        release_other = track_idle_bridge(other_bus, other)
        try:
            wake_idle_voice_bridge(own_bus)
            assert own.is_set() and not other.is_set()
            own.clear()
            replacement = asyncio.Event()
            release_replacement = track_idle_bridge(own_bus, replacement)
            try:
                untrack()
                untrack()  # repeat stop must not unregister a replacement
                wake_idle_voice_bridge(own_bus)
                assert replacement.is_set() and not own.is_set() and not other.is_set()
            finally:
                release_replacement()
            wake_idle_voice_bridge(own_bus)
            assert not own.is_set()
        finally:
            release_other()

        broker = LiveEventBroker()
        fallback = EventBusLiveBridge(own_bus, broker, interval_seconds=0.01)
        live = broker.subscribe_live(lambda kind: kind == "HUDPanelShown")
        try:
            await fallback.start()
            await asyncio.sleep(.002)  # let the actual kernel task enter fallback
            own_bus.publish(KernelEvent(event_type="HUDPanelShown", source_component="fixture"))
            assert (await asyncio.wait_for(anext(live), .5))["event"] == "HUDPanelShown"
            await fallback.stop()
            await fallback.start()  # fresh lifetime, still exact same broker and bus
            own_bus.publish(KernelEvent(event_type="HUDPanelShown", source_component="fixture-restart"))
            item = await asyncio.wait_for(anext(live), .5)
            assert item["source"] == "fixture-restart"
        finally:
            await fallback.stop()
            live.close()

    asyncio.run(scenario())


def test_real_sse_replies_survive_clock_rollback_without_delivering_preconnection_voice(monkeypatch):
    from datetime import UTC, datetime, timedelta

    from aura_core.kernel import events as kernel_events

    async def scenario():
        async with serve_voice(monkeypatch, idle_interval=3.0) as (client, _, bridge, session):
            old_id = "0f961fd5-a89f-4fdb-89e7-5e3227916aa5"
            fresh_id = "8692aad2-3700-4aba-8e55-727478efe209"
            wall = datetime.now(UTC)
            shifted = wall + timedelta(hours=1)

            class EventWallClock:
                @staticmethod
                def now(_zone):
                    return shifted

            monkeypatch.setattr(kernel_events, "datetime", EventWallClock)
            # Leave a genuine authenticated ready event in the Kernel queue
            # before SSE attaches. Its UTC display clock is ahead of the
            # caller's then-adjusted wall clock, not a way to resurrect it.
            await bridge.stop()
            earlier = await client.post("/api/speech/sessions/speak", json={
                **session, "speech_request_id": old_id, "text": "Yalnızca test.",
            })
            assert earlier.status_code == 200 and earlier.json()["speech_request_id"] == old_id
            # Start dispatch only with a subscriber present, so this is
            # not just the broker's existing no-replay guarantee.
            async with client.stream("GET", "/api/events/stream") as stream:
                assert stream.status_code == 200
                lines = stream.aiter_lines()
                assert await anext(lines) == ": connected"
                shifted = wall - timedelta(hours=1)
                await bridge.start()
                fresh = await client.post("/api/speech/sessions/speak", json={
                    **session, "speech_request_id": fresh_id, "text": "Yalnızca test.",
                })
                assert fresh.status_code == 200 and fresh.json()["speech_request_id"] == fresh_id
                reply = await asyncio.wait_for(json_event(lines), 1.5)
                assert reply["event"] == "SpeechAudioReady"
                assert reply["data"]["speech_request_id"] == fresh_id
                assert reply["data"]["audio_base64"] == "QUJD"
                assert reply["timestamp"] == shifted.isoformat()
                assert set(reply) == {"id", "event", "source", "timestamp", "correlation_id", "data", "metadata"}
                assert reply["metadata"] == {}

                cut = await client.post("/api/speech/sessions/interrupt", json={
                    **session, "target_speech_request_id": fresh_id,
                })
                assert cut.status_code == 200 and cut.json()["applied"] is True
                stopped = await asyncio.wait_for(json_event(lines), 1.5)
                assert stopped["event"] == "SpeechAudioStop"
                assert stopped["data"]["target_speech_request_id"] == fresh_id
                assert stopped["metadata"] == {}

    asyncio.run(scenario())


class LocalWave:
    """A verifiable audio fixture, not a model or a physical audio device."""

    samples = b"\x00\x00\x00\x20\x00\xe0" * 100

    async def synthesize(self, text, *, session_id):
        assert text in {"İlk yanıt.", "Sonraki yanıt."} and session_id == "test-wake-session"
        buffer = io.BytesIO()
        with wave.open(buffer, "wb") as stream:
            stream.setparams((1, 2, 16000, 0, "NONE", "not compressed"))
            stream.writeframes(self.samples)
        return {"audio_base64": base64.b64encode(buffer.getvalue()).decode("ascii"),
                "mime_type": "audio/wav"}


def test_real_sse_delivers_ordered_audio_and_cuts_before_queued_notification(monkeypatch):
    async def scenario():
        audio = LocalWave()
        async with serve_voice(monkeypatch, idle_interval=3.0, synthesizer=audio) as (client, bus, _, session):
            held_first = asyncio.Event()
            allow_first = asyncio.Event()
            held_last = asyncio.Event()
            allow_last = asyncio.Event()
            observed = []

            async def block(event):
                slot = event.payload["slot"]
                if slot == "in-flight":
                    held_first.set()
                    await allow_first.wait()
                elif slot == "queued":
                    held_last.set()
                    await allow_last.wait()
                observed.append((slot, event.priority))

            remove_block = bus.subscribe("HUDPanelShown", block)
            first_id = "ab3a4b99-2489-434f-9f2c-0ed3099d03f0"
            later_id = "8692aad2-3700-4aba-8e55-727478efe209"

            def publish(slot, priority=EventPriority.NORMAL):
                bus.publish(KernelEvent(event_type="HUDPanelShown", source_component="fixture",
                                        priority=priority, payload={"slot": slot}))

            async def speak(text, request_id):
                reply = await client.post("/api/speech/sessions/speak", json={
                    **session, "speech_request_id": request_id, "text": text,
                })
                assert reply.status_code == 200 and reply.json()["speech_request_id"] == request_id

            try:
                async with client.stream("GET", "/api/events/stream") as stream:
                    lines = stream.aiter_lines()
                    assert stream.status_code == 200
                    assert await anext(lines) == ": connected"
                    # The normal handler already entered cannot be preempted;
                    # waking is explicit for this unhinted test publication only.
                    publish("in-flight")
                    wake_idle_voice_bridge(bus)
                    async with asyncio.timeout(2):
                        await held_first.wait()
                    publish("queued")
                    publish("ordinary-follow-up")
                    publish("critical-unchanged", EventPriority.CRITICAL)
                    await speak("İlk yanıt.", first_id)
                    # A legacy, unmarked stop still belongs in the audio FIFO.
                    cut = await client.post("/api/speech/sessions/interrupt", json=session)
                    assert cut.status_code == 200
                    denied = await client.post("/api/speech/sessions/speak",
                                               json={**session, "session_id": "wrong-session",
                                                     "speech_request_id": later_id, "text": "Sonraki yanıt."})
                    assert denied.status_code == 404
                    await speak("Sonraki yanıt.", later_id)
                    targeted = await client.post("/api/speech/sessions/interrupt", json={
                        **session, "target_speech_request_id": later_id,
                    })
                    assert targeted.status_code == 200 and targeted.json()["applied"] is True
                    assert not held_last.is_set() and observed == []

                    allow_first.set()
                    async with asyncio.timeout(2):
                        wire = [await json_event(lines) for _ in range(6)]
                    assert [e["event"] for e in wire] == [
                        "HUDPanelShown", "HUDPanelShown", "SpeechAudioReady",
                        "SpeechAudioStop", "SpeechAudioReady", "SpeechAudioStop",
                    ]
                    assert [wire[i]["data"]["slot"] for i in (0, 1)] == [
                        "in-flight", "critical-unchanged",
                    ]
                    assert [wire[i]["data"]["speech_request_id"] for i in (2, 4)] == [first_id, later_id]
                    assert wire[3]["data"] == {"session_id": session["session_id"]}
                    assert wire[5]["data"]["target_speech_request_id"] == later_id
                    for frame in (wire[2], wire[4]):
                        assert frame["data"]["session_id"] == session["session_id"]
                        pcm = base64.b64decode(frame["data"]["audio_base64"], validate=True)
                        with wave.open(io.BytesIO(pcm)) as wav:
                            assert (wav.getnchannels(), wav.getsampwidth(), wav.getframerate()) == (1, 2, 16000)
                            assert wav.readframes(wav.getnframes()) == audio.samples
                    async with asyncio.timeout(2):
                        await held_last.wait()
                    assert observed == [("in-flight", EventPriority.NORMAL),
                                        ("critical-unchanged", EventPriority.CRITICAL)]
                    allow_last.set()
                    async with asyncio.timeout(2):
                        remainder = [await json_event(lines) for _ in range(2)]
                    assert [e["data"]["slot"] for e in remainder] == ["queued", "ordinary-follow-up"]
                    assert observed[-2:] == [("queued", EventPriority.NORMAL),
                                             ("ordinary-follow-up", EventPriority.NORMAL)]
            finally:
                allow_first.set()
                allow_last.set()
                remove_block()

    asyncio.run(scenario())
