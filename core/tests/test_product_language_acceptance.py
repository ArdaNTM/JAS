from fastapi.testclient import TestClient

from aura_core.application.api import create_api
from aura_core.application.context_synthesizer import ContextSynthesizer
from aura_core.application.persona_policy import DEFAULT_PRODUCT_LANGUAGE, PersonaPolicy
from aura_core.config.backend import BackendConfig
from aura_core.config.runtime import RuntimeConfig


class RecordingTransport:
    def __init__(self):
        self.payloads = []

    def post_json(self, endpoint, payload, timeout):
        self.payloads.append(payload)
        return {"message": {"content": "Merhaba."}, "done": True}

    def post_stream_json(self, endpoint, payload, timeout):
        self.payloads.append(payload)
        yield {"message": {"content": "Merhaba."}, "done": False}
        yield {"done": True, "done_reason": "stop"}

    def get_json(self, endpoint, timeout):
        return {"models": []}


def test_default_and_legacy_auto_are_the_same_without_rewriting_history():
    assert DEFAULT_PRODUCT_LANGUAGE == PersonaPolicy().language == "tr"
    assert PersonaPolicy(language="auto").system_style_prompt() == PersonaPolicy().system_style_prompt()
    source = ContextSynthesizer().synthesize(message="An English technical error", memories=["Old English note"])
    assert "product default language is Turkish" in source.system_prompt
    assert "An English technical error" in source.user_content
    assert "Old English note" in source.user_content


def test_actual_chat_and_stream_default_to_turkish_even_with_english_input_and_env(monkeypatch):
    monkeypatch.setenv("AURA_PERSONA_LANGUAGE", "en")
    monkeypatch.setenv("AURA_CHAT_MEMORY_ENABLED", "0")
    transport = RecordingTransport()
    app = create_api(RuntimeConfig(runtime="ollama", model="test", max_tokens=None),
                     backend_config=BackendConfig(endpoint="http://127.0.0.1:11434"), transport=transport)
    app.state.http_bearer_token = "t" * 40
    app.state.http_principal_id = "local_owner"
    token = {"Authorization": "Bearer " + "t" * 40}
    client = TestClient(app)

    assert client.get("/api/jarvis/persona").json()["settings"]["language"] == "tr"
    assert client.put("/api/jarvis/persona", json={"language": "en"}).status_code == 401
    app.state.http_principal_id = "guest"
    assert client.put("/api/jarvis/persona", json={"language": "en"}, headers=token).status_code == 403
    app.state.http_principal_id = "local_owner"

    body = {"message": "What does this stack trace mean?",
            "history": [{"role":"user", "content":"Original English history"}]}
    for path in ["/api/assistant/respond", "/api/assistant/respond/stream"]:
        payload = dict(body, conversation_only=True) if path.endswith("/stream") else body
        result = client.post(path, json=payload, headers=token)
        assert result.status_code == 200, result.text
        system, old_turn, user = transport.payloads[-1]["messages"]
        assert "Reply in natural conversational Turkish by default." in system["content"]
        assert "only if the current user directly requests it" in system["content"]
        assert old_turn["content"] == "Original English history"
        assert body["message"] in user["content"]

    explicit = client.put("/api/jarvis/persona", json={"language": "en"}, headers=token)
    assert explicit.status_code == 200 and explicit.json()["settings"]["language"] == "en"
    assert client.post("/api/assistant/respond", json=body, headers=token).status_code == 200
    assert "explicit presentation setting is English" in transport.payloads[-1]["messages"][0]["content"]
