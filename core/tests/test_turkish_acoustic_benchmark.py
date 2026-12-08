"""Device-free acceptance harness with the production HTTP PCM/session router."""
from __future__ import annotations

import base64
from contextlib import contextmanager
import io
import json
from pathlib import Path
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

from aura_core.application.full_duplex_session import FullDuplexSessionManager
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
def _server(monkeypatch, *, available=True, false_wake=False, bad_phrase=False):
    monkeypatch.setenv("AURA_TTS_PROVIDER", "piper")
    monkeypatch.setenv("AURA_PIPER_VOICE_PROFILE", "antalia")
    monkeypatch.setattr(OfflineVoiceConfig, "from_environment", lambda *_: object())
    amplitudes = {bench._WAKE: 22000, **dict.fromkeys(bench._NEGATIVE, 4000),
                  bench._POSITIVE[0]: 11000, bench._POSITIVE[1]: 15500}
    observations = []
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
                                 bench._POSITIVE[0] if max_sample < .4 else bench._POSITIVE[1])
            if end and state["text"]:
                text = state["text"]
                state["text"] = ""
                state["armed"] = False
            observations.append(("frame", session_id, end))
            return {"wake_detected": wake, "listening": state["armed"], "transcript": text}

    class Player:
        async def stop(self, *, session_id):
            pass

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
        recognizer=Recognizer(), synthesizer=None, player=Player(),
    )

    @app.post("/api/speech/synthesize")
    def synthesize(body: dict, principal=Depends(authenticated_principal)):
        assert principal == "local_owner"
        observations.append(("synthesize",))
        return _wave(amplitudes[body["text"]])

    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(app, log_level="error", lifespan="off"))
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
