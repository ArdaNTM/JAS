import json

import pytest
from fastapi.testclient import TestClient

from aura_core.application.api import create_api
from aura_core.application.ollama_completion import OllamaJSONCompletionProvider
from aura_core.application.semantic_intent_review import numeric_loopback_base
from aura_core.config.backend import BackendConfig
from aura_core.config.runtime import RuntimeConfig


URL = "/api/assistant/intent-review"
HEADER = {"Authorization": "Bearer " + "x" * 40}


def make_client(endpoint="http://127.0.0.1:11434", principal="local_owner"):
    app = create_api(RuntimeConfig(runtime="ollama", model="qwen3:4b"), backend_config=BackendConfig(endpoint=endpoint))
    app.state.http_bearer_token = "x" * 40
    app.state.http_principal_id = principal
    return TestClient(app)


@pytest.mark.parametrize("endpoint", ["https://service.test:443", "http://127.0.0.1:11434/extra",
    "http://127.0.0.1:11434?x=1", "http://127.0.0.10:11434", "http://name@127.0.0.1:11434"])
def test_endpoint_is_strictly_numeric_loopback_at_call_time(endpoint):
    assert numeric_loopback_base(endpoint) is None
    assert numeric_loopback_base("http://localhost:11434/") == "http://127.0.0.1:11434"


def test_feature_disabled_and_remote_provider_never_called(monkeypatch):
    async def unused(*args, **kwargs):
        pytest.fail("disabled intent review must not call any model")

    monkeypatch.setattr(OllamaJSONCompletionProvider, "complete_json", unused)
    monkeypatch.delenv("AURA_SEMANTIC_INTENT_REVIEW_ENABLED", raising=False)
    assert make_client().post(URL, headers=HEADER, json={"text": "bugün ne yapacağım"}).json()["status"] == "disabled"
    monkeypatch.setenv("AURA_SEMANTIC_INTENT_REVIEW_ENABLED", "1")
    assert make_client("https://service.test:443").post(URL, headers=HEADER, json={"text": "plan"}).json()["status"] == "disabled"


def test_advisory_requires_owner_and_rejects_non_enum_and_extra_model_data(monkeypatch):
    monkeypatch.setenv("AURA_SEMANTIC_INTENT_REVIEW_ENABLED", "1")

    async def fake(self, *, system_prompt, user_prompt):
        assert self._base_url == "http://127.0.0.1:11434"
        assert not self._trust_env
        spoken = json.loads(user_prompt)["request"]
        return {"intent": "agenda"} if spoken == "Bugün ne yapacağım?" else {"intent": "agenda", "operation": "not accepted"}

    monkeypatch.setattr(OllamaJSONCompletionProvider, "complete_json", fake)
    client = make_client("http://localhost:11434")
    assert client.post(URL, json={"text": "no credentials"}).status_code == 401
    assert make_client(principal="guest").post(URL, headers=HEADER, json={"text": "plan"}).status_code == 403
    response = client.post(URL, headers=HEADER, json={"text": "Bugün ne yapacağım?"})
    assert response.json() == {"status": "advisory", "intent": "agenda"}
    assert response.headers["cache-control"] == "no-store"
    assert client.post(URL, headers=HEADER, json={"text": "unsupported"}).json() == {
        "status": "advisory", "intent": "unknown",
    }
