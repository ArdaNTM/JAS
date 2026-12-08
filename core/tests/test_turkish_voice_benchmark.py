"""Device-free real loopback HTTP contract; these fixtures are not inference timings."""
import base64
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import threading
import unittest
import wave

_SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "benchmark_turkish_voice.py"
_spec = importlib.util.spec_from_file_location("benchmark_turkish_voice", _SCRIPT)
bench = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(bench)
_TOKEN = "private-test-token-" + "0" * 24


def reply_wav(active=True):
    blob = io.BytesIO()
    with wave.open(blob, "wb") as file:
        file.setparams((1, 2, 22050, 0, "NONE", "not compressed"))
        file.writeframes(b"\0\0" * 440 + (b"\x00\x10" if active else b"\0\0") * 660)
    return {"mime_type": "audio/wav", "audio_base64": base64.b64encode(blob.getvalue()).decode()}


@contextmanager
def local_api(*, profile="antalia", bad_stt=False, bad_tts=False):
    stages = []
    synth_started = threading.Event()
    auth = []

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_GET(self):
            self.do_POST()

        def do_POST(self):
            auth.append(self.headers.get("Authorization"))
            n = int(self.headers.get("Content-Length", "0"))
            data = json.loads(self.rfile.read(n)) if n else {}
            stages.append((self.path, data))
            if self.path == "/api/speech/health":
                return self.json({"local_turkish_voice_profile": profile, "local_assistant_stream_configured": True})
            if self.path == "/api/speech/synthesize":
                is_fixture = data["text"] in bench._FIXTURES
                if not is_fixture:
                    synth_started.set()
                return self.json(reply_wav(active=is_fixture or not bad_tts))
            if self.path == "/api/speech/transcribe":
                index = sum(path.endswith("/transcribe") for path, _ in stages) - 1
                return self.json({"text": "yanlış" if bad_stt else bench._FIXTURES[index % 3]})
            if self.path == "/api/assistant/respond/stream":
                self.send_response(200)
                self.send_header("Content-Type", "application/x-ndjson")
                self.end_headers()
                self.wfile.write(b'{"status":"waiting"}\n')
                self.wfile.write('{"delta":"Elbette, buradan başlayabiliriz. "}\n'.encode())
                self.wfile.flush()
                if synth_started.wait(2):
                    self.wfile.write(b'{"delta":"Ardindan birlikte ilerleriz."}\n{"done":true}\n')
                else:
                    self.wfile.write(b'{"error":"early_tts_not_started"}\n')
                synth_started.clear()
                return
            self.send_error(404)

        def json(self, data):
            body = json.dumps(data).encode()
            self.send_response(200)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    worker = threading.Thread(target=server.serve_forever, daemon=True)
    worker.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}", stages, auth
    finally:
        server.shutdown()
        server.server_close()
        worker.join(timeout=3)


class TurkishVoiceBenchmarkTests(unittest.TestCase):
    def test_cli_measures_three_real_loopback_calls_with_early_tts(self):
        with local_api() as (base, stages, auth):
            out = subprocess.run(
                [sys.executable, str(_SCRIPT), "--base", base, "--trials", "3", "--runtime-label", "cpu"],
                env={**os.environ, "AURA_API_BEARER_TOKEN": _TOKEN}, capture_output=True, text=True, timeout=15,
            )
        self.assertEqual(out.returncode, 0, out.stderr)
        output = json.loads(out.stdout)
        self.assertFalse(output["speaker_first_audible_measured"])
        self.assertFalse(output["cold_boot_measured"])
        self.assertEqual(output["warm_successes"], 2)
        self.assertEqual(output["conversation_prompt_profile"], "compact_live_voice")
        self.assertTrue(all(row["early_tts"] for row in output["trials"]))
        self.assertTrue(all(row["modeled_first_signal_ms"] > 500 for row in output["trials"]))
        self.assertTrue(all(a == f"Bearer {_TOKEN}" for a in auth))
        self.assertNotIn(_TOKEN, out.stdout + out.stderr)
        self.assertNotIn("Elbette", out.stdout)
        self.assertNotIn("Mavi bir evi", out.stdout)
        self.assertEqual(sum(path.endswith("/synthesize") for path, _ in stages), 6)
        for path, data in stages:
            if path.endswith("/transcribe"):
                self.assertIs(data["benchmark_local_only"], True)
                self.assertEqual(data["language"], "tr")
            if path.endswith("/stream"):
                self.assertEqual(data["history"], [])
                self.assertIs(data["conversation_only"], True)
                self.assertIs(data["live_voice"], True)

    def test_control_uses_standard_conversation_without_live_flag(self):
        with local_api() as (base, stages, _):
            output = bench.run(bench.LoopbackClient(base, _TOKEN, 3), 3, 500, "cpu", live_voice=False)
        self.assertEqual(output["conversation_prompt_profile"], "standard")
        streams = [data for path, data in stages if path.endswith("/stream")]
        self.assertEqual(len(streams), 3)
        self.assertTrue(all("live_voice" not in data for data in streams))

    def test_wrong_profile_fails_before_synth_and_recognition(self):
        with local_api(profile=None) as (base, stages, _):
            with self.assertRaisesRegex(bench.BenchmarkError, "Antalia"):
                bench.run(bench.LoopbackClient(base, _TOKEN, 3), 3, 500, "unknown")
        self.assertEqual([path for path, _ in stages], ["/api/speech/health"])

    def test_misrecognized_or_silent_turn_is_not_reported_as_success(self):
        for config, failed in [({"bad_stt": True}, "stt"), ({"bad_tts": True}, "tts")]:
            with self.subTest(failed=failed), local_api(**config) as (base, stages, _):
                output = bench.run(bench.LoopbackClient(base, _TOKEN, 3), 3, 700, "unknown")
                self.assertEqual(output["warm_successes"], 0)
                self.assertEqual(output["failures"], 3)
                self.assertTrue(all(row["failed_stage"] == failed for row in output["trials"]))
                if failed == "stt":
                    self.assertFalse(any(path.endswith("/stream") for path, _ in stages))

    def test_loopback_wav_and_turkish_input_boundaries(self):
        for url in ("https://127.0.0.1", "http://localhost", "http://127.0.0.1@evil.test",
                    "http://[::1]:8000/other", "http://127.0.0.1/?x=1"):
            with self.assertRaises(bench.BenchmarkError):
                bench.LoopbackClient(url, _TOKEN, 3)
        _, onset, duration = bench.wav_metrics(reply_wav())
        self.assertAlmostEqual(onset, 20, delta=1)
        self.assertGreater(duration, onset)
        self.assertEqual(bench.edit_count("IŞIK, İstanbul", "ışık istanbul"), (0, 2))
        with self.assertRaises(bench.BenchmarkError):
            bench.wav_metrics(reply_wav(active=False))


@contextmanager
def local_terminal(*, terminal, tail=b"", hold=False):
    request_headers = []
    committed = threading.Event()
    release = threading.Event()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_POST(self):
            assert self.path == "/api/assistant/respond/stream"
            request_headers.append(self.headers.get("X-AURA-Voice-Terminal"))
            self.rfile.read(int(self.headers["Content-Length"]))
            self.send_response(200)
            self.send_header("Content-Type", "application/x-ndjson")
            self.end_headers()
            self.wfile.write(b'{"delta":"Evet."}\n')
            committed.set()
            self.wfile.write(json.dumps(terminal).encode() + b"\n" + tail)
            self.wfile.flush()
            if hold:
                release.wait(5)

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    worker = threading.Thread(target=server.serve_forever, daemon=True)
    worker.start()
    try:
        base = f"http://127.0.0.1:{server.server_port}"
        yield bench.LoopbackClient(base, _TOKEN, 2), request_headers, committed, release
    finally:
        release.set()
        server.shutdown()
        server.server_close()
        worker.join(timeout=3)


class TurkishBenchmarkTerminalTests(unittest.TestCase):
    def test_native_committed_short_answer_is_measurable_before_eof(self):
        terminal = {"done": True, "finish_reason": "stop", "model": "fixture", "voice_terminal": 1}
        with local_terminal(terminal=terminal, hold=True) as (client, headers, committed, release):
            self.assertEqual(list(client.deltas("Soru", live_voice=True)), ["Evet."])
            self.assertTrue(committed.is_set())
            self.assertFalse(release.is_set())
            self.assertEqual(headers, ["1"])

    def test_validated_limit_does_not_count_as_complete_and_forged_marker_fails(self):
        terminal = {"done": True, "finish_reason": "stop", "model": "fixture", "voice_terminal": 1}
        for change, message in (({"finish_reason": "length"}, "tam yanıt"),
                                ({"voice_terminal": True}, "geçersiz"),
                                ({"finish_reason": "load"}, "geçersiz")):
            with self.subTest(change=change), local_terminal(terminal={**terminal, **change}) as (client, *_):
                with self.assertRaisesRegex(bench.BenchmarkError, message):
                    list(client.deltas("Soru", live_voice=True))

    def test_legacy_and_written_controls_do_not_commit_just_on_done(self):
        for live in (True, False):
            with self.subTest(live=live), local_terminal(
                terminal={"done": True}, tail=b'{"delta":"Beklenmeyen."}\n',
            ) as (client, headers, *_):
                with self.assertRaisesRegex(bench.BenchmarkError, "akışı başarısız"):
                    list(client.deltas("Soru", live_voice=live))
                self.assertEqual(headers, ["1" if live else None])


if __name__ == "__main__":
    unittest.main()
