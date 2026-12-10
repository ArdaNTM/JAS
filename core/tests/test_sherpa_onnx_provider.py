from __future__ import annotations

import pytest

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
            self.pending = 0
            self.decode_count = 0

        def accept_waveform(self, rate, pcm):
            assert rate == 16000
            self.samples.append(list(pcm))
            self.pending += 1

        def input_finished(self):
            self.finished = True
            self.pending += 1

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
        extraction_states = []

        @classmethod
        def from_transducer(cls, **options):
            assert options["provider"] == "cpu"
            cls.created += 1
            return cls()

        def create_stream(self):
            stream = Stream()
            self.streams.append(stream)
            return stream

        def is_ready(self, stream):
            return stream.pending > 0

        def decode_stream(self, stream):
            stream.pending -= 1
            stream.decode_count += 1

        def get_result(self, stream):
            assert stream.locale == "tr-TR"
            self.extraction_states.append(stream.finished)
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
    assert fake.OnlineRecognizer.streams[-1].decode_count == 1
    assert fake.OnlineRecognizer.extraction_states == []
    final = pcm(0.0, end=True)
    assert final["transcript"] == "Mavi bir ev göster."
    assert final["complete"] is True
    assert fake.OnlineRecognizer.extraction_states == [True]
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

def test_authenticated_local_turkish_batch_has_one_worker_but_decodes_every_frame_and_only_extracts_final(
    tmp_path, monkeypatch,
):
    import asyncio
    import httpx
    from functools import wraps
    from types import SimpleNamespace
    from aura_core.application import full_duplex_session
    from aura_core.voice.sherpa_onnx import SherpaOnnxRecognizer
    from test_acoustic_pcm_batch import HEADERS, URL, frame, make_app, open_session, packet
    from test_live_voice_warmup import _serve

    config, fake, _ = _configured_turkish(tmp_path, monkeypatch)
    recognizer = SherpaOnnxRecognizer(config)
    real_serialize = recognizer._serialize
    real_feed = recognizer._feed
    operations = []
    expire_during_next_worker = False
    # Advance only the Core's per-stage monotonic clock. The real HTTP route,
    # thread handoff, auth and native substitute do not use synthetic sleeps.
    tick = [1.0]
    monkeypatch.setattr(full_duplex_session, "clock",
                        SimpleNamespace(perf_counter=lambda: tick[0], monotonic=lambda: tick[0]))

    def observation(operation, *args):
        operations.append(operation.__name__)
        if operation.__name__ == "_feed_acoustic_batch":
            tick[0] += .2  # deterministic elapsed executor wait before all feeds
        return real_serialize(operation, *args)

    @wraps(real_feed)
    def decode(sid, samples, end, **kwargs):
        tick[0] += .05  # each earlier frame and the final native operation
        result = real_feed(sid, samples, end, **kwargs)
        if expire_during_next_worker and "observed_at" in kwargs:
            recognizer._sessions[sid]["armed_until"] = 0.0
        return result

    monkeypatch.setattr(recognizer, "_serialize", observation)
    monkeypatch.setattr(recognizer, "_feed", decode)

    async def verify():
        nonlocal expire_during_next_worker
        app = make_app(monkeypatch, recognizer)
        async with _serve(app) as base, httpx.AsyncClient(
            base_url=base, trust_env=False, timeout=3,
        ) as client:
            start = await open_session(client)
            assert start.status_code == 200 and start.json()["pcm_batch_max"] == 3
            # A corrupt last block is rejected before wake or native mutation.
            operations.clear()
            bad = await client.post(URL + "/pcm-batch", headers=HEADERS,
                                    json=packet(frame(.5), frame(float("nan"), end=True)))
            assert bad.status_code == 422 and operations == []
            fake.KeywordSpotter.result = "AURA"
            ambient = await client.post(URL + "/pcm-batch", headers=HEADERS,
                                        json=packet(frame(.3), frame(0.0, end=True)))
            assert [r["wake_detected"] for r in ambient.json()["frames"]] == [False, False]
            assert operations == ["_feed", "_feed"]
            operations.clear()

            fake.KeywordSpotter.result = "HEY_AURA"
            wake = await client.post(URL + "/pcm", headers=HEADERS, json={"session_id": "test", **frame(.5)})
            assert wake.status_code == 200 and wake.json()["wake_detected"] is True
            assert operations == ["_feed"]
            operations.clear()
            response = await client.post(URL + "/pcm-batch", headers=HEADERS,
                                         json=packet(frame(.5), frame(.25), frame(0.0, end=True)))
            assert response.status_code == 200
            assert response.json() == {"session_id": "test", "frames": [
                {"wake_detected": False, "listening": True, "transcript": "", "complete": False},
                {"wake_detected": False, "listening": True, "transcript": "", "complete": False},
                {"wake_detected": False, "listening": True, "transcript": "Mavi bir ev göster.", "complete": True},
            ]}
            assert operations == ["_feed_acoustic_batch"]
            asr = fake.OnlineRecognizer.streams[-1]
            assert [block[0] for block in asr.samples] == [.5, .25, 0.0]
            assert asr.decode_count == 4  # all three ASR frames and final native flush
            assert fake.OnlineRecognizer.extraction_states == [True]
            assert app.state.speech_session_manager.latency_snapshot()["stt_complete"] == {
                "count": 2, "p50_ms": 100.0, "p95_ms": 350.0,
            }
            assert (await client.delete(URL + "/test", headers=HEADERS)).status_code == 200

            # The next authorized wake can expire while the bulk worker is
            # active. Preserve the already-decoded prefix, then use ordinary
            # KWS on untouched frames instead of giving them old authority.
            assert (await open_session(client)).status_code == 200
            wake = await client.post(URL + "/pcm", headers=HEADERS, json={"session_id": "test", **frame(.5)})
            assert wake.status_code == 200 and wake.json()["wake_detected"]
            operations.clear()
            expire_during_next_worker = True
            fake.KeywordSpotter.result = "AURA"
            expired = await client.post(URL + "/pcm-batch", headers=HEADERS,
                                        json=packet(frame(.5), frame(.25), frame(0.0, end=True)))
            assert expired.status_code == 200
            assert operations == ["_feed_acoustic_batch", "_feed", "_feed"]
            assert [row["listening"] for row in expired.json()["frames"]] == [True, False, False]
            assert all(not row["wake_detected"] and not row["transcript"] for row in expired.json()["frames"])
            assert fake.OnlineRecognizer.extraction_states == [True]
            assert (await client.delete(URL + "/test", headers=HEADERS)).status_code == 200

    asyncio.run(verify())


def test_authentic_socket_close_stops_remaining_frames_in_the_already_running_native_batch(tmp_path, monkeypatch):
    import asyncio
    import threading
    import httpx
    from aura_core.voice.sherpa_onnx import SherpaOnnxRecognizer
    from test_acoustic_pcm_batch import HEADERS, URL, frame, make_app, open_session, packet
    from test_live_voice_warmup import _serve

    config, fake, _ = _configured_turkish(tmp_path, monkeypatch)
    recognizer = SherpaOnnxRecognizer(config)
    real_feed = recognizer._feed
    entered, finish = threading.Event(), threading.Event()
    frame_markers = []

    def blocked_native_feed(sid, samples, end, **kwargs):
        frame_markers.append((sid, float(samples[0]), end))
        if float(samples[0]) == .5:
            entered.set()
            assert finish.wait(3)
        return real_feed(sid, samples, end, **kwargs)

    monkeypatch.setattr(recognizer, "_feed", blocked_native_feed)

    async def verify():
        app = make_app(monkeypatch, recognizer)
        async with _serve(app) as base, httpx.AsyncClient(base_url=base, trust_env=False, timeout=4) as client:
            assert (await open_session(client)).status_code == 200
            fake.KeywordSpotter.result = "HEY_AURA"
            wake = await client.post(URL + "/pcm", headers=HEADERS, json={"session_id": "test", **frame(.875)})
            assert wake.status_code == 200 and wake.json()["wake_detected"]
            frame_markers.clear()
            data = packet(frame(.5), frame(.25), frame(0.0, end=True))
            operation = asyncio.create_task(client.post(URL + "/pcm-batch", headers=HEADERS, json=data))
            closing = None
            try:
                assert await asyncio.to_thread(entered.wait, 2)
                closing = asyncio.create_task(client.delete(URL + "/test", headers=HEADERS))
                async with asyncio.timeout(1):
                    while not app.state.speech_session_manager._closing:
                        await asyncio.sleep(.005)
                assert not closing.done(), "native teardown waits only for at most the already-started frame"
                finish.set()
                old = await operation
                assert old.status_code == 409 and "Mavi bir ev göster." not in old.text
                assert (await closing).status_code == 200
                assert frame_markers == [("test", .5, False)]
                assert fake.OnlineRecognizer.extraction_states == []
                assert "stt_complete" not in app.state.speech_session_manager.latency_snapshot()
                assert (await open_session(client)).status_code == 200
                fake.KeywordSpotter.result = "AURA"
                fresh = await client.post(URL + "/pcm-batch", headers=HEADERS,
                                          json=packet(frame(.125), frame(0.0, end=True)))
                assert fresh.status_code == 200
                assert [row["transcript"] for row in fresh.json()["frames"]] == ["", ""]
                assert "Mavi bir ev göster." not in fresh.text
            finally:
                finish.set()
                await asyncio.gather(operation, *( [closing] if closing is not None else []),
                                     return_exceptions=True)

    asyncio.run(verify())


def test_cancelled_acoustic_waiter_fences_worker_before_the_next_frame(tmp_path, monkeypatch):
    import asyncio
    import struct
    import threading
    import pytest
    from aura_core.voice.sherpa_onnx import SherpaOnnxRecognizer

    config, fake, _ = _configured_turkish(tmp_path, monkeypatch)
    recognizer = SherpaOnnxRecognizer(config)
    entered, finish = threading.Event(), threading.Event()
    frame_markers = []

    def delayed_feed(sid, samples, end, **_kwargs):
        frame_markers.append((sid, float(samples[0]), end))
        entered.set()
        assert finish.wait(3)
        return {"wake_detected": False, "listening": True, "transcript": "", "complete": end}

    async def verify():
        fake.KeywordSpotter.result = "HEY_AURA"
        assert (await recognizer.consume_pcm(struct.pack("<f", .875) * 1600,
                                             session_id="cancelled"))["wake_detected"]
        monkeypatch.setattr(recognizer, "_feed", delayed_feed)
        packet = tuple((struct.pack("<f", marker) * 1600, end)
                       for marker, end in [(.5, False), (.25, False), (0.0, True)])
        worker = asyncio.create_task(recognizer.consume_acoustic_batch(
            packet, session_id="cancelled", current=lambda: True))
        try:
            assert await asyncio.to_thread(entered.wait, 2)
            worker.cancel()
            with pytest.raises(asyncio.CancelledError):
                await worker
        finally:
            finish.set()
        # A new worker holding the same native lock can run only after the
        # first worker has observed cancellation and relinquished ownership.
        await recognizer.close_session("cancelled")
        assert frame_markers == [("cancelled", .5, False)]

    asyncio.run(verify())


def test_unarmed_wire_batch_publishes_exact_wake_before_the_next_block_finishes(tmp_path, monkeypatch):
    import asyncio
    import threading
    import httpx
    from aura_core.kernel.events import EventBus
    from aura_core.voice.sherpa_onnx import SherpaOnnxRecognizer
    from test_acoustic_pcm_batch import HEADERS, URL, frame, make_app, open_session, packet
    from test_live_voice_warmup import _serve

    config, fake, _ = _configured_turkish(tmp_path, monkeypatch)
    recognizer = SherpaOnnxRecognizer(config)
    real_feed = recognizer._feed
    second, finish = threading.Event(), threading.Event()

    def hold_tail(sid, samples, end, **kwargs):
        if float(samples[0]) == .25:
            second.set()
            assert finish.wait(3)
        return real_feed(sid, samples, end, **kwargs)

    monkeypatch.setattr(recognizer, "_feed", hold_tail)

    async def verify():
        app = make_app(monkeypatch, recognizer)
        async with _serve(app) as base, httpx.AsyncClient(
            base_url=base, trust_env=False, timeout=4,
        ) as client:
            assert (await open_session(client)).status_code == 200
            observed = []
            bus = EventBus()
            bus.subscribe("SpeechWakeDetected", observed.append)
            app.state.speech_session_manager._events = bus
            fake.KeywordSpotter.result = "HEY_AURA"
            offered = packet(frame(.5), frame(.25, end=True))
            wake_turn = asyncio.create_task(client.post(URL + "/pcm-batch", headers=HEADERS, json=offered))
            try:
                assert await asyncio.to_thread(second.wait, 2)
                assert not wake_turn.done()
                assert await bus.dispatch_once(), "wake must be published before the following native block"
                assert len(observed) == 1
                assert not fake.OnlineRecognizer.extraction_states
                finish.set()
                response = await wake_turn
                assert response.status_code == 200
                assert [row["wake_detected"] for row in response.json()["frames"]] == [True, False]
                assert [row["transcript"] for row in response.json()["frames"]] == ["", "Mavi bir ev göster."]
                await bus.dispatch_once()  # final transcript may queue, not another wake
                assert len(observed) == 1
            finally:
                finish.set()
                await asyncio.gather(wake_turn, return_exceptions=True)

    asyncio.run(verify())


@pytest.mark.parametrize("wake_end", [False, True])
def test_cold_confirmed_wake_can_reply_without_a_second_native_asr_allocation(tmp_path, monkeypatch, wake_end):
    import asyncio
    import threading
    import httpx
    from aura_core.voice.sherpa_onnx import SherpaOnnxRecognizer
    from test_acoustic_pcm_batch import HEADERS, URL, frame, make_app, open_session
    from test_live_voice_warmup import _serve

    config, binding, _ = _configured_turkish(tmp_path, monkeypatch)
    recognizer = SherpaOnnxRecognizer(config)
    entered, finish = threading.Event(), threading.Event()
    entered_async = asyncio.Event()
    reference_create = binding.OnlineRecognizer.create_stream

    async def verify():
        loop = asyncio.get_running_loop()

        def held_duplicate(self):
            if self.streams:
                entered.set()
                loop.call_soon_threadsafe(entered_async.set)
                assert finish.wait(3)
            return reference_create(self)

        monkeypatch.setattr(binding.OnlineRecognizer, "create_stream", held_duplicate)
        async with _serve(make_app(monkeypatch, recognizer)) as base, httpx.AsyncClient(
            base_url=base, trust_env=False, timeout=4,
        ) as client:
            confirmed = {"session_id": "test", "confirmed": True, **frame(.25)}
            assert (await client.post(URL + "/pcm", json=confirmed)).status_code == 401
            assert binding.OnlineRecognizer.streams == []
            assert (await open_session(client)).status_code == 200
            validated, = binding.OnlineRecognizer.streams
            assert validated.locale == "tr-TR" and validated.samples == []
            binding.KeywordSpotter.result = "AURA"
            assert not (await client.post(URL + "/pcm", headers=HEADERS, json=confirmed)).json()["wake_detected"]
            assert validated.samples == []

            binding.KeywordSpotter.result = "HEY_AURA"
            wake = asyncio.create_task(client.post(URL + "/pcm", headers=HEADERS, json={**confirmed, "end": wake_end}))
            duplicate = asyncio.create_task(entered_async.wait())
            try:
                settled, _ = await asyncio.wait({wake, duplicate}, timeout=2, return_when=asyncio.FIRST_COMPLETED)
                assert wake in settled and not entered.is_set(), (
                    "the cold wake was blocked creating a second native stream instead of using the empty validated one"
                )
                assert wake.result().status_code == 200
                assert wake.result().json()["wake_detected"] is True
                assert wake.result().json()["complete"] is wake_end
                assert wake.result().json()["transcript"] == ""
                assert validated.samples == [], "ambient or wake PCM must never enter the selected ASR stream"
                assert not validated.finished
                assert binding.OnlineRecognizer.streams == [validated]
                end = await client.post(URL + "/pcm", headers=HEADERS, json={
                    "session_id": "test", "confirmed": True, **frame(.5, end=True),
                })
                assert end.status_code == 200 and end.json()["transcript"] == "Mavi bir ev göster."
                assert [block[0] for block in validated.samples] == [.5]
                assert validated.finished and binding.OnlineRecognizer.extraction_states == [True]
            finally:
                finish.set()
                duplicate.cancel()
                await asyncio.gather(wake, duplicate, return_exceptions=True)

    asyncio.run(verify())


def test_abandoned_and_cut_captures_never_reuse_a_touched_asr_stream(tmp_path, monkeypatch):
    import asyncio
    import httpx
    from aura_core.voice.sherpa_onnx import SherpaOnnxRecognizer
    from test_acoustic_pcm_batch import HEADERS, URL, frame, make_app
    from test_live_voice_warmup import _serve

    config, binding, _ = _configured_turkish(tmp_path, monkeypatch)
    recognizer = SherpaOnnxRecognizer(config)

    async def verify():
        async with _serve(make_app(monkeypatch, recognizer)) as base, httpx.AsyncClient(
            base_url=base, trust_env=False, timeout=4,
        ) as client:
            async def start(session_id):
                result = await client.post(URL, headers=HEADERS, json={
                    "session_id": session_id, "confirmed": True, "acoustic_chat": True,
                })
                assert result.status_code == 200

            async def pcm(session_id, marker, end=False):
                return await client.post(URL + "/pcm", headers=HEADERS, json={
                    "session_id": session_id, "confirmed": True, **frame(marker, end=end),
                })

            async def stop(session_id):
                assert (await client.delete(URL + "/" + session_id, headers=HEADERS)).status_code == 200

            await start("abandoned-before-audio")
            validated, = binding.OnlineRecognizer.streams
            await stop("abandoned-before-audio")
            assert validated.samples == [] and not validated.finished
            await start("opened")
            binding.KeywordSpotter.result = "AURA"
            ambient = await pcm("opened", .125)
            assert ambient.status_code == 200 and not ambient.json()["wake_detected"]
            assert validated.samples == []
            binding.KeywordSpotter.result = "HEY_AURA"
            wake_only = await pcm("opened", .25, end=True)
            assert wake_only.json()["wake_detected"] is True and wake_only.json()["complete"] is True
            assert not validated.finished  # end belonged to KWS, not to the empty ASR stream.
            assert (await pcm("opened", .375)).json()["transcript"] == ""
            assert binding.OnlineRecognizer.streams == [validated]
            assert [block[0] for block in validated.samples] == [.375]
            discarded = await client.post(URL + "/pcm", headers=HEADERS, json={
                "session_id": "opened", "confirmed": True, "discard": True, "pcm_base64": "",
            })
            assert discarded.status_code == 200 and discarded.json()["discarded"] is True

            assert (await pcm("opened", .25)).json()["wake_detected"] is True
            discarded_stream, renewed = binding.OnlineRecognizer.streams
            assert discarded_stream is validated and renewed is not validated
            assert renewed.locale == "tr-TR" and renewed.samples == []
            assert (await pcm("opened", .625, end=True)).json()["transcript"] == "Mavi bir ev göster."
            assert [block[0] for block in renewed.samples] == [.625]
            assert [block[0] for block in validated.samples] == [.375] and not validated.finished
            await stop("opened")

            await start("replacement")
            assert (await pcm("opened", .25)).status_code == 404
            assert (await pcm("replacement", .25)).json()["wake_detected"] is True
            fresh = binding.OnlineRecognizer.streams[-1]
            assert fresh is not renewed and fresh is not validated and fresh.samples == []
            await stop("replacement")

    asyncio.run(verify())


def test_failed_fresh_wake_allocation_never_arms_a_null_or_old_stream(tmp_path, monkeypatch):
    import asyncio
    import httpx
    from aura_core.voice.sherpa_onnx import SherpaOnnxRecognizer
    from test_acoustic_pcm_batch import HEADERS, URL, frame, make_app, open_session
    from test_live_voice_warmup import _serve

    config, binding, _ = _configured_turkish(tmp_path, monkeypatch)
    recognizer = SherpaOnnxRecognizer(config)
    reference_create = binding.OnlineRecognizer.create_stream

    async def verify():
        async with _serve(make_app(monkeypatch, recognizer)) as base, httpx.AsyncClient(
            base_url=base, trust_env=False, timeout=4,
        ) as client:
            async def pcm(marker, end=False):
                return await client.post(URL + "/pcm", headers=HEADERS, json={
                    "session_id": "test", "confirmed": True, **frame(marker, end=end),
                })

            assert (await open_session(client)).status_code == 200
            binding.KeywordSpotter.result = "HEY_AURA"
            assert (await pcm(.25)).json()["wake_detected"] is True
            assert (await pcm(.5, end=True)).status_code == 200
            original = binding.OnlineRecognizer.streams[-1]

            def bad_create(_self):
                raise RuntimeError("controlled empty stream allocation failed")

            monkeypatch.setattr(binding.OnlineRecognizer, "create_stream", bad_create)
            assert (await pcm(.25)).status_code == 409
            assert not recognizer.acoustic_batch_ready("test")
            assert recognizer._sessions["test"]["wake"] is False
            assert recognizer._sessions["test"]["asr_stream"] is None
            assert binding.OnlineRecognizer.extraction_states == [True]
            binding.KeywordSpotter.result = "AURA"
            ambient = await pcm(.375)
            assert ambient.status_code == 200
            assert not ambient.json()["wake_detected"] and ambient.json()["transcript"] == ""
            assert [block[0] for block in original.samples] == [.5]
            monkeypatch.setattr(binding.OnlineRecognizer, "create_stream", reference_create)
            binding.KeywordSpotter.result = "HEY_AURA"
            assert (await pcm(.25)).json()["wake_detected"] is True
            fresh = binding.OnlineRecognizer.streams[-1]
            assert fresh is not original and fresh.samples == []
            assert (await pcm(.625, end=True)).json()["transcript"] == "Mavi bir ev göster."
            assert [block[0] for block in fresh.samples] == [.625]
            assert [block[0] for block in original.samples] == [.5]

    asyncio.run(verify())


def test_empty_final_refresh_never_reuses_a_finalized_turkish_stream_after_failure(tmp_path, monkeypatch):
    import asyncio
    import httpx
    from aura_core.voice.sherpa_onnx import SherpaOnnxRecognizer
    from test_acoustic_pcm_batch import HEADERS, URL, frame, make_app, open_session
    from test_live_voice_warmup import _serve

    config, binding, _ = _configured_turkish(tmp_path, monkeypatch)
    recognizer = SherpaOnnxRecognizer(config)
    reference_create = binding.OnlineRecognizer.create_stream
    reference_result = binding.OnlineRecognizer.get_result

    async def verify():
        async with _serve(make_app(monkeypatch, recognizer)) as base, httpx.AsyncClient(
            base_url=base, trust_env=False, timeout=4,
        ) as client:
            async def pcm(marker, end=False):
                return await client.post(URL + "/pcm", headers=HEADERS, json={
                    "session_id": "test", "confirmed": True, **frame(marker, end=end),
                })

            assert (await open_session(client)).status_code == 200
            binding.KeywordSpotter.result = "HEY_AURA"
            wake_only = await pcm(.25, end=True)
            assert wake_only.json()["wake_detected"] is True
            validated, = binding.OnlineRecognizer.streams
            assert not validated.finished and validated.samples == []

            def empty_result(_self, stream):
                assert stream.finished
                return ""

            monkeypatch.setattr(binding.OnlineRecognizer, "get_result", empty_result)
            empty = await pcm(0., end=True)
            assert empty.status_code == 200 and empty.json()["transcript"] == "" and empty.json()["listening"]
            consumed, replacement = binding.OnlineRecognizer.streams
            assert consumed is validated and consumed.finished
            assert replacement is not consumed and not replacement.finished and replacement.samples == []

            def bad_create(_self):
                raise RuntimeError("controlled empty stream refresh failed")

            monkeypatch.setattr(binding.OnlineRecognizer, "create_stream", bad_create)
            assert (await pcm(0., end=True)).status_code == 409
            assert replacement.finished and [block[0] for block in replacement.samples] == [0.]
            assert not recognizer.acoustic_batch_ready("test")
            binding.KeywordSpotter.result = "AURA"
            ambient = await pcm(.375)
            assert ambient.status_code == 200 and not ambient.json()["wake_detected"]
            assert ambient.json()["transcript"] == ""
            assert [block[0] for block in replacement.samples] == [0.]

            monkeypatch.setattr(binding.OnlineRecognizer, "create_stream", reference_create)
            monkeypatch.setattr(binding.OnlineRecognizer, "get_result", reference_result)
            binding.KeywordSpotter.result = "HEY_AURA"
            assert (await pcm(.25)).json()["wake_detected"] is True
            fresh = binding.OnlineRecognizer.streams[-1]
            assert fresh is not replacement and fresh is not validated and fresh.samples == []
            assert (await pcm(.625, end=True)).json()["transcript"] == "Mavi bir ev göster."
            assert [block[0] for block in fresh.samples] == [.625]

    asyncio.run(verify())


@pytest.mark.parametrize("transport", ["pcm", "pcm-batch"])
@pytest.mark.parametrize("stage", ["accept", "finalize", "decode", "extract"])
def test_failed_native_turn_cannot_process_another_packet_without_a_fresh_wake(tmp_path, monkeypatch, stage, transport):
    import asyncio
    import httpx
    from aura_core.application.full_duplex_session import FullDuplexSessionManager
    from aura_core.voice.sherpa_onnx import SherpaOnnxRecognizer
    from test_acoustic_pcm_batch import HEADERS, URL, frame, make_app, open_session, packet
    from test_live_voice_warmup import _serve

    config, binding, _ = _configured_turkish(tmp_path, monkeypatch)
    recognizer = SherpaOnnxRecognizer(config)
    marker = .625

    async def verify():
        app = make_app(monkeypatch, recognizer)
        manager: FullDuplexSessionManager = app.state.speech_session_manager
        async with _serve(app) as base, httpx.AsyncClient(
            base_url=base, trust_env=False, timeout=4,
        ) as client:
            async def pcm(value, end=False):
                return await client.post(URL + "/pcm", headers=HEADERS, json={
                    "session_id": "test", "confirmed": True, **frame(value, end=end),
                })

            opened = await open_session(client)
            assert opened.status_code == 200 and opened.json()["acoustic_turn_reset"] == 1
            binding.KeywordSpotter.result = "HEY_AURA"
            assert (await pcm(.25)).json()["wake_detected"] is True
            broken, = binding.OnlineRecognizer.streams
            assert broken.locale == "tr-TR" and broken.samples == []
            assert (await pcm(.375)).json()["transcript"] == ""

            def fail_after(call, when=lambda *_: True):
                def faulty(*args):
                    call(*args)
                    if when(*args):
                        raise RuntimeError("controlled native recognition failure")
                return faulty

            # Native capture may partially mutate internal PCM/decoder state
            # before failing. Use the actual Core route and exact stream here.
            with monkeypatch.context() as patch:
                if stage == "accept":
                    patch.setattr(broken, "accept_waveform", fail_after(broken.accept_waveform,
                                                                        lambda _rate, pcm: pcm[0] == .5))
                if stage == "finalize":
                    patch.setattr(broken, "input_finished", fail_after(broken.input_finished))
                if stage == "decode":
                    patch.setattr(recognizer._asr, "decode_stream", fail_after(recognizer._asr.decode_stream,
                                                                                 lambda stream: stream.finished))
                if stage == "extract":
                    patch.setattr(recognizer._asr, "get_result", fail_after(recognizer._asr.get_result))
                error = await pcm(.5, end=True) if transport == "pcm" else await client.post(
                    URL + "/pcm-batch", headers=HEADERS, json=packet(frame(.4375), frame(.5, end=True)),
                )
                assert error.status_code == 409
                assert error.json()["detail"] == {"code": "local_acoustic_turn_lost", "session_id": "test"}
                assert "Mavi bir ev" not in error.text and "controlled native" not in error.text
                assert manager.snapshot().last_transcript == ""

            snapshot = [block[0] for block in broken.samples]
            assert snapshot == ([.375, .5] if transport == "pcm" else [.375, .4375, .5])
            binding.KeywordSpotter.result = "AURA"
            not_addressed = await pcm(marker, end=True)
            assert not_addressed.status_code == 200
            assert not_addressed.json() == {
                "session_id": "test", "wake_detected": False, "listening": False,
                "transcript": "", "complete": True,
            }, "a native failure must invalidate the old wake before another unaddressed packet"
            assert [block[0] for block in broken.samples] == snapshot
            assert not recognizer.acoustic_batch_ready("test")
            assert manager.snapshot().session_id == "test"

            binding.KeywordSpotter.result = "HEY_AURA"
            assert (await pcm(.25, end=True)).json()["wake_detected"] is True
            _, fresh = binding.OnlineRecognizer.streams
            assert fresh is not broken and fresh.locale == "tr-TR" and fresh.samples == []
            accepted = await pcm(.875, end=True)
            assert accepted.status_code == 200 and accepted.json()["transcript"] == "Mavi bir ev göster."
            assert [block[0] for block in fresh.samples] == [.875]
            assert [block[0] for block in broken.samples] == snapshot
            assert (await client.delete(URL + "/test", headers=HEADERS)).status_code == 200

    asyncio.run(verify())
