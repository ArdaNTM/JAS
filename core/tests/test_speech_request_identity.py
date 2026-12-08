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
