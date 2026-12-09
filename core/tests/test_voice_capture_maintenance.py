"""Approved local Core → real HTTP/socket protocol, never mic, speaker or model weights."""
from __future__ import annotations

import asyncio
import json
import struct
from base64 import b64encode
from contextlib import AsyncExitStack
from dataclasses import dataclass

import httpx
import pytest
from fastapi import FastAPI, Request
from fastapi.responses import StreamingResponse

from aura_core.application import speech_api
from aura_core.application.api import create_api
from aura_core.application.full_duplex_session import FullDuplexSessionManager
from aura_core.application.live_voice_warmup import LiveVoiceWarmup
from aura_core.config.backend import BackendConfig
from aura_core.config.runtime import RuntimeConfig
from test_live_voice_warmup import _serve


_HEADERS = {"Authorization": "Bearer " + "x" * 48}
_SESSIONS = "/api/speech/sessions"
_STREAM = "/api/assistant/respond/stream"
_MODEL = "validated-tr:local"
_DIGEST = "b" * 64
_WARM_BODY = {"model": _MODEL, "messages": [], "stream": False, "keep_alive": "5m",
              "options": {"num_ctx": 4096}}


class Recognizer:
    async def consume_pcm(self, samples: bytes, *, session_id: str, end: bool) -> dict[str, object]:
        marker, = struct.unpack_from("<f", samples)
        assert session_id == "test-capture"
        if end:
            return {"wake_detected": False, "listening": False, "transcript": "örnek bitiş"}
        return {"wake_detected": marker == .75, "listening": marker == .25}


@dataclass
class FixtureProvider:
    auth: str = _DIGEST
    hold: bool = False

    def __post_init__(self):
        self.catalog_reads = 0
        self.payloads = []
        self.pending_load = asyncio.Event()
        self.pending_closed = asyncio.Event()
        self.app = FastAPI()

        @self.app.get("/api/tags")
        async def list_models(request: Request):
            assert request.headers.get("authorization") is None
            self.catalog_reads += 1
            return {"models": [{"name": _MODEL, "model": _MODEL, "digest": self.auth,
                                "size": 1, "details": {"format": "gguf"}}]}

        @self.app.post("/api/chat")
        async def model_chat(request: Request):
            assert request.headers.get("authorization") is None
            assert request.headers.get("cookie") is None
            payload = await request.json()
            self.payloads.append(payload)
            if payload["messages"] == []:
                assert payload == _WARM_BODY
                if self.hold:
                    self.pending_load.set()
                    while (await request.receive())["type"] != "http.disconnect":
                        pass
                    self.pending_closed.set()
                return {"done": True, "done_reason": "load"}

            assert payload["model"] == _MODEL and payload["think"] is False
            assert payload["messages"][-1] == {"role": "user", "content": "Yeni yerel soru"}
            assert self.pending_closed.is_set(), "foreground must fence the exact empty load socket"
            async def frames():
                yield '{"message":{"content":"Hazırım."},"done":true,"done_reason":"stop"}\n'
            return StreamingResponse(frames(), media_type="application/x-ndjson")


def enable(monkeypatch, *, maintain: bool) -> None:
    monkeypatch.setenv("AURA_LIVE_VOICE_PREWARM", "1")
    monkeypatch.setenv("AURA_LIVE_VOICE_KEEP_WARM", "1" if maintain else "0")
    monkeypatch.setenv("AURA_LIVE_VOICE_LOCAL_MODEL", _MODEL)
    monkeypatch.setenv("AURA_LIVE_VOICE_LOCAL_MODEL_SHA256", _DIGEST)
    monkeypatch.setenv("AURA_CHAT_MEMORY_ENABLED", "0")
    monkeypatch.setattr(speech_api, "_voice_readiness",
        lambda _: {"local_acoustic_conversation_available": True})


async def open_app(stack, provider):
    base = await stack.enter_async_context(_serve(provider.app))
    config = RuntimeConfig(runtime="ollama", model="ignored-general-model")
    app = create_api(config, backend_config=BackendConfig(endpoint=base))
    app.include_router(speech_api.router)
    app.state.speech_session_manager = FullDuplexSessionManager(
        recognizer=Recognizer(), synthesizer=object(), player=object(),
    )
    app.state.http_bearer_token = _HEADERS["Authorization"][7:]
    app.state.http_principal_id = "local_owner"
    ui = await stack.enter_async_context(_serve(app))
    client = await stack.enter_async_context(
        httpx.AsyncClient(base_url=ui, timeout=4, trust_env=False),
    )
    return app, client


def open_body():
    return {"session_id": "test-capture", "confirmed": True, "acoustic_chat": True}


async def pcm(client, marker=0., *, end=False, confirmed=True, sid="test-capture", headers=_HEADERS):
    raw = struct.pack("<f", marker) + bytes(6396)
    return await client.post(_SESSIONS + "/pcm", headers=headers, json={
        "session_id": sid, "confirmed": confirmed, "end": end,
        "pcm_base64": b64encode(raw).decode("ascii"),
    })


async def batch(client, markers, *, end=False, sid="test-capture", headers=_HEADERS):
    frames = [{"pcm_base64": b64encode(struct.pack("<f", value) + bytes(6396)).decode("ascii"),
               "end": end and index == len(markers) - 1} for index, value in enumerate(markers)]
    return await client.post(_SESSIONS + "/pcm-batch", headers=headers,
                             json={"session_id": sid, "confirmed": True, "frames": frames})


async def eventually(predicate):
    async with asyncio.timeout(2):
        while not predicate():
            await asyncio.sleep(.005)


def age(warmer):
    # Use the real HTTP entrypoint but avoid waiting 270 seconds in a
    # regression. Only this fixture changes the internal monotonic deadline.
    scope = warmer.capture_scope()
    assert scope is not None
    scope.earliest = asyncio.get_running_loop().time() - 1


@pytest.mark.parametrize("use_batch", [False, True])
def test_reviewed_model_is_refreshed_only_by_exact_idle_capture_and_yields_to_real_turn(monkeypatch, use_batch):
    enable(monkeypatch, maintain=True)

    async def scenario():
        provider = FixtureProvider()
        async with AsyncExitStack() as stack:
            app, client = await open_app(stack, provider)
            warmer = app.state.live_voice_warmup
            assert (await client.post(_SESSIONS, headers=_HEADERS, json=open_body())).status_code == 200
            assert provider.catalog_reads == 1
            assert not provider.payloads and warmer.capture_scope() is None
            assert (await pcm(client, headers={})).status_code == 401
            assert (await pcm(client, confirmed=False)).status_code == 200
            assert not provider.payloads and warmer.capture_scope() is None
            assert (await pcm(client)).status_code == 200
            await eventually(lambda: warmer.public_snapshot() == "acknowledged")
            original_scope = warmer.capture_scope()
            assert original_scope is not None and provider.payloads == [_WARM_BODY]
            assert provider.catalog_reads == 2

            async def input_packet(marker=0., end=False):
                return await (batch(client, [0., marker], end=end) if use_batch else pcm(client, marker, end=end))

            for _ in range(5):
                assert (await input_packet()).status_code == 200
            assert len(provider.payloads) == 1  # fresh ACK suppresses duplicate work
            age(warmer)
            assert (await pcm(client, sid="alien-session")).status_code == 404
            assert (await input_packet()).status_code == 200
            assert (await input_packet(.25)).status_code == 200  # already addressed
            assert (await input_packet()).status_code == 200
            assert (await input_packet(.75)).status_code == 200  # wake just arrived
            assert (await input_packet()).status_code == 200
            assert (await input_packet(end=True)).status_code == 200  # utterance boundary
            assert len(provider.payloads) == 1
            provider.hold = True
            for _ in range(3):
                assert (await input_packet()).status_code == 200
            await asyncio.wait_for(provider.pending_load.wait(), 2)
            assert provider.payloads == [_WARM_BODY, _WARM_BODY] and provider.catalog_reads == 3
            for _ in range(5):
                assert (await input_packet()).status_code == 200
            assert len(provider.payloads) == 2
            reply = await client.post(_STREAM, headers=_HEADERS,
                                      json={"message": "Yeni yerel soru", "conversation_only": True, "live_voice": True})
            assert reply.status_code == 200
            assert json.loads(reply.text.splitlines()[0]) == {"delta": "Hazırım."}
            assert provider.pending_closed.is_set() and len(provider.payloads) == 3
            assert provider.catalog_reads == 4  # an empty ACK never authorizes inference
            assert warmer.capture_scope() is original_scope
            for _ in range(4):
                assert (await input_packet()).status_code == 200
            assert len(provider.payloads) == 3
            assert (await client.delete(_SESSIONS + "/test-capture", headers=_HEADERS)).status_code == 200
            assert warmer.capture_scope() is None
            assert (await pcm(client)).status_code == 404
            assert len(provider.payloads) == 3

    asyncio.run(scenario())


def test_failed_new_catalog_backs_off_and_a_later_exact_review_can_retry(monkeypatch):
    enable(monkeypatch, maintain=True)

    async def scenario():
        provider = FixtureProvider()
        async with AsyncExitStack() as stack:
            app, client = await open_app(stack, provider)
            warmer = app.state.live_voice_warmup
            assert (await client.post(_SESSIONS, headers=_HEADERS, json=open_body())).status_code == 200
            assert (await pcm(client)).status_code == 200
            await eventually(lambda: warmer.public_snapshot() == "acknowledged")
            provider.auth = "a" * 64
            age(warmer)
            for _ in range(3):
                assert (await batch(client, [0., 0.])).status_code == 200
            await eventually(lambda: warmer.public_snapshot() == "unavailable")
            assert provider.payloads == [_WARM_BODY] and provider.catalog_reads == 3
            scope = warmer.capture_scope()
            assert scope is not None and scope.earliest > asyncio.get_running_loop().time() + 85
            for _ in range(8):
                assert (await pcm(client)).status_code == 200
            assert provider.catalog_reads == 3  # repeated frames never spin catalog checks
            provider.auth = _DIGEST
            age(warmer)
            for _ in range(3):
                assert (await pcm(client)).status_code == 200
            await eventually(lambda: warmer.public_snapshot() == "acknowledged")
            assert provider.payloads == [_WARM_BODY, _WARM_BODY] and provider.catalog_reads == 4

    asyncio.run(scenario())


def test_legacy_prewarm_does_not_gain_maintenance_without_operator_opt_in(monkeypatch):
    enable(monkeypatch, maintain=False)

    async def scenario():
        provider = FixtureProvider()
        async with AsyncExitStack() as stack:
            app, client = await open_app(stack, provider)
            assert (await client.post(_SESSIONS, headers=_HEADERS, json=open_body())).status_code == 200
            assert (await pcm(client)).status_code == 200
            warmer = app.state.live_voice_warmup
            await eventually(lambda: warmer.public_snapshot() == "acknowledged")
            for _ in range(8):
                assert (await pcm(client)).status_code == 200
            assert warmer.capture_scope() is None
            assert provider.payloads == [_WARM_BODY] and provider.catalog_reads == 2

    asyncio.run(scenario())


def test_only_the_same_live_capture_can_update_cooldown_without_exact_identity_reuse():
    async def scenario():
        async def warm():
            raise AssertionError("This identity test must not start a provider")
        warmer = LiveVoiceWarmup(warm=warm, maintain_capture=True)
        warmer.bind_capture("same-id")
        old = warmer.capture_scope()
        warmer.release_capture("same-id")
        warmer.bind_capture("same-id")
        new = warmer.capture_scope()
        assert old is not new and new is not None
        new.earliest = asyncio.get_running_loop().time() - 1
        passed = new.earliest
        warmer.record_foreground_activity(old)
        warmer.release_capture("foreign")
        for _ in range(4):
            warmer.observe_capture("foreign", standby=True, occupied=False)
        assert new.earliest == passed and new.idle_packet_run == 0
        warmer.record_foreground_activity(new)
        assert new.earliest > passed
        warmer.release_capture("same-id")
        assert warmer.capture_scope() is None

    asyncio.run(scenario())


def test_lost_browser_retires_recurring_scope_and_closes_its_pending_socket(monkeypatch):
    enable(monkeypatch, maintain=True)
    monkeypatch.setattr(FullDuplexSessionManager, "_ACOUSTIC_INITIAL_PACKET_SECONDS", 2.0)
    monkeypatch.setattr(FullDuplexSessionManager, "_ACOUSTIC_RENEW_PACKET_SECONDS", .65)

    async def scenario():
        provider = FixtureProvider()
        async with AsyncExitStack() as stack:
            app, client = await open_app(stack, provider)
            warmer = app.state.live_voice_warmup
            manager = app.state.speech_session_manager
            assert (await client.post(_SESSIONS, headers=_HEADERS, json=open_body())).status_code == 200
            assert (await pcm(client)).status_code == 200
            await eventually(lambda: warmer.public_snapshot() == "acknowledged")
            age(warmer)
            provider.hold = True
            for _ in range(3):
                assert (await pcm(client)).status_code == 200
            await asyncio.wait_for(provider.pending_load.wait(), 2)
            abandoned = warmer.capture_scope()
            assert abandoned is not None
            # Deliberately no DELETE. A closed tab cannot pin the local
            # model or keep a retired socket/speech lease alive.
            await eventually(lambda: manager.snapshot().state == "idle")
            await asyncio.wait_for(provider.pending_closed.wait(), 2)
            assert warmer.capture_scope() is None
            assert (await pcm(client)).status_code == 404
            assert provider.payloads == [_WARM_BODY, _WARM_BODY]
            # A newly granted same-ID capture establishes a fresh lifecycle.
            provider.hold = False
            assert (await client.post(_SESSIONS, headers=_HEADERS, json=open_body())).status_code == 200
            assert warmer.capture_scope() is None
            assert (await pcm(client)).status_code == 200
            await eventually(lambda: len(provider.payloads) == 3 and warmer.public_snapshot() == "acknowledged")
            scope = warmer.capture_scope()
            assert scope is not None and scope is not abandoned
            warmer.release_capture("test-capture", expected=abandoned)
            assert warmer.capture_scope() is scope

    asyncio.run(scenario())


@pytest.mark.parametrize("configured", [False, True])
def test_keep_warm_without_the_preparer_never_activates_a_loader(monkeypatch, configured):
    enable(monkeypatch, maintain=True)
    monkeypatch.setenv("AURA_LIVE_VOICE_PREWARM", "0")
    if not configured:
        monkeypatch.delenv("AURA_LIVE_VOICE_LOCAL_MODEL")
        monkeypatch.delenv("AURA_LIVE_VOICE_LOCAL_MODEL_SHA256")
    config = RuntimeConfig(runtime="ollama", model="ignored-general-model")
    api = create_api(config, backend_config=BackendConfig(endpoint="http://127.0.0.1:11434"))
    assert not hasattr(api.state, "live_voice_warmup")


def test_explicit_delete_retires_scope_before_same_id_reopen_even_if_old_http_waiter_is_held(monkeypatch):
    enable(monkeypatch, maintain=True)

    async def scenario():
        provider = FixtureProvider()
        async with AsyncExitStack() as stack:
            app, client = await open_app(stack, provider)
            warmer = app.state.live_voice_warmup
            manager = app.state.speech_session_manager
            assert (await client.post(_SESSIONS, headers=_HEADERS, json=open_body())).status_code == 200
            assert (await pcm(client)).status_code == 200
            await eventually(lambda: warmer.public_snapshot() == "acknowledged")
            original_scope = warmer.capture_scope()
            assert original_scope is not None
            original_cleanup = manager._finish_owned_acoustic_cleanup
            core_idle = asyncio.Event()
            allow_old_http_to_finish = asyncio.Event()

            async def delay_old_waiter(cleanup):
                await original_cleanup(cleanup)
                core_idle.set()
                await allow_old_http_to_finish.wait()

            monkeypatch.setattr(manager, "_finish_owned_acoustic_cleanup", delay_old_waiter)
            old_response = asyncio.create_task(client.delete(_SESSIONS + "/test-capture", headers=_HEADERS))
            try:
                await asyncio.wait_for(core_idle.wait(), 2)
                assert not old_response.done()
                assert manager.snapshot().state == "idle"
                assert warmer.capture_scope() is None
                assert (await client.post(_SESSIONS, headers=_HEADERS, json=open_body())).status_code == 200
                assert (await pcm(client)).status_code == 200
                await eventually(lambda: len(provider.payloads) == 2 and warmer.public_snapshot() == "acknowledged")
                replacement = warmer.capture_scope()
                assert replacement is not None and replacement is not original_scope
                allow_old_http_to_finish.set()
                assert (await old_response).status_code == 200
                assert warmer.capture_scope() is replacement
                age(warmer)
                for _ in range(3):
                    assert (await pcm(client)).status_code == 200
                await eventually(lambda: len(provider.payloads) == 3 and warmer.public_snapshot() == "acknowledged")
                assert warmer.capture_scope() is replacement
                assert provider.payloads == [_WARM_BODY] * 3 and provider.catalog_reads == 5
            finally:
                allow_old_http_to_finish.set()
                await asyncio.gather(old_response, return_exceptions=True)

    asyncio.run(scenario())
