import httpx
import pytest
from fastapi.testclient import TestClient

from aura_core.application import local_model_readiness_api as readiness
from aura_core.application.composition import create_composed_app
from aura_core.config.backend import BackendConfig
from aura_core.config.runtime import RuntimeConfig
from aura_core.security.http_auth import load_http_auth_config

TOKEN = "fixture-local-key-" * 3
AUTH = {"Authorization": "Bearer " + TOKEN}
URL = "/api/runtime/local-model-readiness"


def app(monkeypatch, endpoint="http://localhost:11434", runtime="ollama"):
    monkeypatch.setenv("AURA_API_BEARER_TOKEN", TOKEN)
    monkeypatch.setenv("AURA_API_PRINCIPAL_ID", "local_owner")
    monkeypatch.setenv("AURA_LOCAL_READINESS_CODE_MODEL", "qwen2.5-coder:3b")
    monkeypatch.setenv("AURA_LOCAL_READINESS_VISION_MODEL", "qwen-vl:4b")
    instance = create_composed_app(
        config=RuntimeConfig(runtime=runtime, model="ollama/qwen3", temperature=0, max_tokens=64),
        backend_config=BackendConfig(endpoint=endpoint),
    )
    instance.state.http_bearer_token, instance.state.http_principal_id = load_http_auth_config()
    return instance


def stub_http(monkeypatch, handle):
    original = httpx.AsyncClient
    def stream_response(request):
        result = handle(request)
        if result.is_stream_consumed:
            return httpx.Response(result.status_code, headers=result.headers, stream=httpx.ByteStream(result.content))
        return result

    def client(**kwargs):
        assert kwargs["trust_env"] is False
        assert kwargs["follow_redirects"] is False
        return original(transport=httpx.MockTransport(stream_response), **kwargs)
    monkeypatch.setattr(readiness.httpx, "AsyncClient", client)


def test_composed_local_owner_checks_exact_tags_without_exposing_inventory(monkeypatch):
    core = app(monkeypatch)
    requests = []
    def handle(request):
        requests.append(request)
        assert request.method == "GET"
        assert str(request.url) == "http://127.0.0.1:11434/api/tags"
        assert request.content == b""
        assert request.headers.get("authorization") is None
        return httpx.Response(200, json={"models": [
            {"name": "qwen3:latest", "details": {"secret": "never return"}},
            {"model": "qwen2.5-coder:3b"}, {"name": "qwen-vl:unreviewed"},
        ]})
    stub_http(monkeypatch, handle)
    local = TestClient(core, client=("127.0.0.1", 45000))
    assert local.get(URL).status_code == 401
    assert TestClient(core, client=("192.0.2.1", 45000)).get(URL, headers=AUTH).status_code == 403
    assert requests == []
    result = local.get(URL, headers=AUTH, params={"endpoint": "https://invalid.test", "model": "other"})
    assert result.status_code == 200 and result.headers["cache-control"] == "no-store"
    assert result.json() == {"status": "checked", "roles": {"chat": "installed", "code": "installed", "vision": "missing"}}
    assert len(requests) == 1


@pytest.mark.parametrize("endpoint", [
    "https://127.0.0.1:11434", "http://192.0.2.1:11434", "http://local.example:11434",
    "http://127.0.0.1:11434/v1", "http://user@127.0.0.1:11434", "http://127.0.0.1:11434/?probe=yes",
])
def test_untrusted_or_nonlocal_configuration_is_never_probed(monkeypatch, endpoint):
    core = app(monkeypatch, endpoint)
    stub_http(monkeypatch, lambda _: pytest.fail("disabled probe must not make a request"))
    result = TestClient(core, client=("::1", 45000)).get(URL, headers=AUTH)
    assert result.json() == {"status": "disabled", "roles": {role: "unchecked" for role in ("chat", "code", "vision")}}


@pytest.mark.parametrize("response", [
    httpx.Response(302, headers={"Location": "https://invalid.test"}),
    httpx.Response(200, stream=httpx.ByteStream(b" " * (256 * 1024 + 1))),
    httpx.Response(200, json={"models": [{"name": "qwen3:latest", "model": "forged"}]}),
    httpx.Response(200, headers={"Content-Encoding": "gzip"}, stream=httpx.ByteStream(b"not decoded")),
])
def test_redirect_oversized_ambiguous_or_encoded_response_fails_closed(monkeypatch, response):
    core = app(monkeypatch)
    calls = []
    def handle(request):
        calls.append(request)
        return response
    stub_http(monkeypatch, handle)
    result = TestClient(core, client=("127.0.0.1", 45000)).get(URL, headers=AUTH)
    assert result.json()["status"] == "unavailable"
    assert len(calls) == 1
