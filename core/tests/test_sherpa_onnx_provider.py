from __future__ import annotations

from aura_core.voice.metrics import VoiceLatencyMetrics
from aura_core.voice.sherpa_onnx import SherpaOnnxConfig


def test_sherpa_is_disabled_and_unavailable_without_explicit_opt_in(monkeypatch):
    monkeypatch.delenv("AURA_NIRVANA_VOICE_ENABLED", raising=False)
    health = SherpaOnnxConfig.from_env().health()
    assert health["available"] is False
    assert health["reason"] == "disabled_by_feature_flag"


def test_latency_metrics_reports_nearest_rank_p50_and_p95():
    metrics = VoiceLatencyMetrics()
    for value in (10, 20, 30, 40, 50):
        metrics.record("tts_first_audio", value)
    assert metrics.snapshot()["tts_first_audio"] == {"count": 5, "p50_ms": 30.0, "p95_ms": 50.0}


def _configured_turkish(tmp_path, monkeypatch, *, language_option=True):
    import base64
    import struct
    import sys
    from types import SimpleNamespace
    import aura_core.voice.sherpa_onnx as voice

    profile = {
        "AURA_NIRVANA_VOICE_ENABLED": "1",
        "AURA_SHERPA_MODEL_LICENSE_ACCEPTED": "1",
        "AURA_SHERPA_ASR_PROFILE": "nemotron-tr",
        # Test fixture only; not a deployment approval.
        "AURA_SHERPA_RUNTIME_PRIVACY_ACCEPTED": "1",
        "AURA_SHERPA_RUNTIME_PRIVACY_VERSION": "1.13.5",
    }
    for scope in ("kws", "asr"):
        parts = ("tokens", "encoder", "decoder", "joiner", "keywords") if scope == "kws" else (
            "tokens", "encoder", "decoder", "joiner")
        for part in parts:
            path = tmp_path / (scope + "-" + part)
            path.write_text("test-only model file" if part != "keywords" else "H EY AW R A @HEY_AURA\n")
            profile[f"AURA_SHERPA_{scope.upper()}_{part.upper()}_PATH"] = str(path)
    for name, value in profile.items():
        monkeypatch.setenv(name, value)

    class Stream:
        def __init__(self):
            self.samples = []
            self.finished = False
            self.locale = None

        def accept_waveform(self, rate, pcm):
            assert rate == 16000
            self.samples.append(list(pcm))

        def input_finished(self):
            self.finished = True

    if language_option:
        def set_option(self, key, value):
            assert key == "language"
            self.locale = value
        Stream.set_option = set_option

    class Spotter:
        result = ""
        created = 0

        def __init__(self, **options):
            assert options["provider"] == "cpu"
            Spotter.created += 1

        def create_stream(self):
            return Stream()

        def is_ready(self, _):
            return False

        def get_result(self, _):
            return Spotter.result

    class Recognizer:
        created = 0
        streams = []

        @classmethod
        def from_transducer(cls, **options):
            assert options["provider"] == "cpu"
            cls.created += 1
            return cls()

        def create_stream(self):
            stream = Stream()
            self.streams.append(stream)
            return stream

        def is_ready(self, _):
            return False

        def get_result(self, stream):
            assert stream.locale == "tr-TR"
            return "Mavi bir ev göster." if stream.finished else "Kısmi metin"

    fake = SimpleNamespace(KeywordSpotter=Spotter, OnlineRecognizer=Recognizer)
    monkeypatch.setitem(sys.modules, "sherpa_onnx", fake)
    monkeypatch.setattr(voice.importlib.util, "find_spec", lambda name: object() if name == "sherpa_onnx" else None)
    monkeypatch.setattr(voice, "version", lambda _: "1.13.5")
    config = SherpaOnnxConfig.from_env()

    def frame(value):
        return base64.b64encode(struct.pack("<f", value) * 1600).decode()

    return config, fake, frame


def test_turkish_profile_fails_closed_without_exact_wake_file_and_distinct_assets(tmp_path, monkeypatch):
    from dataclasses import replace

    config, _, _ = _configured_turkish(tmp_path, monkeypatch)
    assert config.health()["asr_language"] == "tr-TR"
    assert config.health()["wake_phrase"] == "Hey AURA"
    assert config.health()["available"] is True
    assert replace(config, runtime_privacy_accepted=False).health()["reason"] == "runtime_privacy_review_required"
    from pathlib import Path
    assert replace(config, asr_encoder_path=Path("relative")).health()["reason"] == "absolute_local_model_paths_required"
    import aura_core.voice.sherpa_onnx as voice
    with monkeypatch.context() as m:
        m.setattr(voice, "version", lambda _: "1.13.4")
        assert config.health()["reason"] == "turkish_runtime_version_unavailable"
        m.setattr(voice, "version", lambda _: "1.13.6")
        assert config.health()["reason"] == "runtime_privacy_review_required"
    assert replace(config, license_accepted=False).health()["reason"] == "model_license_not_acknowledged"
    assert replace(config, asr_profile="other").health()["reason"] == "unknown_asr_profile"
    assert replace(config, asr_tokens_path=config.kws_tokens_path).health()["available"] is False
    config.kws_keywords_path.write_text("AW R A @AURA\n")
    assert config.health()["reason"] == "hey_aura_keyword_not_configured"
    config.kws_keywords_path.write_text("H EY AW R A @HEY_AURA_TEST\n")
    assert config.health()["available"] is False
    assert replace(config, asr_profile="legacy-en").health()["asr_language"] == "en"


def _local_http(config):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from aura_core.application.full_duplex_session import FullDuplexSessionManager
    from aura_core.application.speech_api import router
    from aura_core.voice.sherpa_onnx import SherpaOnnxRecognizer

    app = FastAPI()
    app.include_router(router)
    app.state.http_bearer_token = "t" * 40
    app.state.http_principal_id = "local_owner"
    app.state.sherpa_onnx_config = config
    app.state.speech_session_manager = FullDuplexSessionManager(
        recognizer=SherpaOnnxRecognizer(config), synthesizer=None, player=None,
    )
    return app, TestClient(app, client=("127.0.0.1", 50000))


def test_real_local_pcm_route_prepares_before_audio_then_returns_only_woken_final_turkish(tmp_path, monkeypatch):
    config, fake, frame = _configured_turkish(tmp_path, monkeypatch)
    _, client = _local_http(config)
    token = {"Authorization": "Bearer " + "t" * 40}
    body = {"session_id": "synthetic-only"}
    sessions = "/api/speech/sessions"
    assert client.post(sessions, json=body, headers=token).status_code == 409
    assert fake.OnlineRecognizer.created == 0
    assert client.post(sessions, json={**body, "confirmed": True}).status_code == 401
    assert fake.OnlineRecognizer.created == 0
    assert client.post(sessions, json={**body, "confirmed": True}, headers=token).status_code == 200
    assert fake.OnlineRecognizer.created == 1
    assert fake.OnlineRecognizer.streams[0].locale == "tr-TR"
    assert fake.OnlineRecognizer.streams[0].samples == []

    def pcm(value, end=False):
        result = client.post(sessions + "/pcm", headers=token, json={
            **body, "pcm_base64": frame(value), "end": end,
        })
        assert result.status_code == 200
        return result.json()

    for wrong in ("AURA", "Biri HEY_AURA dedi", "HEY_AURA_TEST"):
        fake.KeywordSpotter.result = wrong
        rejected = pcm(0.125)
        assert not rejected["wake_detected"]
        assert rejected["transcript"] == ""
    fake.KeywordSpotter.result = "HEY_AURA"
    assert pcm(0.25)["wake_detected"] is True
    assert fake.OnlineRecognizer.streams[-1].samples == [], "wake frame may not be replayed into ASR"
    assert pcm(0.5)["transcript"] == ""  # intermediate ASR text never leaves Core
    final = pcm(0.0, end=True)
    assert final["transcript"] == "Mavi bir ev göster."
    assert final["complete"] is True
    assert fake.OnlineRecognizer.streams[-1].samples[0][0] == 0.5


def test_old_native_binding_refuses_acknowledgement_before_mic(tmp_path, monkeypatch):
    config, fake, _ = _configured_turkish(tmp_path, monkeypatch, language_option=False)
    app, client = _local_http(config)
    result = client.post("/api/speech/sessions", json={"session_id": "s1", "confirmed": True},
                         headers={"Authorization": "Bearer " + "t" * 40})
    assert result.status_code == 409
    assert "mikrofon açılmadı" in result.json()["detail"]
    assert app.state.speech_session_manager.snapshot().session_id == ""
    assert fake.OnlineRecognizer.streams[0].samples == []


def test_selected_but_unapproved_turkish_mode_does_not_trigger_legacy_fallback(tmp_path, monkeypatch):
    from dataclasses import replace
    from aura_core.voice.sherpa_onnx import configured_stream_recognizer

    config, fake, _ = _configured_turkish(tmp_path, monkeypatch)
    fallback = object()
    assert configured_stream_recognizer(replace(config, runtime_privacy_accepted=False), lambda: fallback) is None
    assert configured_stream_recognizer(replace(config, enabled=False), lambda: fallback) is fallback
    assert fake.OnlineRecognizer.created == 0


def test_legacy_profile_keeps_aura_wake_and_low_level_result_shape(tmp_path, monkeypatch):
    from dataclasses import replace
    from types import SimpleNamespace

    config, fake, frame = _configured_turkish(tmp_path, monkeypatch)
    config = replace(config, asr_profile="legacy-en", runtime_privacy_accepted=False)
    fake.KeywordSpotter.get_result = lambda *_: SimpleNamespace(keyword="AURA")
    fake.OnlineRecognizer.get_result = lambda _, stream: SimpleNamespace(
        text="legacy accepted" if stream.finished else "partial",
    )
    _, client = _local_http(config)
    token = {"Authorization": "Bearer " + "t" * 40}
    body = {"session_id": "legacy"}
    sessions = "/api/speech/sessions"
    assert client.post(sessions, json={**body, "confirmed": True}, headers=token).status_code == 200
    assert fake.OnlineRecognizer.created == 0  # legacy profile stays lazy
    wake = client.post(sessions + "/pcm", json={**body, "pcm_base64": frame(0.25)}, headers=token)
    assert wake.json()["wake_detected"] is True
    assert fake.OnlineRecognizer.streams[-1].locale is None
    finished = client.post(sessions + "/pcm", json={**body, "pcm_base64": frame(0.5), "end": True}, headers=token)
    assert finished.json()["transcript"] == "legacy accepted"


def test_acoustic_chat_requires_separate_flag_and_ready_antalia_before_ack(tmp_path, monkeypatch):
    from types import SimpleNamespace
    from aura_core.tts.offline_voice import OfflineVoiceConfig

    cfg, fake, _ = _configured_turkish(tmp_path, monkeypatch)
    app, client = _local_http(cfg)
    app.state.local_conversation_available = True
    app.state.tts_startup_available = True
    monkeypatch.setenv("AURA_TTS_PROVIDER", "piper")
    monkeypatch.setenv("AURA_PIPER_VOICE_PROFILE", "antalia")
    monkeypatch.setattr(OfflineVoiceConfig, "from_environment", lambda *_: SimpleNamespace())
    token = {"Authorization": "Bearer " + "t" * 40}
    path = "/api/speech/sessions"
    body = {"session_id": "acoustic", "acoustic_chat": True, "confirmed": True}
    monkeypatch.delenv("AURA_TURKISH_ACOUSTIC_CHAT_ENABLED", raising=False)
    assert client.get("/api/speech/health").json()["local_acoustic_conversation_available"] is False
    assert client.post(path, headers=token, json=body).status_code == 409
    assert fake.OnlineRecognizer.created == 0
    monkeypatch.setenv("AURA_TURKISH_ACOUSTIC_CHAT_ENABLED", "1")
    app.state.tts_startup_available = False
    assert client.post(path, headers=token, json=body).status_code == 409
    app.state.tts_startup_available = True
    assert client.post(path, json=body).status_code == 401
    assert client.post(path, headers=token, json={**body, "confirmed": False}).status_code == 409
    assert fake.OnlineRecognizer.created == 0
    assert client.get("/api/speech/health").json()["local_acoustic_conversation_available"] is True
    assert client.post(path, headers=token, json=body).json()["acoustic_chat"] is True
    assert client.post(path, headers=token, json=body).status_code == 409
    assert fake.OnlineRecognizer.created == 1


def test_acoustic_discard_resets_wake_only_for_its_current_session(tmp_path, monkeypatch):
    config, fake, frame = _configured_turkish(tmp_path, monkeypatch)
    app, client = _local_http(config)
    token = {"Authorization": "Bearer " + "t" * 40}
    path = "/api/speech/sessions"
    body = {"session_id": "s"}
    assert client.post(path, headers=token, json={**body, "confirmed": True}).status_code == 200
    fake.KeywordSpotter.result = "HEY_AURA"
    assert client.post(path + "/pcm", headers=token, json={**body, "pcm_base64": frame(.5)}).json()["wake_detected"]
    assert client.post(path + "/pcm", headers=token, json={**body, "discard": True}).status_code == 422
    assert client.post(path + "/pcm", headers=token, json={"session_id": "other", "discard": True, "confirmed": True}).status_code == 404
    assert client.post(path + "/pcm", headers=token, json={**body, "discard": True, "confirmed": True}).json()["discarded"] is True
    fake.KeywordSpotter.result = ""
    unchanged = client.post(path + "/pcm", headers=token, json={**body, "pcm_base64": frame(.25), "end": True}).json()
    assert unchanged["listening"] is False and unchanged["transcript"] == ""
    assert app.state.speech_session_manager.snapshot().session_id == "s"
