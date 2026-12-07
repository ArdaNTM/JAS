"""Composed HTTP -> permission engine -> Piper SDK stdio regression."""
from __future__ import annotations

import base64
import io
import os
import wave
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from test_offline_voice_config import env, prepare


def test_standard_windows_voice_keeps_installation_paths_and_isolated_voice_keeps_its_own(
    tmp_path, monkeypatch,
):
    from aura_core.tts import provider_bootstrap

    root = tmp_path / "installed"
    monkeypatch.setattr(provider_bootstrap, "__file__", str(root / "core/src/aura_core/tts/provider_bootstrap.py"))
    monkeypatch.setattr(
        provider_bootstrap, "os", SimpleNamespace(name="nt", environ={"TEMP": "ambient", "PATH": "standard-path"}),
    )
    assert provider_bootstrap._speech_child_environment(None) == {
        "PATH": "standard-path",
        "TEMP": str(root / ".tmp"),
        "TMP": str(root / ".tmp"),
        "HF_HOME": str(root / ".cache" / "huggingface"),
        "XDG_CACHE_HOME": str(root / ".cache" / "xdg"),
    }
    explicitly_isolated = {key: str(tmp_path / "test-state") for key in ("TEMP", "TMP", "HF_HOME", "XDG_CACHE_HOME")}
    assert provider_bootstrap._speech_child_environment(explicitly_isolated) == explicitly_isolated


@pytest.mark.parametrize(
    ("opt_in", "principal", "expected"),
    [("1", "local_owner", 200), ("1", "viewer", 403), ("0", "local_owner", 502)],
)
def test_isolated_voice_uses_bundled_piper_and_existing_http_policy(
    tmp_path, monkeypatch, opt_in, principal, expected,
):
    models = prepare(tmp_path)
    state = tmp_path / "voice-state"
    state.mkdir()
    # Replace only the ONNX engine, not the bundled Piper script, provider
    # transport, permission engine, gateway or HTTP entry point.
    (tmp_path / "piper.py").write_text(
        """
import os
from pathlib import Path

class SynthesisConfig:
    def __init__(self, **kwargs):
        pass

class PiperVoice:
    @classmethod
    def load(cls, model, config_path):
        root = Path(model).parent / "voice-state"
        for key in ("TEMP", "TMP", "HF_HOME", "XDG_CACHE_HOME"):
            assert Path(os.environ[key]) == root, key
        assert os.environ["HF_HUB_OFFLINE"] == "1"
        assert "AURA_API_BEARER_TOKEN" not in os.environ
        assert Path(model).name == "voice.onnx"
        assert Path(config_path).name == "voice.onnx.json"
        return cls()

    def synthesize_wav(self, text, file, syn_config):
        assert text.startswith("Merhaba")
        file.setnchannels(1)
        file.setsampwidth(2)
        file.setframerate(22050)
        file.writeframes(b"\\x00\\x00" * 22)
""", encoding="utf-8")
    for key, value in {
        **env(*models),
        "PYTHONPATH": os.pathsep.join(filter(None, (str(tmp_path), os.getenv("PYTHONPATH")))),
        "TEMP": str(state),
        "TMP": str(state),
        "HF_HOME": str(state),
        "XDG_CACHE_HOME": str(state),
        "LOCALAPPDATA": str(state),
        "AURA_DATA_DIR": str(state),
        "AURA_STORAGE_MODE": "local",
        "AURA_RUNTIME": "ollama",
        "AURA_MODEL": "qwen3",
        "AURA_DISABLE_EXTERNAL_PROVIDERS": "1",
        "AURA_ISOLATED_PIPER_REPLY_ENABLED": opt_in,
        "AURA_BACKGROUND_THINKING_ENABLED": "0",
        "AURA_EVOLUTION_REVIEW_ENABLED": "0",
        "AURA_STAGE_C_ENABLED": "0",
        "AURA_API_BEARER_TOKEN": "t" * 40,
        "AURA_API_PRINCIPAL_ID": principal,
        "AURA_TTS_MCP_COMMAND": str(tmp_path / "must-not-run"),
        "AURA_TTS_PROVIDER_ID": "override.must-not-register",
        "AURA_RESEARCH_MCP_COMMAND": str(tmp_path / "must-not-run"),
        "AURA_FILESYSTEM_MCP_COMMAND": str(tmp_path / "must-not-run"),
    }.items():
        monkeypatch.setenv(key, value)
    monkeypatch.chdir(tmp_path)

    from aura_core.main import build_app

    app = build_app()
    with TestClient(app, base_url="http://127.0.0.1:8000", client=("127.0.0.1", 50000)) as client:
        health = client.get("/api/speech/health").json()
        assert health["tts_readiness"] == {
            "provider": "piper", "registered": opt_in == "1", "turkish_config_validated": True,
        }
        assert health["full_duplex_available"] is False
        providers = app.state.kernel.provider_registry
        unavailable_providers = ["research.searxng", "filesystem.local", "override.must-not-register"]
        provider = None
        if opt_in == "1":
            provider = providers.resolve("tts.piper")
            assert provider.is_connected
        else:
            unavailable_providers.append("tts.piper")
        for unavailable in unavailable_providers:
            with pytest.raises(LookupError):
                providers.resolve(unavailable)

        payload = {"text": "Merhaba, bu AURA Türkçe ses denemesidir."}
        assert client.post("/api/speech/synthesize", json=payload).status_code == 401
        reply = client.post(
            "/api/speech/synthesize", headers={"Authorization": "Bearer " + "t" * 40}, json=payload,
        )
        assert reply.status_code == expected, reply.text
        if expected == 200:
            assert reply.json()["mime_type"] == "audio/wav"
            with wave.open(io.BytesIO(base64.b64decode(reply.json()["audio_base64"], validate=True))) as audio:
                assert (audio.getnchannels(), audio.getframerate(), audio.getnframes()) == (1, 22050, 22)
    assert provider is None or not provider.is_connected
