import asyncio

from fastapi import FastAPI
from fastapi.testclient import TestClient

from aura_core.application.full_duplex_session import EventBusAudioPlayer, FullDuplexSessionManager
from aura_core.application.speech_api import router
from aura_core.application.ui_event_stream_api import project_ui_event
from aura_core.kernel.events import EventBus


def test_authenticated_local_request_id_reaches_real_audio_event_and_legacy_omits_it():
    sent = []
    calls = []

    class LocalSynth:
        async def synthesize(self, text, *, session_id):
            calls.append((text, session_id))
            return {"audio_base64": "YQ==", "mime_type": "audio/wav",
                    "speech_request_id": "untrusted-provider-payload"}

    bus = EventBus()
    bus.subscribe("SpeechAudioReady", sent.append)
    manager = FullDuplexSessionManager(recognizer=object(), synthesizer=LocalSynth(),
                                      player=EventBusAudioPlayer(bus))
    app = FastAPI()
    app.include_router(router)
    app.state.speech_session_manager = manager
    app.state.http_bearer_token = "a" * 48
    app.state.http_principal_id = "local_owner"
    token = {"Authorization": f"Bearer {app.state.http_bearer_token}"}
    body = {"session_id": "local-session", "confirmed": True}
    first = "cf8185dc-aca2-453c-8f86-f54aa288b99d"
    next_id = "cf8185dc-aca2-453c-8f86-f54aa288b99e"
    with TestClient(app) as client:
        assert client.post("/api/speech/sessions", json=body, headers=token).status_code == 200
        assert client.post("/api/speech/sessions/speak", json={**body, "text": "Selam", "speech_request_id": "e" * 128}, headers=token).status_code == 422
        assert client.post("/api/speech/sessions/speak", json={**body, "text": "Selam", "speech_request_id": first}).status_code == 401
        for request_id in (first, next_id, None):
            request = {**body, "text": "Selam"}
            if request_id is not None:
                request["speech_request_id"] = request_id
            result = client.post("/api/speech/sessions/speak", json=request, headers=token)
            assert result.status_code == 200
            assert result.json().get("speech_request_id") == request_id
    async def dispatch():
        for _ in calls:
            assert await bus.dispatch_once()
    asyncio.run(dispatch())
    projected = [project_ui_event({"event": item.event_type, "data": item.payload}) for item in sent]
    assert [item["data"].get("speech_request_id") for item in projected] == [first, next_id, None]
    assert all(item["data"]["session_id"] == body["session_id"] for item in projected)
    assert len(calls) == 3


def test_correlated_disconnect_abandons_only_its_synthesis_on_actual_local_http():
    import socket
    from contextlib import suppress
    from uuid import uuid4

    import httpx
    import uvicorn

    async def verify():
        started = asyncio.Queue()
        cancelled = asyncio.Queue()
        played = []

        class FakeSynth:
            async def synthesize(self, text, *, session_id):
                if text == "Yeni yanıt":
                    return "valid"
                started.put_nowait(text)
                try:
                    await asyncio.Future()
                finally:
                    cancelled.put_nowait(text)

        class FakePlayer:
            async def play(self, audio, *, session_id, speech_request_id=None):
                played.append((session_id, speech_request_id, audio))

            async def stop(self, *, session_id):
                pass

        manager = FullDuplexSessionManager(
            recognizer=object(), synthesizer=FakeSynth(), player=FakePlayer(),
        )
        app = FastAPI()
        app.include_router(router)
        app.state.speech_session_manager = manager
        token = app.state.http_bearer_token = "t" * 40
        app.state.http_principal_id = "local_owner"
        server = uvicorn.Server(uvicorn.Config(
            app, lifespan="off", log_level="error", timeout_graceful_shutdown=1,
        ))
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            task = asyncio.create_task(server.serve(sockets=[sock]))
            try:
                async with asyncio.timeout(4):
                    while not server.started and not task.done():
                        await asyncio.sleep(.01)
                    assert server.started
                async with httpx.AsyncClient(
                    base_url=f"http://127.0.0.1:{sock.getsockname()[1]}",
                    headers={"Authorization": f"Bearer {token}"}, trust_env=False, timeout=3,
                ) as client:
                    base = {"session_id": "test-session", "confirmed": True}
                    path = "/api/speech/sessions"
                    assert (await client.post(path, json=base)).status_code == 200
                    first = asyncio.create_task(client.post(f"{path}/speak", json={
                        **base, "speech_request_id": str(uuid4()), "text": "Bırakılan ses",
                    }))
                    assert await asyncio.wait_for(started.get(), 1) == "Bırakılan ses"
                    first.cancel()
                    with suppress(asyncio.CancelledError):
                        await first
                    assert await asyncio.wait_for(cancelled.get(), 2) == "Bırakılan ses"
                    async with asyncio.timeout(1):
                        while manager.snapshot().state != "listening":
                            await asyncio.sleep(.005)

                    manual = asyncio.create_task(client.post(f"{path}/speak", json={
                        **base, "speech_request_id": str(uuid4()), "text": "Kesilen ses",
                    }))
                    assert await asyncio.wait_for(started.get(), 1) == "Kesilen ses"
                    assert (await client.post(f"{path}/interrupt", json=base)).status_code == 200
                    assert (await manual).status_code == 409
                    assert await asyncio.wait_for(cancelled.get(), 1) == "Kesilen ses"

                    fresh_id = str(uuid4())
                    reply = await client.post(f"{path}/speak", json={
                        **base, "speech_request_id": fresh_id, "text": "Yeni yanıt",
                    })
                    assert reply.status_code == 200
                    assert reply.json()["speech_request_id"] == fresh_id
                    assert played == [(base["session_id"], fresh_id, "valid")]
            finally:
                server.should_exit = True
                await asyncio.wait_for(task, 4)

    asyncio.run(verify())


def test_slow_interrupted_provider_cannot_publish_stop_after_fresh_audio_on_real_sse(monkeypatch):
    """The browser treats a same-session Stop as authoritative; verify causal wire order."""
    import json
    import socket
    from uuid import uuid4

    import httpx
    import uvicorn

    from aura_core.application.live_events import LiveEventBroker
    from aura_core.application.ui_event_stream_api import router as events_router

    async def verify():
        entered_old = asyncio.Event()
        retiring_old = asyncio.Event()
        release_old = asyncio.Event()
        broker = LiveEventBroker()
        bus = EventBus()
        bus.subscribe("*", broker.publish)

        class Voice:
            async def synthesize(self, text, *, session_id):
                if text == "Eski yanıt":
                    entered_old.set()
                    try:
                        await asyncio.Future()
                    finally:
                        retiring_old.set()
                        await release_old.wait()
                return {"audio_base64": "YQ==", "mime_type": "audio/wav"}

        class WirePlayer(EventBusAudioPlayer):
            async def play(self, audio, *, session_id, speech_request_id=None):
                await super().play(audio, session_id=session_id, speech_request_id=speech_request_id)
                assert await bus.dispatch_once()

            async def stop(self, *, session_id, interrupt_request_id=None):
                await super().stop(session_id=session_id, interrupt_request_id=interrupt_request_id)
                assert await bus.dispatch_once()

        manager = FullDuplexSessionManager(
            recognizer=object(), synthesizer=Voice(), player=WirePlayer(bus),
        )
        app = FastAPI()
        app.include_router(router)
        app.include_router(events_router)
        app.state.live_events = broker
        app.state.speech_session_manager = manager
        token = app.state.http_bearer_token = "t" * 40
        app.state.http_principal_id = "local_owner"
        server = uvicorn.Server(uvicorn.Config(
            app, lifespan="off", log_level="error", timeout_graceful_shutdown=1,
        ))
        pending = []
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
            monkeypatch.setenv("AURA_CORE_PORT", str(port))
            task = asyncio.create_task(server.serve(sockets=[sock]))
            try:
                async with asyncio.timeout(4):
                    while not server.started and not task.done():
                        await asyncio.sleep(.01)
                    assert server.started
                async with httpx.AsyncClient(
                    base_url=f"http://127.0.0.1:{port}", trust_env=False, timeout=3,
                    headers={"Authorization": f"Bearer {token}"},
                ) as client:
                    base = {"session_id": "test-browser-session", "confirmed": True}
                    path = "/api/speech/sessions"
                    assert (await client.post(path, json=base)).status_code == 200
                    async with client.stream("GET", "/api/events/stream") as stream:
                        assert stream.status_code == 200
                        lines = stream.aiter_lines()
                        assert await anext(lines) == ": connected"
                        old = asyncio.create_task(client.post(f"{path}/speak", json={
                            **base, "speech_request_id": str(uuid4()), "text": "Eski yanıt",
                        }))
                        pending.append(old)
                        await asyncio.wait_for(entered_old.wait(), 1)
                        invalid = await client.post(f"{path}/interrupt", json={**base, "interrupt_request_id": "unbounded"})
                        assert invalid.status_code == 422
                        assert not retiring_old.is_set()
                        cut_id = str(uuid4())
                        cutting = asyncio.create_task(client.post(f"{path}/interrupt", json={
                            **base, "interrupt_request_id": cut_id,
                        }))
                        pending.append(cutting)
                        await asyncio.wait_for(retiring_old.wait(), 1)

                        new_id = str(uuid4())
                        before = manager.snapshot().generation
                        fresh = asyncio.create_task(client.post(f"{path}/speak", json={
                            **base, "speech_request_id": new_id, "text": "Yeni yanıt",
                        }))
                        pending.append(fresh)
                        rows = []

                        async def receive_row():
                            async with asyncio.timeout(1):
                                while True:
                                    line = await anext(lines)
                                    if line.startswith("data: "):
                                        return json.loads(line[6:])

                        # Genuine TCP/SSE delivery: Stop is already on the
                        # reader while the old provider still owns cleanup.
                        rows.append(await receive_row())
                        assert rows[0]["event"] == "SpeechAudioStop"
                        async with asyncio.timeout(.5):
                            while manager.snapshot().generation == before:
                                await asyncio.sleep(.001)
                        assert not fresh.done()
                        assert not release_old.is_set()
                        release_old.set()
                        assert (await old).status_code == 409
                        assert (await cutting).status_code == 200
                        fresh_result = await fresh
                        assert fresh_result.status_code == 200
                        assert fresh_result.json()["speech_request_id"] == new_id
                        rows.append(await receive_row())
                        assert [row["event"] for row in rows] == ["SpeechAudioStop", "SpeechAudioReady"]
                        assert all(row["data"]["session_id"] == base["session_id"] for row in rows)
                        assert rows[0]["data"]["interrupt_request_id"] == cut_id
                        assert rows[1]["data"]["speech_request_id"] == new_id
            finally:
                release_old.set()
                if pending:
                    await asyncio.gather(*pending, return_exceptions=True)
                server.should_exit = True
                await asyncio.wait_for(task, 4)

    asyncio.run(verify())
