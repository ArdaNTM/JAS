from fastapi import FastAPI
from fastapi.testclient import TestClient

from aura_core.application.speech_api import router


def test_readiness_distinguishes_configuration_from_live_synthesis(monkeypatch):
    app = FastAPI()
    app.include_router(router)
    monkeypatch.setenv("AURA_TTS_PROVIDER", "piper")
    monkeypatch.setattr("aura_core.application.speech_api.OfflineVoiceConfig.from_environment", lambda: object())
    client = TestClient(app)
    first = client.get("/api/speech/health").json()
    assert first["tts_readiness"] == {
        "provider": "piper", "registered": False, "turkish_config_validated": True,
    }
    assert first["sherpa_onnx"] == {"enabled": False, "available": False, "reason": "not_composed"}
    app.state.tts_startup_available = True
    assert client.get("/api/speech/health").json()["tts_readiness"]["registered"] is True


def test_readiness_never_echoes_custom_provider_strings_or_claims_kokoro_is_turkish(monkeypatch):
    app = FastAPI()
    app.include_router(router)
    client = TestClient(app)
    monkeypatch.setenv("AURA_TTS_PROVIDER", "/private/provider")
    assert client.get("/api/speech/health").json()["tts_readiness"]["provider"] is None
    monkeypatch.setenv("AURA_TTS_PROVIDER", "kokoro")
    assert client.get("/api/speech/health").json()["tts_readiness"]["turkish_config_validated"] is False


def test_invalid_local_piper_config_does_not_leak_path(monkeypatch):
    app = FastAPI()
    app.include_router(router)
    monkeypatch.setenv("AURA_TTS_PROVIDER", "piper")
    def invalid():
        raise ValueError("/private/voice/model")
    monkeypatch.setattr("aura_core.application.speech_api.OfflineVoiceConfig.from_environment", invalid)
    response = TestClient(app).get("/api/speech/health")
    assert response.status_code == 200 and "/private/" not in response.text
    assert response.json()["tts_readiness"]["turkish_config_validated"] is False
