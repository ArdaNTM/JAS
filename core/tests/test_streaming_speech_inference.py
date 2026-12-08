"""Streaming Ollama token safety and Turkish TTS normalization regressions."""
from __future__ import annotations

import asyncio
import importlib.util
import io
import json
import sys
from pathlib import Path
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from aura_core.application.api import create_api
from aura_core.config.backend import BackendConfig
from aura_core.config.runtime import RuntimeConfig
from aura_core.contracts.messages import InferenceRequest
from aura_core.runtime.adapter import AdapterBackend
from aura_core.runtime.transport import HttpJsonTransport


def speech_cleaner():
    from aura_core.tts.text import clean_for_speech
    return clean_for_speech

def test_speech_cleaner_strips_markdown_links_and_urls_without_losing_turkish():
    clean = speech_cleaner()
    sample = (
        "# **Kaynaklar**\n"
        "1. **Birinci gelişme:** Türkçe *özet*. [Kaynak](https://example.org/doc)\n"
        "2. İkinci gelişme: www.example.com\n"
        "```python\nprint('not spoken')\n```\n"
        "3. **Üçüncü gelişme:** Tamamlandı. [1]"
    )
    result = clean(sample)
    assert "yıldız" not in result.lower()
    assert "Birinci gelişme" in result
    assert "İkinci gelişme" in result
    assert "Üçüncü gelişme" in result
    assert "**" not in result and "https:" not in result
    assert "print" not in result


def test_transport_parses_genuine_ollama_ndjson_without_aggregating():
    class DummyResponse:
        def raise_for_status(self):
            pass
        def iter_lines(self):
            yield json.dumps({"message": {"content": "Merhaba "}, "done": False})
            yield json.dumps({"message": {"content": "AURA"}, "done": False})
            yield json.dumps({"done": True, "done_reason": "stop"})
        def __enter__(self):
            return self
        def __exit__(self, *args):
            pass
    class DummyClient:
        def __init__(self, **kwargs):
            pass
        def __enter__(self):
            return self
        def __exit__(self, *args):
            pass
        def stream(self, method, endpoint, json):
            assert method == "POST"
            assert json["stream"] is True
            return DummyResponse()
    with patch("aura_core.runtime.transport.httpx.Client", DummyClient):
        events = list(HttpJsonTransport().post_stream_json(
            "http://127.0.0.1:11434/api/chat", {"stream": True}, 30
        ))
    assert len(events) == 3
    assert events[-1]["done"] is True


def test_runtime_stream_keeps_chunks_separate_and_no_thoughts(monkeypatch):
    monkeypatch.setenv("AURA_OLLAMA_FAST_RESPONSE", "1")
    class Transport:
        def post_stream_json(self, endpoint, payload, timeout):
            assert payload["stream"] is True
            assert payload["think"] is False
            yield {"message": {"content": "Birinci. ", "thinking": "private"}, "done": False}
            yield {"message": {"content": "İkinci. Üçüncü."}, "done": False}
            yield {"done": True, "done_reason": "stop"}
    backend = AdapterBackend(BackendConfig(), Transport())
    events = list(backend.infer_stream(InferenceRequest(
        model="qwen3:latest", messages=[{"role": "user", "content": "Üç gelişme"}]
    )))
    assert [e["delta"] for e in events if "delta" in e] == [
        "Birinci. ", "İkinci. Üçüncü.",
    ]
    assert events[-1] == {"done": True, "finish_reason": "stop"}
    assert all("thinking" not in event for event in events)


def test_stream_endpoint_requires_auth_and_delivers_all_three_events():
    class Transport:
        def post_json(self, *args, **kwargs):
            return {"message": {"content": "fallback"}, "done": True}
        def get_json(self, *args, **kwargs):
            return {"models": []}
        def post_stream_json(self, endpoint, payload, timeout):
            yield {"message": {"content": "Birinci. "}, "done": False}
            yield {"message": {"content": "İkinci. "}, "done": False}
            yield {"message": {"content": "Üçüncü."}, "done": False}
            yield {"done": True, "done_reason": "stop"}
    app = create_api(
        RuntimeConfig(runtime="ollama", model="test", max_tokens=None),
        backend_config=BackendConfig(endpoint="http://127.0.0.1:11434"),
        transport=Transport(),
    )
    app.state.http_bearer_token = "t" * 40
    app.state.http_principal_id = "local_owner"
    unauthorized = TestClient(app).post(
        "/api/assistant/respond/stream", json={"message": "Üç gelişmeyi anlat"}
    )
    assert unauthorized.status_code == 401
    response = TestClient(app).post(
        "/api/assistant/respond/stream",
        json={"message": "Üç gelişmeyi anlat"},
        headers={"Authorization": "Bearer " + "t" * 40},
    )
    assert response.status_code == 200, response.text
    chunks = [json.loads(line) for line in response.text.splitlines()]
    assert "".join(c["delta"] for c in chunks if "delta" in c) == "Birinci. İkinci. Üçüncü."
    assert chunks[-1]["done"] is True


def test_ollama_model_normalization_accepts_provider_prefix_and_preserves_tags():
    from aura_core.runtime.adapter import normalize_ollama_model
    assert normalize_ollama_model("ollama/qwen3") == "qwen3:latest"
    assert normalize_ollama_model("qwen3") == "qwen3:latest"
    assert normalize_ollama_model("qwen2.5:7b-instruct") == "qwen2.5:7b-instruct"


def test_stream_ignores_thinking_only_chunks_without_dropping_content():
    class Transport:
        def post_stream_json(self, endpoint, payload, timeout):
            assert payload["model"] == "qwen3:latest"
            yield {"message": {"thinking": "private"}, "done": False}
            yield {"message": {"content": "Merhaba"}, "done": False}
            yield {"done": True, "done_reason": "stop"}

    backend = AdapterBackend(BackendConfig(), Transport())
    result = list(backend.infer_stream(InferenceRequest(
        model="ollama/qwen3", messages=[{"role": "user", "content": "Merhaba"}],
    )))
    assert result == [{"delta": "Merhaba"}, {"done": True, "finish_reason": "stop"}]


def test_missing_ollama_model_error_is_classified_without_exposing_backend_body():
    from aura_core.runtime.errors import BackendUnavailableError
    import pytest

    def handle(request):
        return httpx.Response(404, json={"error": "secret file path"})

    transport = httpx.MockTransport(handle)
    with patch("aura_core.runtime.transport.httpx.Client",
               return_value=httpx.Client(transport=transport)):
        with pytest.raises(BackendUnavailableError, match="Ollama model"):
            list(HttpJsonTransport().post_stream_json(
                "http://127.0.0.1:11434/api/chat", {"stream": True}, 30
            ))


def test_conversation_only_routes_exact_evolution_phrase_to_local_ollama(monkeypatch):
    class Transport:
        def post_stream_json(self, endpoint, payload, timeout):
            assert endpoint == "http://127.0.0.1:11434/api/chat"
            assert "conversation only" in payload["messages"][0]["content"]
            assert "never include me" not in str(payload)
            assert payload["messages"][-2]["content"] == "Önceki konu"
            yield {"message": {"content": "Bunu sohbetten çalıştıramam."}, "done": False}
            yield {"done": True, "done_reason": "stop"}

    class Controller:
        def start(self):
            raise AssertionError("Chat attempted to start evolution")

    monkeypatch.setenv("AURA_CHAT_MEMORY_ENABLED", "1")
    app = create_api(RuntimeConfig(runtime="ollama", model="test"),
                     backend_config=BackendConfig(endpoint="http://localhost:11434"), transport=Transport())
    app.state.http_bearer_token = "t" * 40
    app.state.http_principal_id = "local_owner"
    app.state.continuous_evolution = Controller()
    response = TestClient(app).post("/api/assistant/respond/stream", json={
        "message": "Kendini geliştir", "history": [{"role": "user", "content": "Önceki konu"}],
        "research_output": "never include me", "conversation_only": True,
    }, headers={"Authorization": "Bearer " + "t" * 40})
    assert response.status_code == 200 and "Bunu sohbetten çalıştıramam." in response.text
    assert '"done": true' in response.text


def test_conversation_only_rejects_nonlocal_backend_and_cloud_tag():
    headers = {"Authorization": "Bearer " + "t" * 40}
    for model, endpoint in [("test", "https://example.invalid"), ("qwen3:cloud", "http://127.0.0.1:11434")]:
        app = create_api(RuntimeConfig(runtime="ollama", model=model), backend_config=BackendConfig(endpoint=endpoint))
        app.state.http_bearer_token = "t" * 40
        app.state.http_principal_id = "local_owner"
        response = TestClient(app).post("/api/assistant/respond/stream", json={
            "message": "Merhaba", "conversation_only": True,
        }, headers=headers)
        assert response.status_code == 503


def test_continuous_chat_readiness_is_local_and_exclusive_of_sherpa():
    from aura_core.application.speech_api import router

    class Manager:
        def latency_snapshot(self):
            return {}

    class Sherpa:
        def health(self):
            return {"enabled": True, "available": True, "reason": "ready"}

    app = create_api(RuntimeConfig(runtime="ollama", model="test"),
                     backend_config=BackendConfig(endpoint="http://127.0.0.1:11434"))
    app.include_router(router)
    client = TestClient(app)
    assert not client.get("/api/speech/health").json()["local_conversation_available"]
    app.state.speech_session_manager = Manager()
    assert client.get("/api/speech/health").json()["local_conversation_available"]
    app.state.sherpa_onnx_config = Sherpa()
    assert not client.get("/api/speech/health").json()["local_conversation_available"]


def test_live_voice_http_compacts_history_without_changing_configured_local_model(monkeypatch):
    from aura_core.application.persona_policy import PersonaPolicy

    seen = []

    class Transport:
        def post_stream_json(self, endpoint, payload, timeout):
            assert endpoint == "http://127.0.0.1:11434/api/chat"
            seen.append(payload)
            yield {"message": {"content": "Üstte açık mavi kullan."}, "done": False}
            yield {"done": True, "done_reason": "stop"}

    monkeypatch.setenv("AURA_CHAT_MEMORY_ENABLED", "1")
    app = create_api(
        RuntimeConfig(runtime="ollama", model="kept-model:approved", max_tokens=330),
        backend_config=BackendConfig(endpoint="http://127.0.0.1:11434"), transport=Transport(),
    )
    app.state.http_bearer_token = "t" * 40
    app.state.http_principal_id = "local_owner"
    app.state.persona_policy = PersonaPolicy(tone="warm")
    headers = {"Authorization": "Bearer " + "t" * 40}
    client = TestClient(app, client=("127.0.0.1", 50000))
    earlier = [
        {"role": "user", "content": "Tarihi tasarım: " + "a" * 2800},
        {"role": "assistant", "content": "Arşiv: " + "b" * 2800},
    ]
    relevant = [
        {"role": "user", "content": "Kapı koyu mavi olsun."},
        {"role": "assistant", "content": "Koyu maviyi kapı için düşündük."},
        {"role": "user", "content": "Üst panel hangi renk?"},
        {"role": "assistant", "content": "Kapıyla uyumlu açık ton iyi olur."},
    ]
    data = {"message": "Peki orası için hangisi?", "history": earlier + relevant,
            "research_output": "private research sentinel", "conversation_only": True}
    ordinary = client.post("/api/assistant/respond/stream", json=data, headers=headers)
    voice = client.post("/api/assistant/respond/stream", json={**data, "live_voice": True}, headers=headers)
    assert ordinary.status_code == voice.status_code == 200
    assert voice.text == ordinary.text
    full, compact = seen
    assert full["messages"][1:-1] == (earlier + relevant)
    assert compact["messages"][1:-1] == relevant
    assert compact["messages"][-1] == {"role": "user", "content": data["message"]}
    assert "private research sentinel" not in str(compact)
    assert compact["model"] == full["model"] == "kept-model:approved"
    assert compact["options"]["num_predict"] == 160
    assert full["options"]["num_predict"] == 330
    assert "Varsayılan dil doğal Türkçe" in compact["messages"][0]["content"]
    assert "Sıcak ve açık konuş" in compact["messages"][0]["content"]
    assert len(json.dumps(compact, ensure_ascii=False)) * 3 < len(json.dumps(full, ensure_ascii=False))


def test_live_voice_route_rejects_flags_or_remote_before_inference():
    class UnreachableTransport:
        def post_stream_json(self, endpoint, payload, timeout):
            raise AssertionError("Rejected request reached the provider")

    app = create_api(RuntimeConfig(runtime="ollama", model="test"),
                     backend_config=BackendConfig(endpoint="http://127.0.0.1:11434"), transport=UnreachableTransport())
    app.state.http_bearer_token = "t" * 40
    app.state.http_principal_id = "local_owner"
    token = {"Authorization": "Bearer " + "t" * 40}
    body = {"message": "Merhaba", "live_voice": True, "conversation_only": True}
    path = "/api/assistant/respond/stream"
    local = TestClient(app, client=("127.0.0.1", 50000))
    assert local.post(path, json=body).status_code == 401
    assert local.post(path, headers=token, json={**body, "conversation_only": False}).status_code == 422
    assert local.post(path, headers=token, json={**body, "live_voice": "true"}).status_code == 422
    remote = TestClient(app, client=("192.0.2.33", 50000))
    assert remote.post(path, headers=token, json=body).status_code == 403


def test_compact_live_voice_keeps_recent_complete_history_or_nothing():
    from types import SimpleNamespace
    from aura_core.application.live_voice_prompt import recent_complete_voice_history, live_voice_system_prompt
    from aura_core.application.persona_policy import PersonaPolicy

    def turn(user, assistant):
        return [SimpleNamespace(role="user", content=user), SimpleNamespace(role="assistant", content=assistant)]

    latest = turn("Renk?", "Koyu mavi.")
    assert recent_complete_voice_history(turn("Önceki", "y" * 1193) + latest) == [
        {"role": "user", "content": "Renk?"}, {"role": "assistant", "content": "Koyu mavi."},
    ]
    assert recent_complete_voice_history(latest + turn("Yeni", "x" * 1200)) == []
    assert recent_complete_voice_history([SimpleNamespace(role="assistant", content="Eşleşmeyen")]) == []
    assert "Varsayılan dil İngilizce" in live_voice_system_prompt(PersonaPolicy(language="en"))


def test_real_live_http_disconnect_releases_ollama_slot_before_next_turkish_turn(monkeypatch):
    """Run actual ASGI routes and sockets; the stand-in model can emit only one turn at once."""
    import socket
    from contextlib import AsyncExitStack, asynccontextmanager

    import uvicorn
    from fastapi import FastAPI, Request
    from fastapi.responses import StreamingResponse

    # App startup is off: no speech providers, devices, model pulls, or external traffic.
    monkeypatch.setenv("AURA_CHAT_MEMORY_ENABLED", "0")

    @asynccontextmanager
    async def serve(app):
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            server = uvicorn.Server(uvicorn.Config(
                app, lifespan="off", log_level="error", timeout_graceful_shutdown=1,
            ))
            task = asyncio.create_task(server.serve(sockets=[sock]))
            try:
                async with asyncio.timeout(4):
                    while not server.started and not task.done():
                        await asyncio.sleep(.01)
                    assert server.started
                yield f"http://127.0.0.1:{sock.getsockname()[1]}"
            finally:
                server.should_exit = True
                await asyncio.wait_for(task, 4)

    async def verify():
        provider = FastAPI()
        single_model_slot = asyncio.Lock()
        first_released = asyncio.Event()
        never_resolve = asyncio.Event()
        seen = []

        async def ollama(request):
            payload = await request.json()
            assert payload["model"] == "local-tested"
            assert payload["stream"] is True
            assert payload["options"]["num_predict"] == 160
            message = payload["messages"][-1]["content"]
            seen.append(message)

            async def output():
                async with single_model_slot:
                    if message == "İlk tur":
                        try:
                            yield '{"message":{"content":"İlk cümle. ","thinking":"private sentinel"}}\n'
                            await never_resolve.wait()
                        finally:
                            first_released.set()
                    else:
                        assert first_released.is_set()
                        yield '{"message":{"content":"Yeni yanıt."}}\n'
                        yield '{"done":true}\n'

            return StreamingResponse(output(), media_type="application/x-ndjson")

        # Request is imported locally; attach the runtime annotation before registration.
        ollama.__annotations__["request"] = Request
        provider.post("/api/chat")(ollama)
        async with AsyncExitStack() as stack:
            provider_url = await stack.enter_async_context(serve(provider))
            app = create_api(RuntimeConfig(runtime="ollama", model="local-tested"),
                             backend_config=BackendConfig(endpoint=provider_url, timeout=30))
            app.state.http_bearer_token = "t" * 40
            app.state.http_principal_id = "local_owner"
            base = await stack.enter_async_context(serve(app))
            async with httpx.AsyncClient(base_url=base, trust_env=False, timeout=3) as client:
                common = {"conversation_only": True, "live_voice": True}
                headers = {"Authorization": "Bearer " + "t" * 40}
                path = "/api/assistant/respond/stream"
                async with client.stream("POST", path, headers=headers,
                                         json={**common, "message": "İlk tur"}) as response:
                    response.raise_for_status()
                    assert json.loads(await anext(response.aiter_lines())) == {"delta": "İlk cümle. "}
                    assert not first_released.is_set()
                # Close immediately like the actual browser barge-in. Do not send
                # any more fake model tokens until a genuinely fresh request.
                async with asyncio.timeout(2):
                    await first_released.wait()
                    assert not never_resolve.is_set()
                    response = await client.post(path, headers=headers,
                                                 json={**common, "message": "Yeni tur"})
                assert response.status_code == 200
                assert [json.loads(line) for line in response.text.splitlines()] == [
                    {"delta": "Yeni yanıt."}, {"done": True, "finish_reason": "stop", "model": "local-tested"},
                ]
        assert seen == ["İlk tur", "Yeni tur"]

    asyncio.run(verify())


def test_async_ollama_stream_bounds_newline_less_payload_and_keeps_split_utf8():
    from contextlib import aclosing
    import pytest

    class RawBody(httpx.AsyncByteStream):
        def __init__(self, chunks):
            self.chunks = chunks
            self.closed = False

        async def __aiter__(self):
            for chunk in self.chunks:
                yield chunk
            if len(self.chunks) == 2:
                raise AssertionError("Over-budget newline-less stream was not rejected immediately")

        async def aclose(self):
            self.closed = True

    async def verify(chunks, oversized):
        body = RawBody(chunks)
        real_client = httpx.AsyncClient(transport=httpx.MockTransport(
            lambda _request: httpx.Response(200, stream=body),
        ))
        with patch("aura_core.runtime.transport.httpx.AsyncClient", return_value=real_client) as factory:
            stream = HttpJsonTransport(stream_trust_env=False).post_stream_json_async(
                "http://127.0.0.1:11434/api/chat", {"stream": True}, 30,
            )
            async with aclosing(stream):
                if oversized:
                    with pytest.raises(ValueError, match="response budget"):
                        await anext(stream)
                else:
                    assert [row async for row in stream] == [
                        {"message": {"content": "Türkçe"}}, {"done": True},
                    ]
            assert factory.call_args.kwargs["trust_env"] is False
            assert factory.call_args.kwargs["follow_redirects"] is False
            assert body.closed and real_client.is_closed

    asyncio.run(verify([b"x" * 32768, b"x" * 32769], oversized=True))
    asyncio.run(verify([
        b'{"message":{"content":"T\xc3', b'\xbcrk\xc3\xa7e"}}\r\n', b'{"done":true}',
    ], oversized=False))
