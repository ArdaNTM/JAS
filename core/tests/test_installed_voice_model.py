"""Use real local TCP for the reviewed-model catalog, the Core route, and the warm request."""
from __future__ import annotations

import asyncio
from contextlib import AsyncExitStack
import json

import httpx
import pytest
from fastapi import FastAPI, Request
from fastapi.responses import Response, StreamingResponse

from aura_core.application import speech_api
from aura_core.application.api import create_api
from aura_core.application.full_duplex_session import FullDuplexSessionManager
from aura_core.application.installed_voice_model import InstalledVoiceModel
from aura_core.config.backend import BackendConfig
from aura_core.config.runtime import RuntimeConfig
from test_live_voice_warmup import _serve, confirmed_quiet_packet, QuietSyntheticRecognizer

_ALTERNATE = "deneme-turkce:0.6b"
_DEFAULT = "varsayilan-yazili:latest"
_DIGEST = "ef" * 32
_KEYS = ("AURA_LIVE_VOICE_LOCAL_MODEL", "AURA_LIVE_VOICE_LOCAL_MODEL_SHA256")
_HEADER = {"Authorization": "Bearer " + "t" * 40}
_SESSIONS = "/api/speech/sessions"
_STREAM = "/api/assistant/respond/stream"
_CHAT = "Gizli yerel deneme metni"


def model_row(**changed):
    return {"name": _ALTERNATE, "model": _ALTERNATE, "size": 62_000, "digest": _DIGEST,
            "details": {"format": "gguf"}, **changed}


def configured(endpoint):
    return InstalledVoiceModel.from_environment(dict(zip(_KEYS, (_ALTERNATE, _DIGEST))), endpoint)


@pytest.mark.parametrize("endpoint", ["https://127.0.0.1:42", "http://example.invalid:42",
    "http://x@127.0.0.1:42", "http://127.0.0.1:42/path", None])
def test_model_requires_exact_local_stock_endpoint(endpoint):
    assert not configured(endpoint).configured


@pytest.mark.parametrize("name,sha", [
    ("deneme-turkce", _DIGEST), ("deneme:cloud", _DIGEST), ("deneme:cloud-8b", _DIGEST),
    ("registry.example/deneme:0.6b", _DIGEST), ("local:latest\n", _DIGEST),
    ("türkçe:latest", _DIGEST), ("deneme:latest", "a" * 63),
    ("deneme:latest", "u" * 64), ("deneme:latest", None), (None, _DIGEST),
])
def test_invalid_explicit_model_selection_stays_invalid(name, sha):
    assert InstalledVoiceModel.from_environment({}, "http://localhost:42") is None
    explicit = {key: value for key, value in zip(_KEYS, (name, sha)) if value is not None}
    result = InstalledVoiceModel.from_environment(explicit, "http://localhost:42")
    assert result is not None and not result.configured and result.model is None


@pytest.mark.parametrize("catalog", [
    {},
    {"models": []},
    {"models": [model_row(digest="aa"*32)]},
    {"models": [model_row(model="diger:latest")]},
    {"models": [model_row(name="baska:latest")]},
    {"models": [model_row(), model_row()]},
    {"models": [model_row(remote_model="ollama/model")]},
    {"models": [model_row(remote_host="https://invalid.example")]},
    {"models": [model_row(remote_host=None)]},
    {"models": [model_row(details={"format": ""})]},
    {"models": [model_row(size=True)]},
    {"models": [model_row()] + [{}] * 256},
])
def test_catalog_never_accepts_an_alias_remote_duplicate_or_wrong_artifact(catalog):
    model = configured("http://localhost:42")
    assert model.base == "http://127.0.0.1:42"
    assert model._matches({"models": [model_row(digest="sha256:" + _DIGEST)]})
    assert not model._matches(catalog)


class LocalStockProtocol:
    def __init__(self):
        self.api = FastAPI()
        self.api.get("/api/tags")(self.catalog)
        self.api.post("/api/chat")(self.chat)
        self.api.get("/unexpected")(self.redirect_destination)
        self.rows = [model_row()]
        self.force_response = None
        self.hit = []
        self.prewarmed = asyncio.Event()
        self.allocations = []
        self.connections = []
        self.slow_check = False
        self.reply_reached = asyncio.Event()
        self.finish_reply = None
        self.held_closed = asyncio.Event()

    async def catalog(self, request: Request):
        assert request.headers.get("authorization") is None
        assert request.headers.get("cookie") is None
        self.connections.append(("catalog", request.client.port))
        self.hit.append(("catalog",))
        if self.slow_check:
            await asyncio.sleep(.8)
        return self.force_response or Response(
            json.dumps({"models": self.rows}), media_type="application/json",
            headers={"Set-Cookie": "provider=must-not-be-sent-back; Path=/"},
        )

    async def redirect_destination(self):
        self.hit.append(("redirect-target",))
        return {"models": [model_row()]}

    async def chat(self, request: Request):
        assert request.headers.get("authorization") is None
        assert request.headers.get("cookie") is None
        self.connections.append(("chat", request.client.port))
        payload = await request.json()
        self.hit.append(("chat", payload["model"], payload["messages"], payload.get("think")))
        self.allocations.append((payload.get("options", {}).get("num_ctx"), payload.get("keep_alive")))

        if not payload["messages"]:
            self.prewarmed.set()
            return {"done": True, "done_reason": "load"}

        hold = self.finish_reply

        async def chunks():
            try:
                yield b'{"message":{"content":"Hazirim."}}\n'
                self.reply_reached.set()
                if hold is not None:
                    await hold.wait()
                yield b'{"done":true}\n'
            finally:
                if hold is not None:
                    self.held_closed.set()

        return StreamingResponse(chunks(), media_type="application/x-ndjson")


async def core_client(stack, service, *, transport=None):
    provider = await stack.enter_async_context(_serve(service.api))
    app = create_api(RuntimeConfig(runtime="ollama", model=_DEFAULT),
                     backend_config=BackendConfig(endpoint=provider), transport=transport)
    app.state.http_bearer_token = _HEADER["Authorization"].split()[-1]
    app.state.http_principal_id = "local_owner"
    app.state.speech_session_manager = FullDuplexSessionManager(
        recognizer=QuietSyntheticRecognizer(), synthesizer=object(), player=object(),
    )
    app.include_router(speech_api.router)
    endpoint = await stack.enter_async_context(_serve(app))
    return await stack.enter_async_context(httpx.AsyncClient(
        base_url=endpoint, headers=_HEADER, trust_env=False, timeout=3,
    ))


async def request_turn(client, **flags):
    response = await client.post(_STREAM, json={"message": _CHAT, "conversation_only": True, **flags})
    assert response.status_code == 200
    return [json.loads(row) for row in response.text.splitlines()]


def env_profile(monkeypatch, *, warm=False):
    monkeypatch.setenv(_KEYS[0], _ALTERNATE)
    monkeypatch.setenv(_KEYS[1], _DIGEST)
    monkeypatch.setenv("AURA_LIVE_VOICE_PREWARM", "1" if warm else "0")
    monkeypatch.setenv("AURA_OLLAMA_FAST_RESPONSE", "0")
    monkeypatch.setenv("AURA_CHAT_MEMORY_ENABLED", "0")
    monkeypatch.setattr(speech_api, "_voice_readiness", lambda _: {"local_acoustic_conversation_available": True})


def test_verified_voice_uses_a_dedicated_model_and_never_switches_a_written_turn(monkeypatch):
    env_profile(monkeypatch, warm=True)

    async def scenario():
        service = LocalStockProtocol()
        async with AsyncExitStack() as stack:
            client = await core_client(stack, service)
            diagnostics = await client.get("/api/speech/live-diagnostics")
            assert diagnostics.status_code == 200 and service.hit == []
            assert diagnostics.json()["local_model_profile"] == "verify_each_turn"
            assert _ALTERNATE not in diagnostics.text and _DIGEST not in diagnostics.text
            selection = {"session_id": "owner-acoustic", "acoustic_chat": True}
            assert (await client.post(_SESSIONS, json=selection)).status_code == 409
            assert not service.hit
            created = await client.post(_SESSIONS, json={**selection, "confirmed": True})
            assert created.status_code == 200
            assert created.json() == {"session_id": "owner-acoustic", "state": "listening",
                                      "acoustic_chat": True, "acoustic_start_ready": 1, "pcm_batch_max": 3}
            assert _ALTERNATE not in created.text and _DIGEST not in created.text
            assert service.hit == [("catalog",)]
            assert (await confirmed_quiet_packet(client, "owner-acoustic")).status_code == 200
            await asyncio.wait_for(service.prewarmed.wait(), 1)
            assert service.hit == [("catalog",), ("catalog",), ("chat", _ALTERNATE, [], None)]
            assert service.connections[0][1] != service.connections[1][1] == service.connections[2][1]
            assert (await request_turn(client, live_voice=True))[-1]["model"] == _ALTERNATE
            assert service.hit[-2] == ("catalog",)
            assert service.hit[-1][1] == _ALTERNATE
            assert service.hit[-1][2][-1] == {"role": "user", "content": _CHAT}
            assert service.hit[-1][3] is False
            assert service.connections[-2][0] == "catalog"
            assert service.connections[-1][0] == "chat"
            assert service.connections[-2][1] == service.connections[-1][1]
            assert service.allocations == [(4096, "5m"), (4096, "5m")]

            # Never reuse a previous manifest result after the local model tag changes.
            service.rows[0] = model_row(digest="aa"*32)
            assert await request_turn(client, live_voice=True) == [{"error": "live_voice_model_unverified"}]
            assert service.hit[-1] == ("catalog",)
            assert (await request_turn(client))[-1]["model"] == _DEFAULT
            assert service.hit[-1][1] == _DEFAULT and service.hit[-1][3] is None
            assert service.allocations[-1] == (None, None)
            diag = (await client.get("/api/speech/live-diagnostics")).json()["turns"]
            assert diag["outcomes"]["model_unverified"] == 1
            assert diag["provider_to_visible_text"]["samples"] == 1
            checks = diag["model_catalog_check"]
            assert checks["accepted"]["samples"] == checks["refused"]["samples"] == 1
            assert all(0 <= bucket["median_ms"] <= 550 for bucket in checks.values())
            assert not any(private in json.dumps(diag) for private in (_ALTERNATE, _DIGEST, _CHAT))
            assert (await client.delete(f"{_SESSIONS}/owner-acoustic")).status_code == 200

    asyncio.run(scenario())


@pytest.mark.parametrize("fault", ["redirect", "gzip", "large", "duplicate_fields", "slow", "missing", "remote"])
def test_failed_catalog_cannot_start_microphone_prewarm_or_call_any_chat_model(monkeypatch, fault):
    env_profile(monkeypatch, warm=True)

    async def scenario():
        service = LocalStockProtocol()
        if fault == "redirect":
            service.force_response = Response(status_code=307, headers={"Location": "/unexpected"})
        elif fault == "gzip":
            service.force_response = Response(b"compressed", headers={"Content-Encoding": "gzip"})
        elif fault == "large":
            service.force_response = Response(b"A" * (256*1024+1))
        elif fault == "duplicate_fields":
            service.force_response = Response('{"models": [], "models": [' + json.dumps(model_row()) + ']}')
        elif fault == "slow":
            service.slow_check = True
        elif fault == "missing":
            service.rows = []
        elif fault == "remote":
            service.rows = [model_row(remote_host="https://invalid.example")]

        async with AsyncExitStack() as stack:
            client = await core_client(stack, service)
            session = {"session_id": "explicit-user", "confirmed": True, "acoustic_chat": True}
            result = await client.post(_SESSIONS, json=session)
            assert result.status_code == 409
            assert result.json()["detail"]["code"] == "live_voice_model_unverified"
            assert "acoustic_start_ready" not in result.json()
            assert _ALTERNATE not in result.text and _DIGEST not in result.text
            assert "mikrofon açılmadı" in result.json()["detail"]["message"]
            assert await request_turn(client, live_voice=True) == [{"error": "live_voice_model_unverified"}]
            assert service.hit == [("catalog",), ("catalog",)]
            assert not service.prewarmed.is_set() and not service.allocations

    asyncio.run(scenario())


def test_unpaired_env_or_injected_transport_cannot_fall_back_to_default(monkeypatch):
    class Injected:
        def post_stream_json(self, *_args, **_kwargs):
            raise AssertionError("Unverified alternate profile must not call injected inference")

    async def scenario():
        service = LocalStockProtocol()
        for broken_pair, injected in ((True, False), (False, True)):
            env_profile(monkeypatch)
            if broken_pair:
                monkeypatch.delenv(_KEYS[1])
            async with AsyncExitStack() as stack:
                client = await core_client(stack, service, transport=Injected() if injected else None)
                assert await request_turn(client, live_voice=True) == [{"error": "live_voice_model_unverified"}]
                assert not service.hit

    asyncio.run(scenario())


def test_waiting_turn_checks_the_catalog_after_its_own_admission_not_before(monkeypatch):
    env_profile(monkeypatch)

    async def scenario():
        service = LocalStockProtocol()
        release = service.finish_reply = asyncio.Event()
        async with AsyncExitStack() as stack:
            client = await core_client(stack, service)
            active = queued = None
            try:
                active = asyncio.create_task(request_turn(client, live_voice=True))
                await asyncio.wait_for(service.reply_reached.wait(), 1)
                queued = asyncio.create_task(request_turn(client, live_voice=True))
                async with asyncio.timeout(.7):
                    while True:
                        observed = (await client.get("/api/speech/live-diagnostics")).json()["turns"]
                        if observed["waiting"]:
                            break
                        await asyncio.sleep(.005)
                # A queued utterance cannot pre-validate the soon-to-be old
                # model or force a separate provider call while another turn runs.
                assert [hit[0] for hit in service.hit] == ["catalog", "chat"]
                service.rows = [model_row(remote_model="old-tag-is-now-remote")]
                release.set()
                assert (await active)[-1]["model"] == _ALTERNATE
                assert await queued == [{"error": "live_voice_model_unverified"}]
                assert [hit[0] for hit in service.hit] == ["catalog", "chat", "catalog"]

                # Restoring the same approved manifest permits a fresh turn
                # without changing UI history or the written model.
                service.rows = [model_row()]
                assert (await request_turn(client, live_voice=True))[-1]["model"] == _ALTERNATE
                assert [hit[0] for hit in service.hit] == ["catalog", "chat", "catalog", "catalog", "chat"]
            finally:
                release.set()
                await asyncio.gather(*(task for task in (active, queued) if task is not None),
                                     return_exceptions=True)

    asyncio.run(scenario())


def test_closed_catalog_connection_does_not_repeat_verification_or_generation(monkeypatch):
    env_profile(monkeypatch)

    async def scenario():
        service = LocalStockProtocol()
        service.force_response = Response(
            json.dumps({"models": service.rows}), media_type="application/json",
            headers={"Connection": "close", "Set-Cookie": "rehearsal=unused; Path=/"},
        )
        async with AsyncExitStack() as stack:
            client = await core_client(stack, service)
            for _ in range(2):
                result = await request_turn(client, live_voice=True)
                assert [item.get("delta") for item in result[:-1]] == ["Hazirim."]
                assert result[-1]["model"] == _ALTERNATE
                # Server-directed keep-alive refusal opens another socket, but
                # the body is not sent twice and authorization is still read.
                (_, catalog_port), (_, generate_port) = service.connections[-2:]
                assert catalog_port != generate_port
            assert [name for name, *_ in service.hit] == ["catalog", "chat", "catalog", "chat"]
            measured = (await client.get("/api/speech/live-diagnostics")).json()["turns"]
            assert measured["model_catalog_check"]["accepted"]["samples"] == 2

    asyncio.run(scenario())


def test_client_disconnect_retires_held_reviewed_stream_before_next_turn(monkeypatch):
    env_profile(monkeypatch)

    async def scenario():
        service = LocalStockProtocol()
        service.finish_reply = asyncio.Event()
        async with AsyncExitStack() as stack:
            client = await core_client(stack, service)
            async with client.stream("POST", _STREAM, json={
                "message": _CHAT, "conversation_only": True, "live_voice": True,
            }) as stream:
                assert stream.status_code == 200
                line = await anext(stream.aiter_lines())
                assert json.loads(line) == {"delta": "Hazirim."}
                assert service.connections[-1][1] == service.connections[-2][1]
                retired_port = service.connections[-1][1]
            # The first fake daemon response will never voluntarily finish.
            # Only the replacement client's different request may finish.
            service.finish_reply = None
            result = await request_turn(client, live_voice=True)
            await asyncio.wait_for(service.held_closed.wait(), .7)
            assert result[-1]["model"] == _ALTERNATE
            assert service.connections[-1][1] == service.connections[-2][1] != retired_port
            assert [name for name, *_ in service.hit] == ["catalog", "chat", "catalog", "chat"]

    asyncio.run(scenario())


@pytest.mark.parametrize("completion", ["warm_retires", "retirement_window_elapsed", "admission_timeout"])
def test_contended_voice_admission_can_queue_while_old_warm_socket_retires(monkeypatch, completion):
    from aura_core.application.assistant_stream_capacity import AssistantStreamCapacity
    from aura_core.application.live_voice_turn import LiveVoiceLimits, LiveVoiceTurnGovernor
    from aura_core.application.live_voice_warmup import LiveVoiceWarmup

    env_profile(monkeypatch)
    requested = asyncio.Event()
    entered = asyncio.Event()

    class ObservedCapacity(AssistantStreamCapacity):
        async def acquire(self, *, voice):
            if voice:
                requested.set()
            permit = await super().acquire(voice=voice)
            if voice:
                entered.set()
            return permit

    async def scenario():
        service = LocalStockProtocol()
        warm_active = asyncio.Event()
        warm_cancelled = asyncio.Event()
        release_warm = asyncio.Event()
        repeated_cancel = asyncio.Event()
        warmed_task = None

        async def hold_warm_retirement():
            nonlocal warmed_task
            warmed_task = asyncio.current_task()
            warm_active.set()
            try:
                await asyncio.Future()
            finally:
                warm_cancelled.set()
                try:
                    await release_warm.wait()
                except asyncio.CancelledError:
                    repeated_cancel.set()
                    raise

        async with AsyncExitStack() as stack:
            provider = await stack.enter_async_context(_serve(service.api))
            app = create_api(RuntimeConfig(runtime="ollama", model=_DEFAULT),
                             backend_config=BackendConfig(endpoint=provider))
            app.state.http_bearer_token = _HEADER["Authorization"].split()[-1]
            app.state.http_principal_id = "local_owner"
            app.state.assistant_stream_gate = capacity = ObservedCapacity()
            app.state.live_voice_warmup = warmer = LiveVoiceWarmup(hold_warm_retirement)
            if completion == "admission_timeout":
                app.state.live_voice_turns = LiveVoiceTurnGovernor(LiveVoiceLimits(admission_seconds=.2))
            # Exercise the actual two-slot queue regardless of traffic timing.
            first = await capacity.acquire(voice=False)
            second = await capacity.acquire(voice=False)
            endpoint = await stack.enter_async_context(_serve(app))
            async with httpx.AsyncClient(base_url=endpoint, headers=_HEADER, trust_env=False, timeout=3) as client:
                warmer.start("verified-acoustic")
                await asyncio.wait_for(warm_active.wait(), 1)
                response = asyncio.create_task(request_turn(client, live_voice=True))
                try:
                    await asyncio.wait_for(warm_cancelled.wait(), 1)
                    # Enqueueing reaches the held gate before the cancelled
                    # warm task can resume, independent of clock speed.
                    assert requested.is_set()
                    assert not entered.is_set() and service.hit == []
                    assert warmed_task in warmer._retiring
                    if completion == "admission_timeout":
                        assert await response == [{"error": "live_voice_busy"}]
                        assert not entered.is_set() and service.hit == []
                        assert warmed_task in warmer._retiring and not repeated_cancel.is_set()
                        second.release()
                        next_response = asyncio.create_task(request_turn(client, live_voice=True))
                        await asyncio.wait_for(entered.wait(), 1)
                        assert service.hit == [] and not next_response.done()
                        release_warm.set()
                        verified = await next_response
                    else:
                        second.release()
                        await asyncio.wait_for(entered.wait(), 1)
                        assert service.hit == [] and not response.done()
                        if completion == "warm_retires":
                            release_warm.set()
                        verified = await response
                    assert not repeated_cancel.is_set()
                    if completion == "retirement_window_elapsed":
                        assert warmed_task in warmer._retiring and not warmed_task.done()
                    release_warm.set()
                    async with asyncio.timeout(1):
                        while warmed_task in warmer._retiring:
                            await asyncio.sleep(.005)
                    assert warmed_task.cancelled()
                    assert verified[0]["delta"] == "Hazirim."
                    assert verified[-1]["model"] == _ALTERNATE
                    assert service.hit[0] == ("catalog",)
                    assert service.hit[1][1] == _ALTERNATE
                    assert len(service.hit) == 2
                    assert service.connections[0][1] == service.connections[1][1]
                finally:
                    first.release()
                    second.release()
                    release_warm.set()
                    await asyncio.gather(response, return_exceptions=True)

    asyncio.run(scenario())


@pytest.mark.parametrize("phase", ["preflight", "preflight_drift", "load_post"])
def test_only_entered_empty_warm_post_holds_the_fresh_voice_turn(monkeypatch, phase):
    from aura_core.application import api, installed_voice_model
    from aura_core.application.live_voice_warmup import LiveVoiceWarmup

    env_profile(monkeypatch, warm=True)
    # Keep the deliberately held fixture distinct from ordinary short local
    # deadlines; test exact ordering and capacity, not a latency number.
    monkeypatch.setattr(installed_voice_model, "_CHECK_SECONDS", 2)
    monkeypatch.setattr(LiveVoiceWarmup, "_RETIREMENT_SECONDS", 1.5)

    async def scenario():
        held_get = asyncio.Event()
        release_get = asyncio.Event()
        late_get_reached = asyncio.Event()
        preempted_get = asyncio.Event()
        close_entered = asyncio.Event()
        close_release = asyncio.Event()
        close_done = asyncio.Event()
        post_cancelled = asyncio.Event()
        checks = 0
        read_only_phase = phase != "load_post"

        class HeldStockProtocol(LocalStockProtocol):
            async def catalog(self, request: Request):
                nonlocal checks
                checks += 1
                ordinal = checks
                if read_only_phase and ordinal == 2:
                    held_get.set()
                    await release_get.wait()
                prior = await super().catalog(request)
                if phase == "preflight_drift" and ordinal == 3:
                    return Response(json.dumps({"models": [model_row(digest="aa"*32)]}),
                                    media_type="application/json")
                return prior

            async def chat(self, request: Request):
                response = await super().chat(request)
                if phase == "load_post" and not (await request.json())["messages"]:
                    while (await request.receive())["type"] != "http.disconnect":
                        pass
                    post_cancelled.set()
                return response

        first = True
        real_client = api.reviewed_voice_http_client

        def observe_warm_client():
            nonlocal first
            client = real_client()
            if not first:
                return client
            first = False
            send, close = client.send, client.aclose

            async def held_send(request, **kwargs):
                if not read_only_phase or request.url.path != "/api/tags":
                    return await send(request, **kwargs)
                # The actual numeric-loopback GET was accepted. Deliberately
                # let its legitimate result arrive after cancellation, to
                # prove stale completion cannot ever dispatch an empty POST.
                actual = asyncio.create_task(send(request, **kwargs))
                try:
                    return await asyncio.shield(actual)
                except asyncio.CancelledError:
                    preempted_get.set()
                    response = await actual
                    late_get_reached.set()
                    return response

            async def held_close():
                close_entered.set()
                try:
                    await close_release.wait()
                finally:
                    await close()
                    close_done.set()

            client.send = held_send
            client.aclose = held_close
            return client

        monkeypatch.setattr(api, "reviewed_voice_http_client", observe_warm_client)
        service = HeldStockProtocol()
        async with AsyncExitStack() as stack:
            client = await core_client(stack, service)
            created = await client.post(_SESSIONS, json={
                "session_id": "explicit-acoustic", "acoustic_chat": True, "confirmed": True,
            })
            assert created.status_code == 200 and created.json()["acoustic_start_ready"] == 1
            assert (await confirmed_quiet_packet(client, "explicit-acoustic")).status_code == 200
            reply = None
            try:
                if read_only_phase:
                    await asyncio.wait_for(held_get.wait(), 1)
                    assert not service.prewarmed.is_set()
                    reply = asyncio.create_task(request_turn(client, live_voice=True))
                    await asyncio.wait_for(preempted_get.wait(), 1)
                    actual = await asyncio.wait_for(asyncio.shield(reply), 1.35)
                    if phase == "preflight_drift":
                        assert actual == [{"error": "live_voice_model_unverified"}]
                    else:
                        assert actual[0] == {"delta": "Hazirim."}
                    assert not release_get.is_set() and not late_get_reached.is_set()
                    assert not service.prewarmed.is_set()
                    release_get.set()
                    await asyncio.wait_for(late_get_reached.wait(), 1)
                else:
                    await asyncio.wait_for(service.prewarmed.wait(), 1)
                    reply = asyncio.create_task(request_turn(client, live_voice=True))
                    await asyncio.wait_for(post_cancelled.wait(), 1)
                await asyncio.wait_for(close_entered.wait(), 1)
                if read_only_phase:
                    assert not service.prewarmed.is_set()
                    if phase == "preflight_drift":
                        assert service.hit == [("catalog",)] * 3 and not service.reply_reached.is_set()
                    else:
                        assert [item[0] for item in service.hit] == ["catalog", "catalog", "chat", "catalog"]
                        assert service.hit[2][1] == _ALTERNATE
                        assert service.hit[2][2][-1] == {"role": "user", "content": _CHAT}
                    assert reply.done()
                else:
                    assert checks == 2 and not service.reply_reached.is_set() and not reply.done()
                close_release.set()
                await asyncio.wait_for(close_done.wait(), 1)
                if phase != "preflight_drift":
                    assert (await reply)[-1]["model"] == _ALTERNATE
                assert checks == 3
                chats = [item for item in service.hit if item[0] == "chat"]
                assert sum(item[2] == [] for item in chats) == int(phase == "load_post")
                assert sum(item[2] != [] for item in chats) == int(phase != "preflight_drift")
            finally:
                release_get.set()
                close_release.set()
                if reply is not None:
                    await asyncio.gather(reply, return_exceptions=True)

    asyncio.run(scenario())
