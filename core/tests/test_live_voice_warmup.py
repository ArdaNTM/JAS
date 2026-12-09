"""Read-only local provider fixture; no installed model, microphone or speaker."""
from __future__ import annotations

import asyncio
import json
import socket
from base64 import b64encode
from contextlib import AsyncExitStack, asynccontextmanager

import httpx
import uvicorn
from fastapi import FastAPI, Request
from fastapi.responses import StreamingResponse

from aura_core.application import speech_api
from aura_core.application.api import create_api
from aura_core.application.full_duplex_session import FullDuplexSessionManager
from aura_core.config.backend import BackendConfig
from aura_core.config.runtime import RuntimeConfig


@asynccontextmanager
async def _serve(app):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        server = uvicorn.Server(uvicorn.Config(
            app, log_level="error", lifespan="off", timeout_graceful_shutdown=1,
        ))
        run = asyncio.create_task(server.serve(sockets=[sock]))
        try:
            async with asyncio.timeout(4):
                while not server.started and not run.done():
                    await asyncio.sleep(.01)
                assert server.started
            yield f"http://127.0.0.1:{sock.getsockname()[1]}"
        finally:
            server.should_exit = True
            await asyncio.wait_for(run, 4)


class QuietSyntheticRecognizer:
    async def consume_pcm(self, samples, *, session_id, end):
        assert samples == bytes(6400) and not end
        return {"wake_detected": False, "listening": False}


async def confirmed_quiet_packet(client, session_id, *, headers=None):
    return await client.post("/api/speech/sessions/pcm", headers=headers, json={
        "session_id":session_id,"confirmed":True,"end":False,
        "pcm_base64":b64encode(bytes(6400)).decode(),
    })


def test_warmup_uses_consent_first_and_only_local_configured_model(monkeypatch):
    monkeypatch.setenv("AURA_LIVE_VOICE_PREWARM", "1")
    monkeypatch.setenv("AURA_OLLAMA_FAST_RESPONSE", "0")
    monkeypatch.setenv("AURA_CHAT_MEMORY_ENABLED", "0")

    async def verify():
        local = FastAPI()
        warm_starts = asyncio.Queue()
        warm_stops = asyncio.Queue()
        seen = []

        @local.post("/api/chat")
        async def ollama(request: Request):
            data = await request.json()
            seen.append(data)
            if data["messages"] == []:
                turn = len(seen)
                warm_starts.put_nowait(turn)
                while (await request.receive())["type"] != "http.disconnect":
                    pass
                warm_stops.put_nowait(turn)
                return {"done": True, "done_reason": "load"}

            async def output():
                await asyncio.sleep(.01)
                yield '{"message":{"content":"Hazırım.","thinking":"private sentinel"}}\n'
                yield '{"done":true}\n'

            return StreamingResponse(output())

        async with AsyncExitStack() as stack:
            provider = await stack.enter_async_context(_serve(local))
            config = RuntimeConfig(runtime="ollama", model="ollama/validated-tr")
            app = create_api(config, backend_config=BackendConfig(endpoint=provider))
            app.include_router(speech_api.router)
            manager = FullDuplexSessionManager(recognizer=QuietSyntheticRecognizer(), synthesizer=object(), player=object())
            app.state.speech_session_manager = manager
            app.state.http_bearer_token = "t" * 40
            app.state.http_principal_id = "local_owner"
            monkeypatch.setattr(speech_api, "_voice_readiness",
                                lambda request: {"local_acoustic_conversation_available": True})
            base = await stack.enter_async_context(_serve(app))
            async with httpx.AsyncClient(base_url=base, trust_env=False, timeout=3) as client:
                headers = {"Authorization": "Bearer " + "t" * 40}
                path = "/api/speech/sessions"
                selected = {"session_id": "session-1", "acoustic_chat": True}
                assert (await client.post(path, headers=headers, json=selected)).status_code == 409
                assert (await client.post(path, headers=headers, json={
                    "session_id": "review", "confirmed": True,
                })).status_code == 200
                assert (await client.delete(f"{path}/review", headers=headers)).status_code == 200
                assert not seen
                assert (await client.post(path, headers=headers, json={
                    **selected, "confirmed": True,
                })).json()["acoustic_chat"] is True
                assert (await confirmed_quiet_packet(client, "session-1", headers=headers)).status_code == 200
                assert await asyncio.wait_for(warm_starts.get(), 1) == 1
                assert seen[0] == {
                    "model": "validated-tr", "messages": [], "stream": False, "keep_alive": "5m",
                }
                assert (await client.delete(f"{path}/wrong-id", headers=headers)).status_code == 404
                assert warm_stops.empty()
                assert (await client.delete(f"{path}/session-1", headers=headers)).status_code == 200
                assert await asyncio.wait_for(warm_stops.get(), 1) == 1

                assert (await client.post(path, headers=headers, json={
                    **selected, "session_id": "session-2", "confirmed": True,
                })).status_code == 200
                assert (await confirmed_quiet_packet(client, "session-2", headers=headers)).status_code == 200
                assert await asyncio.wait_for(warm_starts.get(), 1) == 2
                stream = "/api/assistant/respond/stream"
                body = {"conversation_only": True, "message": "Gizli yerel örnek"}
                response = await client.post(stream, headers=headers, json={**body, "live_voice": True})
                assert await asyncio.wait_for(warm_stops.get(), 1) == 2
                assert response.status_code == 200
                assert json.loads(response.text.splitlines()[0]) == {"delta": "Hazırım."}
                assert seen[2]["think"] is False
                assert seen[2]["model"] == "validated-tr"
                assert seen[2]["options"]["num_predict"] == 160
                assert (await client.post(stream, headers=headers, json=body)).status_code == 200
                assert "think" not in seen[3]  # baseline written chat unchanged

    asyncio.run(verify())


def test_disabled_and_nonlocal_routes_do_not_install_prewarmer(monkeypatch):
    monkeypatch.setenv("AURA_LIVE_VOICE_PREWARM", "0")
    config = RuntimeConfig(runtime="ollama", model="validated-tr")
    app = create_api(config, backend_config=BackendConfig(endpoint="http://127.0.0.1:11434"))
    assert not hasattr(app.state, "live_voice_warmup")
    monkeypatch.setenv("AURA_LIVE_VOICE_PREWARM", "1")
    app = create_api(config, backend_config=BackendConfig(endpoint="https://example.invalid"))
    assert not hasattr(app.state, "live_voice_warmup")


def test_closing_capture_is_not_delayed_by_optional_warmup_retirement(monkeypatch):
    from base64 import b64encode

    from aura_core.application.assistant_stream_capacity import AssistantStreamCapacity
    from aura_core.application.live_voice_warmup import LiveVoiceWarmup

    async def verify():
        first_start = asyncio.Event()
        first_cancelled = asyncio.Event()
        release_first_warmup = asyncio.Event()
        second_start = asyncio.Event()
        close_entered = asyncio.Event()
        release_close = asyncio.Event()
        invocations = 0

        async def hold_warmup():
            nonlocal invocations
            invocations += 1
            if invocations == 1:
                first_start.set()
                try:
                    await asyncio.Future()
                finally:
                    first_cancelled.set()
                    await release_first_warmup.wait()
            else:
                second_start.set()
                await asyncio.Future()

        decoded = []
        stops = []

        class Decoder:
            async def consume_pcm(self, payload, *, session_id, end):
                decoded.append((session_id, end))
                return {"wake_detected": False, "listening": False}

            async def close_session(self, session_id):
                close_entered.set()
                await release_close.wait()

        class Player:
            async def stop(self, *, session_id):
                stops.append(session_id)

        app = FastAPI()
        app.include_router(speech_api.router)
        app.state.speech_session_manager = manager = FullDuplexSessionManager(
            recognizer=Decoder(), synthesizer=object(), player=Player(),
        )
        app.state.live_voice_warmup = warmup = LiveVoiceWarmup(hold_warmup)
        app.state.assistant_stream_gate = gate = AssistantStreamCapacity()
        app.state.http_bearer_token = "t" * 40
        app.state.http_principal_id = "local_owner"
        monkeypatch.setattr(speech_api, "_voice_readiness",
                            lambda request: {"local_acoustic_conversation_available": True})
        path = "/api/speech/sessions"
        session = "repeatable"
        selected = {"session_id": session, "acoustic_chat": True, "confirmed": True}
        pcm = {"session_id": session, "confirmed": True, "end": False,
               "pcm_base64": b64encode(bytes(6400)).decode()}
        async with _serve(app) as base, httpx.AsyncClient(
            base_url=base, trust_env=False, timeout=3,
            headers={"Authorization": "Bearer " + "t" * 40},
        ) as client:
            # The first warm request is active and only the owner can close it.
            assert (await client.post(path, json=selected)).status_code == 200
            assert gate._acoustic_session is None
            assert (await client.post(f"{path}/pcm", json=pcm)).status_code == 200
            await asyncio.wait_for(first_start.wait(), 1)
            closer = asyncio.create_task(client.delete(f"{path}/{session}"))
            try:
                await asyncio.wait_for(first_cancelled.wait(), 1)
                # A warm helper blocked on local socket cleanup must not delay
                # capture epoch retirement, renderer stop, or decoder close.
                late = await client.post(f"{path}/pcm", json=pcm)
                assert late.status_code == 409 and decoded == [(session, False)]
                assert close_entered.is_set() and stops == [session]
                assert (await client.post(path, json=selected)).status_code == 409
                release_close.set()
                async with asyncio.timeout(1):
                    while manager.snapshot().state != "idle":
                        await asyncio.sleep(.005)

                # If the user legitimately reopens the same ID while old
                # warm cleanup runs, neither the cleanup nor its callback can
                # cancel the new warm task or clear the acoustic admission.
                assert (await client.post(path, json=selected)).status_code == 200
                assert not second_start.is_set() and gate._acoustic_session is None
                assert (await client.post(f"{path}/pcm", json=pcm)).status_code == 200
                await asyncio.wait_for(second_start.wait(), 1)
                release_first_warmup.set()
                assert (await closer).status_code == 200
                assert warmup.public_snapshot() == "pending"
                assert manager.permits_pcm_batch(session)
                assert (await client.post(f"{path}/pcm", json=pcm)).status_code == 200
                assert decoded == [(session, False)] * 3
                assert gate._acoustic_session == session
            finally:
                release_close.set()
                release_first_warmup.set()
                await asyncio.gather(closer, return_exceptions=True)
                if manager.snapshot().session_id == session:
                    await client.delete(f"{path}/{session}")

    asyncio.run(verify())


def test_guarded_empty_load_permit_is_single_use_and_belongs_to_the_owner_task():
    from aura_core.application.live_voice_warmup import LiveVoiceWarmup

    async def verify():
        attempts = []
        complete = asyncio.Event()

        async def caller(begin_load):
            async def other_task():
                return begin_load()
            attempts.append(await asyncio.create_task(other_task()))
            attempts.append(begin_load())
            attempts.append(begin_load())
            complete.set()

        warmer = LiveVoiceWarmup(guarded_warm=caller)
        warmer.start("confirmed-only")
        await asyncio.wait_for(complete.wait(), 1)
        assert attempts == [False, True, False]

    asyncio.run(verify())
