"""Device-free benchmark of the local Turkish voice HTTP chain; outputs only metrics."""
from __future__ import annotations

import argparse
from array import array
import base64
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager, nullcontext
import http.client
from io import BytesIO
import json
import math
import os
from pathlib import Path
import platform
import re
from statistics import median
import sys
import time
from urllib.parse import urlsplit
import wave

from benchmark_browser_selection import BrowserSelectionError, exact_browser_selector

_FIXTURES = (
    "Merhaba. Bana bir cümleyle ne yapabildiğini söyle.",
    "Mavi bir evi iki kısa cümleyle tarif eder misin?",
    "Bir kitabı bitirdim. Bana kısa bir kutlama cümlesi söyle.",
)
_MAX_JSON = 16_100_000
_ARTICULATION = re.compile(r"[A-Za-zÇĞİÖŞÜçğıöşü]")
_SENTENCE = re.compile(r"^(.{12,240}?[.!?…])(?:\s|$)", re.S)


class BenchmarkError(Exception):
    pass


class LoopbackClient:
    def __init__(self, base: str, bearer: str, timeout: int):
        url = urlsplit(base)
        if (url.scheme != "http" or url.hostname not in {"127.0.0.1", "::1"}
                or url.path not in ("", "/") or url.query or url.fragment or url.username or url.password):
            raise BenchmarkError("Yalnız doğrudan sayısal loopback HTTP adresi kabul edilir.")
        if len(bearer) < 20 or not bearer.isascii() or any(ch.isspace() for ch in bearer):
            raise BenchmarkError("Yerel API erişim anahtarı ortam değişkeninde geçerli değil.")
        self.host = url.hostname
        self.port = url.port or 80
        self.timeout = timeout
        self.headers = {"Authorization": f"Bearer {bearer}", "Content-Type": "application/json"}

    @contextmanager
    def open(self, path: str, payload: dict | None = None, *, method: str | None = None,
             committed_voice: bool = False):
        headers = ({**self.headers, "X-AURA-Voice-Terminal": "1"}
                   if committed_voice and path == "/api/assistant/respond/stream" else self.headers)
        connection = http.client.HTTPConnection(self.host, self.port, timeout=self.timeout)
        try:
            connection.request(method or ("GET" if payload is None else "POST"), path,
                               None if payload is None else json.dumps(payload).encode(),
                               headers=headers)
            with connection.getresponse() as resp:
                if resp.status != 200:  # no redirection or remote proxy fallback
                    raise BenchmarkError(f"{path}: HTTP {resp.status}")
                yield resp
        finally:
            connection.close()

    def reply(self, path: str, payload: dict | None = None, *, method: str | None = None) -> dict:
        with self.open(path, payload, method=method) as resp:
            body = resp.read(_MAX_JSON + 1)
        if len(body) > _MAX_JSON:
            raise BenchmarkError("Yerel JSON yanıtı boyut sınırını aştı.")
        try:
            result = json.loads(body)
        except (ValueError, UnicodeError) as exc:
            raise BenchmarkError(f"{path}: geçersiz JSON.") from exc
        if not isinstance(result, dict):
            raise BenchmarkError(f"{path}: geçersiz JSON nesnesi.")
        return result

    def deltas(self, text: str, *, live_voice: bool):
        with self.open("/api/assistant/respond/stream", {
            "message": text, "history": [], "conversation_only": True,
            **({"live_voice": True} if live_voice else {}),
        }, committed_voice=live_voice) as resp:
            if "application/x-ndjson" not in resp.getheader("Content-Type", ""):
                raise BenchmarkError("Yerel sohbet NDJSON dönmedi.")
            deadline = time.monotonic() + self.timeout
            terminal = None
            eof = False
            total = 0
            for _ in range(10_000):
                if time.monotonic() >= deadline:
                    raise BenchmarkError("Yerel sohbet akış süresi aşıldı.")
                line = resp.readline(65_537)
                if not line:
                    eof = True
                    break
                if len(line) > 65_536:
                    raise BenchmarkError("Yerel akış satırı boyut sınırını aştı.")
                if not line.strip():
                    continue
                entry = json.loads(line)
                if not isinstance(entry, dict) or entry.get("error") or terminal is not None:
                    raise BenchmarkError("Yerel sohbet akışı başarısız.")
                done = entry.get("done", False)
                delta = entry.get("delta", "")
                reason = entry.get("finish_reason", "stop")
                if type(done) is not bool or not isinstance(delta, str) or (
                    "finish_reason" in entry and (not done or not isinstance(reason, str))
                ):
                    raise BenchmarkError("Yerel sohbet akışı geçersiz.")
                if live_voice and "voice_terminal" in entry:
                    if (type(entry["voice_terminal"]) is not int or entry["voice_terminal"] != 1
                            or set(entry) != {"done", "finish_reason", "model", "voice_terminal"}
                            or not done or reason not in ("stop", "length") or not total
                            or not isinstance(entry["model"], str) or not entry["model"].strip()
                            or not line.endswith(b"\n")):
                        raise BenchmarkError("Yerel sesli model akışı geçersiz.")
                    if reason == "length":
                        raise BenchmarkError("Token sınırında kalan tur tam yanıt ölçümü sayılmaz.")
                    return
                if delta:
                    total += len(delta)
                    if total > 24_000:
                        raise BenchmarkError("Yerel sohbet yanıtı boyut sınırını aştı.")
                    yield delta
                if done:
                    terminal = reason
            if not eof or terminal is None or total == 0:
                raise BenchmarkError("Yerel sohbet akışı tamamlanmadı.")
            if terminal == "length":
                raise BenchmarkError("Token sınırında kalan tur tam yanıt ölçümü sayılmaz.")


def wav_metrics(payload: dict) -> tuple[str, float, float]:
    encoded = payload.get("audio_base64")
    if payload.get("mime_type") != "audio/wav" or not isinstance(encoded, str) or len(encoded) > 16_000_000:
        raise BenchmarkError("Yerel Antalia geçerli WAV dönmedi.")
    with wave.open(BytesIO(base64.b64decode(encoded, validate=True)), "rb") as wav:
        rate = wav.getframerate()
        if wav.getnchannels() != 1 or wav.getsampwidth() != 2 or not (16_000 <= rate <= 48_000):
            raise BenchmarkError("16-bit mono PCM WAV bekleniyor.")
        size = wav.getnframes()
        if not (0 < size <= rate * 30):
            raise BenchmarkError("WAV süresi sınır dışında.")
        frames = wav.readframes(size)
    if len(frames) != size * 2:
        raise BenchmarkError("WAV örnek sayısı bildirilen uzunluktan farklı.")
    pcm = array("h", frames)
    if sys.byteorder == "big":
        pcm.byteswap()
    period = rate // 100
    threshold = 330  # ~1% peak; first of two consecutive active 10 ms RMS windows
    previous = None
    for start in range(0, len(pcm) - period + 1, period):
        samples = pcm[start:start + period]
        active = sum(sample * sample for sample in samples) >= period * threshold**2
        if active and previous is not None:
            return encoded, 1000 * previous / rate, 1000 * size / rate
        previous = start if active else None
    raise BenchmarkError("WAV içinde doğrulanabilir ses başlangıcı yok.")


def first_speakable(text: str, *, done: bool = False) -> str:
    # Benchmark boundary only; separate from the real browser playback scheduler.
    text = re.sub(r"https?://\S+|[\x60*_#]", "", text).strip()
    sentence = _SENTENCE.match(text)
    if sentence:
        candidate = sentence[1]
    elif len(text) >= 240 or done:
        candidate = text[:240].rsplit(" ", 1)[0] if len(text) > 240 and " " in text[:240] else text[:240]
    else:
        return ""
    if done:
        return candidate if any(character.isalnum() for character in candidate) else ""
    return candidate if len(_ARTICULATION.findall(candidate)) >= 8 else ""


def _words(text: str) -> list[str]:
    return re.findall(r"[^\W_]+", text.translate(str.maketrans("Iİ", "ıi")).casefold())


def edit_count(expected: str, observed: str) -> tuple[int, int]:
    words = _words(expected)
    row = list(range(len(words) + 1))
    for j, other in enumerate(_words(observed)[:256], 1):
        next_row = [j]
        for i, word in enumerate(words, 1):
            next_row.append(min(row[i] + 1, next_row[-1] + 1, row[i - 1] + (word != other)))
        row = next_row
    return row[-1], len(words)


def metadata() -> dict:
    memory = None
    try:
        memory = os.sysconf("SC_PHYS_PAGES") * os.sysconf("SC_PAGE_SIZE")
        limit_path = Path("/sys/fs/cgroup/memory.max")
        if limit_path.is_file():
            limit = limit_path.read_text(encoding="ascii").strip()
            if limit.isdecimal():
                memory = min(memory, int(limit))
    except (OSError, ValueError, AttributeError):
        pass
    return {
        "os": platform.system(), "arch": platform.machine(), "logical_cpu_visible": os.cpu_count(),
        "memory_ceiling_mib_detected": memory // (1024 * 1024) if memory else None,
    }


def run(client: LoopbackClient, count: int, endpoint_budget_ms: int, runtime_label: str, *, live_voice: bool = True, select=None) -> dict:
    health = client.reply("/api/speech/health")
    if (health.get("local_turkish_voice_profile") != "antalia"
            or health.get("local_assistant_stream_configured") is not True):
        raise BenchmarkError("Yapılandırılmış yerel Ollama ve doğrulanmış Antalia kadın sesi gerekli; başka sese geçilmedi.")
    # Synthetic fixed fixtures ensure no microphone, chosen local file, or private speech
    # ever enters the harness. TTS is necessarily warm by the time trials begin.
    fixtures = [wav_metrics(client.reply("/api/speech/synthesize", {"text": sentence}))[0]
                for sentence in _FIXTURES]
    rows = []
    select_segment = select or first_speakable
    errors = 0
    now = time.perf_counter

    def tts(piece: str) -> tuple[float, float, float]:
        start = now()
        response = client.reply("/api/speech/synthesize", {"text": piece})
        ready = now()
        _, onset, _ = wav_metrics(response)
        return start, ready, onset

    with ThreadPoolExecutor(max_workers=1) as pool:
        for i in range(count):
            fixture_id = i % len(fixtures)
            row = {"fixture_id": fixture_id + 1}
            stage = "stt"
            try:
                start = now()
                result = client.reply("/api/speech/transcribe", {
                    "language": "tr", "mime_type": "audio/wav", "benchmark_local_only": True,
                    "audio_base64": fixtures[fixture_id],
                })
                after_stt = now()
                row["stt_http_ms"] = round((after_stt - start) * 1000, 1)
                transcript = result.get("text", "")
                if not isinstance(transcript, str) or not transcript.strip() or len(transcript) > 1_000:
                    raise BenchmarkError("Türkçe ses tanıma anlamlı bir örnek döndürmedi.")
                edits, words = edit_count(_FIXTURES[fixture_id], transcript)
                row["stt_word_edits"] = edits
                row["fixture_word_count"] = words
                if edits / words > 0.6:
                    raise BenchmarkError("Tanıma örneği çok farklı; yanlış metin sohbet modeline gönderilmedi.")
                stage = "llm"
                async_audio = None
                text = ""
                try:
                    for part in client.deltas(transcript, live_voice=live_voice):
                        if not text:
                            row["llm_first_text_ms"] = round((now() - after_stt) * 1000, 1)
                        text += part
                        if len(text) > 24_000:
                            raise BenchmarkError("Yerel sohbet yanıtı boyut sınırını aştı.")
                        piece = select_segment(text) if async_audio is None else ""
                        if piece:
                            row["llm_first_speakable_ms"] = round((now() - after_stt) * 1000, 1)
                            async_audio = pool.submit(tts, piece)
                    model_done = now()
                    row["llm_done_ms"] = round((model_done - after_stt) * 1000, 1)
                    if async_audio is None:
                        piece = select_segment(text, done=True)
                        if not piece:
                            raise BenchmarkError("Yerel sohbet seslendirilebilir bir yanıt üretmedi.")
                        row["llm_first_speakable_ms"] = row["llm_done_ms"]
                        async_audio = pool.submit(tts, piece)
                    stage = "tts"
                    tts_start, wav_ready, signal_onset = async_audio.result(timeout=client.timeout + 1)
                finally:
                    if async_audio is not None:
                        # Reclaim the bounded stage before starting another trial, even for bad streams.
                        try:
                            async_audio.result(timeout=client.timeout + 1)
                        except Exception:
                            pass
                row.update(
                    tts_http_wav_ready_ms=round((wav_ready - tts_start) * 1000, 1),
                    wav_signal_onset_ms=round(signal_onset, 1),
                    post_clip_to_wav_ready_ms=round((wav_ready - start) * 1000, 1),
                    modeled_first_signal_ms=round(endpoint_budget_ms + (wav_ready - start) * 1000 + signal_onset, 1),
                    early_tts=tts_start < model_done,
                )
            except (BenchmarkError, OSError, ValueError, wave.Error, TimeoutError, http.client.HTTPException):
                errors += 1
                row["failed_stage"] = stage
            rows.append(row)

    warm = [row for row in rows[1:] if "failed_stage" not in row]
    metrics = {}
    if warm:
        for key in ("stt_http_ms", "llm_first_text_ms", "llm_first_speakable_ms", "llm_done_ms",
                    "tts_http_wav_ready_ms", "wav_signal_onset_ms", "post_clip_to_wav_ready_ms",
                    "modeled_first_signal_ms"):
            values = sorted(row[key] for row in warm)
            metrics[key] = {"p50": median(values), "p95_nearest_rank": values[math.ceil(0.95 * len(values)) - 1]}
    return {
        "schema_version": 1, "runtime_label_user_declared": runtime_label, "machine": metadata(),
        "speech_segment_policy": ("production_browser_selector_v2" if live_voice
                                  else "production_browser_selector_v1") if select else "compatibility_heuristic",
        "local_selector_roundtrip_included": select is not None,
        "conversation_prompt_profile": "compact_live_voice" if live_voice else "standard",
        "profile": "antalia", "fixture_type": "synthetic_fixed_antalia",
        "capture_end_budget_modeled_ms": endpoint_budget_ms,
        "speaker_first_audible_measured": False, "cold_boot_measured": False,
        "trials": rows, "failures": errors, "warm_successes": len(warm), "warm_metrics_ms": metrics,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", required=True, help="Ör. http://127.0.0.1:18105")
    parser.add_argument("--trials", type=int, default=10, choices=range(3, 31), metavar="3..30")
    parser.add_argument("--timeout", type=int, default=30, choices=range(3, 61), metavar="3..60")
    parser.add_argument("--modeled-end-ms", type=int, choices=(500, 700, 850), default=500)
    parser.add_argument("--runtime-label", choices=("cpu", "gpu", "unknown"), default="unknown")
    parser.add_argument("--standard-conversation", action="store_true", help="Karşılaştırma için normal sohbet istemini kullan.")
    parser.add_argument("--browser-exact-segments", action="store_true",
                        help="Yerel Node ile tarayıcının gerçek ses parçası seçicisini kullan.")
    args = parser.parse_args()
    try:
        client = LoopbackClient(args.base, os.environ.get("AURA_API_BEARER_TOKEN", ""), args.timeout)
        with (exact_browser_selector(native_live_brief=not args.standard_conversation)
              if args.browser_exact_segments else nullcontext()) as select:
            report = run(client, args.trials, args.modeled_end_ms, args.runtime_label,
                         live_voice=not args.standard_conversation, select=select)
    except (BenchmarkError, BrowserSelectionError, OSError, ValueError, wave.Error, http.client.HTTPException) as exc:
        # External error text can carry paths, config, or secrets. Only local curated errors leave here.
        print(str(exc) if isinstance(exc, (BenchmarkError, BrowserSelectionError)) else "Yerel ölçüm hazırlanamadı.", file=sys.stderr)
        return 2
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 1 if report["failures"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
