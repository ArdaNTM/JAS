"""Device-free acceptance harness with the production HTTP PCM/session router."""
from __future__ import annotations

import asyncio
import base64
from contextlib import contextmanager
import io
import json
from pathlib import Path
import shutil
import socket
import struct
import subprocess
import sys
import threading
import time
import wave
from types import SimpleNamespace

import pytest
import uvicorn
from fastapi import Depends, FastAPI

from aura_core.application.api import create_api
from aura_core.application.full_duplex_session import EventBusAudioPlayer, FullDuplexSessionManager
from aura_core.application.live_events import LiveEventBroker
from aura_core.application.ui_event_stream_api import router as sse_router
from aura_core.config.backend import BackendConfig
from aura_core.config.runtime import RuntimeConfig
from aura_core.kernel.events import EventBus, KernelEvent
from aura_core.application.speech_api import router
from aura_core.security.http_auth import authenticated_principal
from aura_core.tts.offline_voice import OfflineVoiceConfig

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import benchmark_turkish_acoustic as bench
sys.path.pop(0)

_TOKEN = "private-cli-test-token-" + "0" * 24


def _wave(value):
    file = io.BytesIO()
    with wave.open(file, "wb") as stream:
        stream.setparams((1, 2, 22050, 0, "NONE", "not compressed"))
        stream.writeframes(b"\0\0" * 440 + struct.pack("<h", value) * 2205)
    return {"mime_type": "audio/wav", "audio_base64": base64.b64encode(file.getvalue()).decode()}


@contextmanager
def _server(monkeypatch, *, available=True, false_wake=False, bad_phrase=False, live=None):
    monkeypatch.setenv("AURA_TTS_PROVIDER", "piper")
    monkeypatch.setenv("AURA_PIPER_VOICE_PROFILE", "antalia")
    monkeypatch.setattr(OfflineVoiceConfig, "from_environment", lambda *_: object())
    positives = bench._LIVE_POSITIVE if live else bench._POSITIVE
    amplitudes = {bench._WAKE: 22000, **dict.fromkeys(bench._NEGATIVE, 4000),
                  positives[0]: 11000, positives[1]: 15500}
    observations = []
    first_sentence_spoken = threading.Event()
    sessions = {}

    class Recognizer:
        async def prepare(self):
            observations.append(("prepare",))

        async def close_session(self, sid):
            observations.append(("closed", sid))
            sessions.pop(sid, None)

        async def consume_pcm(self, payload, *, session_id, end):
            assert len(payload) == 6400, "Each block is float32 mono at 16 kHz"
            values = [abs(x[0]) for x in struct.iter_unpack("<f", payload)]
            max_sample = max(values)
            state = sessions.setdefault(session_id, {"armed": False, "text": ""})
            wake = False
            text = ""
            if max_sample > .6 or false_wake and .1 < max_sample < .2:
                if not state["armed"]:
                    wake = True
                    state["armed"] = True
            elif .23 < max_sample < .55 and state["armed"]:
                state["text"] = ("Bu ilgisiz bir cevap" if bad_phrase else
                                 positives[0] if max_sample < .4 else positives[1])
            if end and state["text"]:
                text = state["text"]
                state["text"] = ""
                state["armed"] = False
            observations.append(("frame", session_id, end))
            return {"wake_detected": wake, "listening": state["armed"], "transcript": text}

    class Player:
        async def stop(self, *, session_id):
            pass

    synth = None
    player = Player()
    if live:
        class Model:
            def post_stream_json(self, endpoint, payload, timeout):
                assert endpoint == "http://127.0.0.1:11434/api/chat"
                assert payload["messages"][-1]["content"] in positives
                assert payload["options"]["num_predict"] == 160
                first_sentence_spoken.clear()
                observations.append(("model",))
                if live == "fallback":
                    yield {"message": {"content": "Yağmur seste yavaşça uzar"}}
                elif live in ("Evet.", "Misket.", "1."):
                    yield {"message": {"content": live}}
                elif live == "brief":
                    yield {"message": {"content": "Hayır. "}}
                    assert first_sentence_spoken.wait(1), "Short answer did not reach session speech before its explanation"
                    yield {"message": {"content": "O koşulda farklı çalışır."}}
                else:
                    yield {"message": {"content": "Akşam güneşi yavaşça iner. "}}
                    assert first_sentence_spoken.wait(1), "First sentence did not reach actual session speech while NDJSON open"
                yield {"done": True}
        class Voice:
            async def synthesize(self, text, *, session_id):
                observations.append(("reply_synth", text, session_id))
                first_sentence_spoken.set()
                if live == "late-audio":
                    # The local model can finish while TTS is still preparing
                    # the first sentence. The reader must not hold its clock.
                    await asyncio.sleep(.2)
                return _wave(12000)

        class PlayerWithEvents(EventBusAudioPlayer):
            async def play(self, audio, *, session_id, speech_request_id=None):
                broker.publish(KernelEvent(
                    event_type="SpeechAudioReady", source_component="fake_stale_row",
                    payload={"session_id": session_id, "speech_request_id": "unrelated",
                             "mime_type": "audio/wav", "audio_base64": "not-ours"},
                ))
                await super().play(audio, session_id=session_id, speech_request_id=speech_request_id)
                assert await bus.dispatch_once()

            async def stop(self, *, session_id):
                await super().stop(session_id=session_id)
                assert await bus.dispatch_once()

        app = create_api(RuntimeConfig(runtime="ollama", model="synthetic-turkish-fixture"),
                         backend_config=BackendConfig(endpoint="http://127.0.0.1:11434"), transport=Model())
        app.include_router(sse_router)
        broker = app.state.live_events = LiveEventBroker()
        bus = EventBus()
        bus.subscribe("*", broker.publish)
        player = PlayerWithEvents(bus)
        synth = Voice()
        monkeypatch.setenv("AURA_TURKISH_ACOUSTIC_CHAT_ENABLED", "1")
    else:
        app = FastAPI()
    app.include_router(router)
    app.state.http_bearer_token = _TOKEN
    app.state.http_principal_id = "local_owner"
    app.state.tts_startup_available = True
    app.state.sherpa_onnx_config = SimpleNamespace(health=lambda: {
        "available": available, "enabled": True, "asr_profile": "nemotron-tr", "asr_language": "tr-TR",
        "wake_phrase": "Hey AURA", "sample_rate": 16000, "pcm_chunk_ms": 100,
    })
    app.state.speech_session_manager = FullDuplexSessionManager(
        recognizer=Recognizer(), synthesizer=synth, player=player,
    )

    if live:
        from aura_core.kernel.permissions import AuthorizationDecision

        class FixtureVoiceGateway:
            async def invoke(self, request):
                assert request.principal_id == "local_owner" and request.tool_name == "synthesize"
                observations.append(("synthesize",))
                return SimpleNamespace(
                    decision=AuthorizationDecision.ALLOW, reason="fixture",
                    result=_wave(amplitudes[request.arguments["text"]]),
                )

        app.state.mcp_gateway = FixtureVoiceGateway()
    else:
        @app.post("/api/speech/synthesize")
        def synthesize(body: dict, principal=Depends(authenticated_principal)):
            assert principal == "local_owner"
            observations.append(("synthesize",))
            return _wave(amplitudes[body["text"]])

    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    monkeypatch.setenv("AURA_CORE_PORT", str(port))
    server = uvicorn.Server(uvicorn.Config(app, log_level="error", lifespan="off", timeout_graceful_shutdown=1))
    thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
    thread.start()
    try:
        until = time.monotonic() + 5
        while not server.started and time.monotonic() < until:
            time.sleep(.01)
        assert server.started
        client = bench.LoopbackClient(f"http://127.0.0.1:{port}", _TOKEN, 3)
        yield client, observations, app
    finally:
        server.should_exit = True
        thread.join(timeout=5)
        sock.close()


def test_acoustic_acceptance_runs_real_start_pcm_delete_and_does_not_leak_text(monkeypatch):
    with _server(monkeypatch) as (client, observed, app):
        report = bench.run(client, repeats=1, pace=False)
        assert app.state.speech_session_manager.snapshot().state == "idle"
    assert report["failed_trials"] == report["false_wake_count"] == report["wake_miss_count"] == 0
    assert report["microphone_opened"] is report["llm_called"] is report["speaker_first_audible_measured"] is False
    assert report["wake_ack_ms_from_send"]["p50"] >= 0
    assert report["command_first_tail_block_to_final_ms"]["p95_nearest_rank"] >= 0
    assert len(report["trials"]) == 5
    assert [r["expected_wake"] for r in report["trials"]] == [False, False, False, True, True]
    assert all(r["first_stage"]["final_pcm_http_ms"] >= 0 for r in report["trials"])
    assert sum(o[0] == "closed" for o in observed) == sum(o[0] == "prepare" for o in observed) == 6
    assert sum(o[0] == "synthesize" for o in observed) == 6
    printable = json.dumps(report, ensure_ascii=False)
    assert not any(phrase in printable for phrase in (bench._WAKE, *bench._NEGATIVE, *bench._POSITIVE, _TOKEN))


def test_false_positive_or_bad_turkish_is_reported_not_called_a_success(monkeypatch):
    with _server(monkeypatch, false_wake=True, bad_phrase=True) as (client, observed, app):
        report = bench.run(client, repeats=1, pace=False)
        assert app.state.speech_session_manager.snapshot().state == "idle"
    assert report["false_wake_count"] == 3
    assert report["failed_trials"] == 5
    assert report["wake_ack_ms_from_send"] is None
    assert all("command_word_error_above_25_percent" in row["failures"] for row in report["trials"][-2:])
    assert sum(o[0] == "closed" for o in observed) == 6


def test_unapproved_or_busy_core_does_not_start_or_overwrite_capture(monkeypatch):
    with _server(monkeypatch, available=False) as (client, observed, _):
        with pytest.raises(bench.BenchmarkError, match="onaylanmış"):
            bench.run(client, repeats=1, pace=False)
    assert not observed
    with _server(monkeypatch) as (client, observed, app):
        client.reply("/api/speech/sessions", {"session_id": "someone-else", "confirmed": True})
        with pytest.raises(bench.BenchmarkError, match="HTTP 409"):
            bench.run(client, repeats=1, pace=False)
        assert app.state.speech_session_manager.snapshot().session_id == "someone-else"
        assert not any(row[0] in {"frame", "closed", "synthesize"} for row in observed)
        client.reply("/api/speech/sessions/someone-else", method="DELETE")


def test_cli_without_separate_review_never_calls_endpoint():
    script = Path(bench.__file__).resolve()
    out = subprocess.run([sys.executable, str(script), "--base", "http://127.0.0.1:1"],
                         check=False, capture_output=True, text=True, timeout=5)
    assert out.returncode == 2
    assert "hiçbir istek yapılmadı" in out.stderr


@pytest.mark.skipif(shutil.which("node") is None, reason="Exact browser speech selector requires local Node")
@pytest.mark.parametrize("mode", ["early", "brief", "late-audio", "fallback", "Evet.", "Misket.", "1."])
def test_acoustic_live_benchmark_routes_valid_turkish_turn_through_speech_event_stream(monkeypatch, mode):
    with _server(monkeypatch, live=mode) as (client, observed, app):
        report = bench.run(client, repeats=1, pace=False, live_reply=True)
        assert app.state.speech_session_manager.snapshot().state == "idle"
    assert report["failed_trials"] == 0
    assert report["schema_version"] == 3 and report["llm_called"] and report["llm_request_attempted"]
    assert report["speech_segment_policy"] == "production_browser_selector_v2"
    assert report["reply_and_audio_receive_concurrent"] is True
    if mode in ("Evet.", "Misket.", "1."):
        assert [o[1] for o in observed if o[0] == "reply_synth"] == [mode, mode]
    if mode == "brief":
        assert [o[1] for o in observed if o[0] == "reply_synth"] == ["Hayır.", "Hayır."]
    assert report["microphone_opened"] is report["speaker_first_audible_measured"] is False
    assert report["model_residency_verified"] is False
    assert sum(o[0] == "model" for o in observed) == sum(o[0] == "reply_synth" for o in observed) == 2
    assert report["first_trial_tail_to_wav_received_ms"] >= 0
    assert report["later_trials_tail_to_wav_received_ms"]["p50"] >= 0
    for row in report["trials"][-2:]:
        reply = row["reply_stage"]
        assert reply["speech_dispatched_before_ndjson_done"] is (mode in ("early", "brief", "late-audio"))
        if mode == "late-audio":
            assert reply["wav_received_before_ndjson_done"] is False
            assert reply["ndjson_completion_observed_ms"] < reply["first_speech_submit_ms"] + reply["speech_submit_to_wav_received_ms"]
        assert reply["wav_signal_onset_ms"] == pytest.approx(20, abs=1)
        assert row["reply_stage"]["command_tail_to_wav_received_ms"] >= row["reply_stage"]["final_pcm_to_wav_received_ms"]
    printable = json.dumps(report, ensure_ascii=False)
    assert not any(secret in printable for secret in (
        *bench._LIVE_POSITIVE, _TOKEN, "unrelated", "not-ours",
        *(json.dumps(o[1], ensure_ascii=False) for o in observed if o[0] == "reply_synth"),
        *(o[1] for o in observed if o[0] == "closed"),
    ))


def test_acoustic_live_requires_its_specific_profile_before_any_pcm_or_model(monkeypatch):
    with _server(monkeypatch) as (client, observed, app):
        with pytest.raises(bench.BenchmarkError, match="sohbet açık değil"):
            bench.run(client, repeats=1, pace=False, live_reply=True, select=lambda *_: "")
        assert not observed
        assert app.state.speech_session_manager.snapshot().state == "idle"


def test_exact_mode_missing_node_does_not_attempt_a_provider_call(monkeypatch):
    from benchmark_browser_selection import BrowserSelectionError
    monkeypatch.setattr(shutil, "which", lambda *_: None)
    with pytest.raises(BrowserSelectionError, match="Node.js"):
        bench.run(object(), repeats=1, pace=False, live_reply=True)


@pytest.mark.skipif(shutil.which("node") is None, reason="Exact browser speech selector requires local Node")
def test_exact_selector_preserves_short_final_and_defers_ambiguous_open_stream_prefix():
    from benchmark_browser_selection import exact_browser_selector
    with exact_browser_selector() as legacy:
        assert legacy("Evet. ") == ""
        assert legacy("Evet. ", done=True) == "Evet."
    with exact_browser_selector(native_live_brief=True) as select:
        for answer in ("Evet.", "Misket.", "1."):
            assert select(answer) == ""
            assert select(answer, done=True) == answer
        assert select("Evet. ") == "Evet."
        assert select("HAYIR. Devamı") == "HAYIR."
        assert select("Hayır... ") == ""
        assert select("Uzman Dr. ") == ""
        assert select("Rakam 1. ") == ""
        assert select("**Başlık. ") == ""
        assert select("Yanıt hazır. Sonraki satır") == "Yanıt hazır."
        assert select("✅ Evet. 😊", done=True) == "Evet."
        assert select("```gizli\nEvet.", done=True) == ""


@pytest.mark.skipif(shutil.which("node") is None, reason="Exact browser speech selector requires local Node")
def test_cold_selector_readiness_has_separate_deadline_from_speech_selection(monkeypatch, tmp_path):
    import benchmark_browser_selection as selector

    # Execute a real stdio child with a controlled handshake; import/bootstrap
    # is intentionally slower than the per-selection budget.
    path = tmp_path / "cold-selector.mjs"
    path.write_text(
        'setTimeout(() => {\n'
        '  console.log(JSON.stringify({protocol:1}));\n'
        '  process.stdin.on("data", () => {});\n'
        '}, 2300);\n',
        encoding="utf-8",
    )
    spawn = selector.subprocess.Popen
    monkeypatch.setattr(selector.subprocess, "Popen", lambda command, **kwargs: spawn([command[0], str(path)], **kwargs))
    monkeypatch.setattr(selector, "_SELECTION_SECONDS", .05)
    with selector.exact_browser_selector() as select:
        with pytest.raises(selector.BrowserSelectionError, match="zamanında yanıt vermedi"):
            select("Evet.", done=True)


def _selected_wavs(tmp_path, *, live_reply):
    # Constant sample amplitudes identify synthetic fixture roles. This test
    # never claims a recorded Turkish speaker or actual acoustic accuracy.
    assert live_reply in (True, False)
    amplitudes = [22000, 3800, 4000, 4200, 11000, 15500]
    choices = []
    for key, level in zip(bench._OWNER_CLIP_IDS, amplitudes, strict=True):
        path = tmp_path / f"private-file-name-{key}.wav"
        path.write_bytes(base64.b64decode(_wave(level)["audio_base64"]))
        choices.append(f"{key}={path}")
    return choices


def test_selected_wavs_use_real_loopback_session_and_never_request_fixture_synthesis(monkeypatch, tmp_path):
    choices = _selected_wavs(tmp_path, live_reply=True)
    with _server(monkeypatch, live="brief") as (client, observed, app):
        requested = []
        reply = client.reply

        def record(path, *args, **kwargs):
            requested.append((path, args[0] if args else None))
            return reply(path, *args, **kwargs)

        client.reply = record
        report = bench.run(client, 1, pace=False, live_reply=True, owner_clip_paths=list(reversed(choices)))
        assert not any(path == "/api/speech/synthesize" for path, _ in requested)
        pcm = [body for path, body in requested if path == "/api/speech/sessions/pcm"]
        assert pcm and {body.get("confirmed") for body in pcm} == {None, True}
        assert sum(item[0] == "closed" for item in observed) == 5
        assert app.state.speech_session_manager.snapshot().state == "idle"
    assert report["schema_version"] == 4 and report["failed_trials"] == 0
    assert report["fixture_preparation_session_ms"] is None
    assert report["llm_called"] and report["local_core_replay_not_live_microphone"]
    assert report["timing_reference"] == "first_padded_tail_block_after_complete_file_input"
    assert all(report[key] is False for key in ("speaker_first_audible_measured", "microphone_opened",
        "speaker_identity_verified", "actual_utterance_offset_measured", "source_clips_reported_or_persisted_by_harness"))
    serialized = json.dumps(report, ensure_ascii=False)
    assert not any(private in serialized for private in (
        str(tmp_path), "private-file-name-", "audio_base64", *bench._LIVE_POSITIVE, *bench._NEGATIVE, bench._WAKE,
    ))


@pytest.mark.parametrize("kind", ["missing_id", "duplicate_id", "same_clip", "bad_riff", "invalid_channel",
    "too_long", "extra_after_riff", "directory", "silent"])
def test_selected_wav_validation_rejects_bad_inputs_without_leaking_paths(tmp_path, kind):
    choices = _selected_wavs(tmp_path, live_reply=False)
    path = Path(choices[-1].split("=", 1)[1])
    if kind == "missing_id":
        choices.pop()
    elif kind == "duplicate_id":
        choices[-1] = choices[0]
    elif kind == "same_clip":
        path.write_bytes(Path(choices[0].split("=", 1)[1]).read_bytes())
    elif kind == "bad_riff":
        path.write_bytes(b"not-a-wav")
    elif kind == "invalid_channel":
        with wave.open(str(path), "wb") as target:
            target.setparams((2, 2, 16000, 0, "NONE", "not compressed"))
            target.writeframes(b"\x00\x40" * 800)
    elif kind == "too_long":
        path.write_bytes(b"0" * (bench._MAX_CLIP_BYTES + 1))
    elif kind == "extra_after_riff":
        path.write_bytes(path.read_bytes() + b"hidden payload")
    elif kind == "directory":
        path.unlink()
        path.mkdir()
    elif kind == "silent":
        path.write_bytes(base64.b64decode(_wave(0)["audio_base64"]))
    with pytest.raises(bench.BenchmarkError) as caught:
        bench.prepare_owner_clips(choices, live_reply=False)
    assert "private-file-name" not in str(caught.value)
    assert str(tmp_path) not in str(caught.value)


def test_clip_symlink_is_not_followed(tmp_path):
    choices = _selected_wavs(tmp_path, live_reply=False)
    path = Path(choices[0].split("=", 1)[1])
    target = tmp_path / "not-approved.wav"
    path.rename(target)
    try:
        path.symlink_to(target)
    except OSError:
        pytest.skip("symlink creation unavailable")
    with pytest.raises(bench.BenchmarkError, match="normal"):
        bench.prepare_owner_clips(choices, live_reply=False)


def test_cli_reference_labels_need_no_core_and_replay_needs_separate_recording_approval():
    prefix = [sys.executable, str(Path(bench.__file__))]
    labels = subprocess.run([*prefix, "--ornek-cumleleri-goster", "--live-reply"], capture_output=True,
        encoding="utf-8", timeout=5, check=True)
    shown = json.loads(labels.stdout)
    assert list(shown) == list(bench._OWNER_CLIP_IDS)
    assert shown["istek-bir"] == bench._LIVE_POSITIVE[0]
    denied = subprocess.run([*prefix, "--base", "http://127.0.0.1:1", "--after-approved-runtime-review",
        "--onayli-ses", "uyandir=private-file-name.wav"], capture_output=True, encoding="utf-8", timeout=5)
    assert denied.returncode == 2 and "ayrı kullanım onayı gerekir" in denied.stderr
    assert not denied.stdout and "private-file-name" not in denied.stderr
