from fastapi import FastAPI
from fastapi.testclient import TestClient

from aura_core.application.speech_api import router


def test_readiness_distinguishes_configuration_from_live_synthesis():
    app = FastAPI()
    app.include_router(router)
    app.state.tts_provider_kind = "piper"
    app.state.tts_turkish_config_validated = True
    client = TestClient(app)
    first = client.get("/api/speech/health").json()
    assert first["tts_readiness"] == {
        "provider": "piper", "registered": False, "turkish_config_validated": True,
    }
    assert first["sherpa_onnx"] == {"enabled": False, "available": False, "reason": "not_composed"}
    app.state.tts_startup_available = True
    assert client.get("/api/speech/health").json()["tts_readiness"]["registered"] is True


def test_readiness_never_echoes_custom_provider_strings_or_claims_kokoro_is_turkish():
    app = FastAPI()
    app.include_router(router)
    app.state.tts_turkish_config_validated = True
    client = TestClient(app)
    app.state.tts_provider_kind = "/private/provider"
    assert client.get("/api/speech/health").json()["tts_readiness"]["provider"] is None
    app.state.tts_provider_kind = "kokoro"
    assert client.get("/api/speech/health").json()["tts_readiness"]["turkish_config_validated"] is False
