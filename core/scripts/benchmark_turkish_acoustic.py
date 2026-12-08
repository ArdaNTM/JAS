"""Device-free Turkish acoustic wake/final acceptance, on an explicitly approved local Core."""
from __future__ import annotations

import argparse
from array import array
import base64
import hashlib
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing, contextmanager
import http.client
from io import BytesIO
import json
import math
import os
from pathlib import Path
import stat
from statistics import median
import sys
import time
from uuid import uuid4
import wave

from benchmark_browser_selection import BrowserSelectionError, exact_browser_selector
from benchmark_turkish_voice import BenchmarkError, LoopbackClient, edit_count, metadata, wav_metrics

_RATE = 16_000
_BLOCK = 1600
_BLOCK_MS = 100
_SPEECH = "/api/speech"
_WAKE = "Hey AURA"
_NEGATIVE = (
    "AURA",
    "Dün abimle AURA hakkında konuştum.",
    "Bu sıradan bir Türkçe örnek cümledir.",
)
_POSITIVE = (
    "Mavi bir ev göster.",
    "Sohbeti açar mısın?",
)

_LIVE_POSITIVE = (
    "Bir yaz akşamını tek cümleyle anlat.",
    "Mavi rengi bir cümleyle tarif eder misin?",
)
_EVENT_LINE_MAX = 16_002_000
_OWNER_CLIP_IDS = ("uyandir", "yalniz-ad", "ad-gecen-sohbet", "ortam", "istek-bir", "istek-iki")
_MAX_CLIP_DURATION_SECONDS = 5
_MAX_CLIP_BYTES = 48_000 * 2 * _MAX_CLIP_DURATION_SECONDS + 4_096



def _require_profile(client, *, live_reply: bool = False) -> None:
    health = client.reply(f"{_SPEECH}/health")
    asr = health.get("sherpa_onnx", {})
    if not isinstance(asr, dict) or not (
        health.get("full_duplex_available") is True
        and health.get("local_turkish_voice_profile") == "antalia"
        and asr.get("enabled") is True
        and asr.get("available") is True
        and asr.get("asr_profile") == "nemotron-tr"
        and asr.get("asr_language") == "tr-TR"
        and asr.get("wake_phrase") == _WAKE
        and asr.get("sample_rate") == _RATE
        and asr.get("pcm_chunk_ms") == _BLOCK_MS
    ):
        raise BenchmarkError(
            "İncelenip onaylanmış yerel Türkçe akış ve doğrulanmış Antalia gerekir. "
            "Hazır değilse hiçbir ses isteği veya oturum gönderilmez."
        )

    if live_reply and health.get("local_acoustic_conversation_available") is not True:
        raise BenchmarkError("Yerel akustik sohbet açık değil; canlı yanıt ölçülmedi.")


def _resampled_fixture(payload: dict) -> tuple[list[str], int]:
    encoded, _, duration_ms = wav_metrics(payload)
    if duration_ms > 5_000:
        raise BenchmarkError("Sabit yapay örnek beş saniyeden uzun; uyandırma ölçümü yapılmadı.")
    with wave.open(BytesIO(base64.b64decode(encoded, validate=True)), "rb") as wav:
        rate = wav.getframerate()
        pcm = array("h", wav.readframes(wav.getnframes()))
    if sys.byteorder == "big":
        pcm.byteswap()
    pcm_length = round(len(pcm) * _RATE / rate)
    values = array("f")
    for i in range(pcm_length):
        index, fraction = divmod(i * rate, _RATE)
        index = min(index, len(pcm) - 1)
        next_index = min(index + 1, len(pcm) - 1)
        values.append((pcm[index] + (pcm[next_index] - pcm[index]) * fraction / _RATE) / 32768.0)
    content_blocks = math.ceil(len(values) / _BLOCK)
    quiet_blocks = 5 if pcm_length <= 18 * _BLOCK else 7
    values.extend([0.0] * ((content_blocks + quiet_blocks) * _BLOCK - len(values)))
    if sys.byteorder == "big":
        values.byteswap()
    return [
        base64.b64encode(values[start:start + _BLOCK].tobytes()).decode("ascii")
        for start in range(0, len(values), _BLOCK)
    ], content_blocks


def _read_owner_clip(path: Path) -> bytes:
    # Selected files are static local inputs, never directories, devices or
    # streams. Bound reads even if a file changes after the initial check.
    before = path.lstat()
    if not stat.S_ISREG(before.st_mode) or not 1 <= before.st_size <= _MAX_CLIP_BYTES:
        raise BenchmarkError("Ölçüm için normal ve en fazla beş saniyelik bir WAV dosyası seç.")
    fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) |
                        getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_BINARY", 0))
    with os.fdopen(fd, "rb") as source:
        after = os.fstat(source.fileno())
        if not stat.S_ISREG(after.st_mode) or not os.path.samestat(before, after):
            raise BenchmarkError("Seçilen WAV dosyası açılırken değişti.")
        data = source.read(_MAX_CLIP_BYTES + 1)
    if len(data) != after.st_size or data[:4] != b"RIFF" or len(data) < 44 or data[8:12] != b"WAVE":
        raise BenchmarkError("Seçilen dosya geçerli bir WAV değil.")
    if len(data) > _MAX_CLIP_BYTES or int.from_bytes(data[4:8], "little") + 8 != len(data):
        raise BenchmarkError("Seçilen WAV boyutu bildirilen uzunluktan farklı.")
    return data


def prepare_owner_clips(choices: list[str], *, live_reply: bool) -> dict[str, tuple[list[str], int]]:
    """Read each specifically approved WAV once; keep content off stdout/disk.

    The caller attests that the source is permitted. This checks format and
    distinct audio, not who spoke, the license, speech endings, or consent.
    """
    sources: dict[str, Path] = {}
    for value in choices:
        id_, separator, path = value.partition("=")
        if not separator or id_ not in _OWNER_CLIP_IDS or id_ in sources or not path.strip() or "\0" in path:
            raise BenchmarkError("Altı ölçüm kaydını, her örnek kimliği için bir dosya olacak şekilde seç.")
        sources[id_] = Path(path)
    if tuple(sorted(sources)) != tuple(sorted(_OWNER_CLIP_IDS)):
        raise BenchmarkError("Altı sabit örneğin WAV dosyalarının hepsi seçilmeli.")
    result = {}
    fingerprints = set()
    captions = (_WAKE, *_NEGATIVE, *(_LIVE_POSITIVE if live_reply else _POSITIVE))
    for id_, caption in zip(_OWNER_CLIP_IDS, captions, strict=True):
        try:
            raw = _read_owner_clip(sources[id_])
            with wave.open(BytesIO(raw), "rb") as wav:
                if (wav.getnchannels() != 1 or wav.getsampwidth() != 2
                        or not 16_000 <= wav.getframerate() <= 48_000
                        or not 0 < wav.getnframes() <= wav.getframerate() * _MAX_CLIP_DURATION_SECONDS):
                    raise BenchmarkError("16-bit, 16–48 kHz, tek kanallı PCM WAV gerekir.")
                payload = wav.readframes(wav.getnframes())
                if len(payload) != wav.getnframes() * 2:
                    raise BenchmarkError("WAV örnek sayısı bildirilen uzunluktan farklı.")
                digest = hashlib.sha256(wav.getframerate().to_bytes(4, "little") + payload).digest()
            if digest in fingerprints:
                raise BenchmarkError("Her örnek için ayrı bir ses kaydı seç.")
            fingerprints.add(digest)
            result[caption] = _resampled_fixture({"mime_type": "audio/wav",
                "audio_base64": base64.b64encode(raw).decode("ascii")})
        except (OSError, EOFError, ValueError, wave.Error):
            # Do not echo approved paths/audio or operating-system diagnostics.
            raise BenchmarkError("Seçilen WAV dosyası okunamadı veya ölçüme uygun değil.") from None
    return result


def _segment(client, session: str, fixture: tuple[list[str], int], *, pace: bool,
             confirmed_acoustic: bool = False) -> dict:
    blocks, content_blocks = fixture
    started = time.monotonic()
    tail_started = None
    wake_ack = None
    wake_on_block = None
    interim_transcript = False
    rtts = []
    late_blocks = 0
    final = {}
    waiting_until = started
    for i, block in enumerate(blocks):
        if pace:
            # Never accelerate a delayed block to catch up with the live clock.
            time.sleep(max(0.0, waiting_until - time.monotonic()))
        sent = time.monotonic()
        if pace and sent - waiting_until > 0.02:
            late_blocks += 1
        if pace:
            waiting_until = sent + _BLOCK_MS / 1000
        if i == content_blocks:
            tail_started = sent
        end = i == len(blocks) - 1
        result = client.reply(f"{_SPEECH}/sessions/pcm", {
            "session_id": session, "pcm_base64": block, "end": end,
            **({"confirmed": True} if confirmed_acoustic else {}),
        })
        received = time.monotonic()
        if result.get("session_id") != session or result.get("complete") is not end:
            raise BenchmarkError("Yerel PCM yanıtı yanlış oturuma veya sınıra ait.")
        if not isinstance(result.get("transcript"), str) or len(result["transcript"]) > 8_000:
            raise BenchmarkError("Yerel PCM metni geçersiz.")
        rtts.append((received - sent) * 1000)
        if result.get("wake_detected") is True and wake_ack is None:
            wake_ack = (received - started) * 1000
            wake_on_block = i + 1
        if not end and result["transcript"]:
            interim_transcript = True
        if end:
            final = result
    assert tail_started is not None
    return {
        "wake_ack_ms_from_segment_send": round(wake_ack, 1) if wake_ack is not None else None,
        "wake_ack_on_input_block": wake_on_block,
        "first_tail_block_to_final_ms": round((received - tail_started) * 1000, 1),
        "final_pcm_http_ms": round(rtts[-1], 1),
        "pcm_http_p95_ms": round(sorted(rtts)[math.ceil(len(rtts) * .95) - 1], 1),
        "paced_late_blocks": late_blocks if pace else None,
        "interim_transcript_exposed": interim_transcript,
        "final": final["transcript"].strip(),
        "armed_at_end": final.get("listening") is True,
    }


@contextmanager
def _opened_session(client, *, live_reply: bool = False):
    session = str(uuid4())
    path = f"{_SPEECH}/sessions"
    began = time.monotonic()
    start = client.reply(path, {"session_id": session, "confirmed": True,
                                **({"acoustic_chat": True} if live_reply else {})})
    try:
        if (start.get("session_id") != session or start.get("state") != "listening"
            or (live_reply and start.get("acoustic_chat") is not True)):
            raise BenchmarkError("Yerel test oturumu doğrulanamadı.")
        open_ms = round((time.monotonic() - began) * 1000, 1)
        yield session, open_ms
    finally:
        try:
            closed = client.reply(f"{path}/{session}", method="DELETE")
        except BenchmarkError:
            raise BenchmarkError("Yerel test oturumu kapatılamadı.") from None
        if closed.get("session_id") != session or closed.get("state") != "idle":
            raise BenchmarkError("Yerel test oturumunun kapandığı doğrulanamadı.")


def _read_correlated_audio(source, session_id: str, speech_id: str, *, deadline: float) -> tuple[dict, float]:
    total = 0
    for _ in range(256):
        if time.monotonic() >= deadline:
            break
        line = source.readline(_EVENT_LINE_MAX + 1)
        if not line:
            break
        total += len(line)
        if len(line) > _EVENT_LINE_MAX or total > 2 * _EVENT_LINE_MAX:
            raise BenchmarkError("Yerel ses olay akışı boyut sınırını aştı.")
        if not line.startswith(b"data: "):
            continue
        entry = json.loads(line[6:])
        if not isinstance(entry, dict) or entry.get("event") != "SpeechAudioReady":
            continue
        data = entry.get("data")
        if isinstance(data, dict) and data.get("session_id") == session_id and data.get("speech_request_id") == speech_id:
            return data, time.monotonic()
    raise BenchmarkError("Bu ölçümün doğrulanmış yerel ses olayı bulunamadı.")


def _live_reply(client, source, session_id: str, text: str, final_at: float, select) -> dict:
    begin = time.monotonic()
    first_text_at = None
    content = ""
    audio_job = None

    def start_audio(pool, candidate: str):
        speech_id = str(uuid4())
        submitted = time.monotonic()
        # Browser behavior: the first complete clause reserves synthesis.
        # Neither the POST acknowledgment nor the SSE WAV may delay reading
        # subsequent NDJSON. The same explicitly selected session owns both.
        synthesis = pool.submit(client.reply, f"{_SPEECH}/sessions/speak", {
            "session_id": session_id, "speech_request_id": speech_id,
            "text": candidate, "confirmed": True,
        })
        audio = pool.submit(_read_correlated_audio, source, session_id, speech_id,
                            deadline=submitted + client.timeout)
        return speech_id, submitted, synthesis, audio

    with ThreadPoolExecutor(2) as pool:
        with closing(client.deltas(text, live_voice=True)) as stream:
            for delta in stream:
                if first_text_at is None and delta.strip():
                    first_text_at = time.monotonic()
                content += delta
                if len(content) > 24_000:
                    raise BenchmarkError("Canlı yanıt metni boyut sınırını aştı.")
                if audio_job is None and first_text_at is not None and (candidate := select(content)):
                    audio_job = start_audio(pool, candidate)
        ndjson_done_at = time.monotonic()
        if audio_job is None and first_text_at is not None and (candidate := select(content, done=True)):
            audio_job = start_audio(pool, candidate)
        if audio_job is None:
            raise BenchmarkError("Yeterli söylenebilir yanıt oluşmadı.")
        speech_id, submitted, synthesis, audio = audio_job
        event, received_at = audio.result()
        ack = synthesis.result()
    if ack.get("session_id") != session_id or ack.get("speech_request_id") != speech_id:
        raise BenchmarkError("Yerel ses yanıt kimliği doğrulanamadı.")
    _, wav_onset, duration = wav_metrics(event)
    return {
        "first_text_ms": round((first_text_at - begin) * 1000, 1),
        "first_speech_submit_ms": round((submitted - begin) * 1000, 1),
        "speech_submit_to_wav_received_ms": round((received_at - submitted) * 1000, 1),
        "final_pcm_to_wav_received_ms": round((received_at - final_at) * 1000, 1),
        "wav_signal_onset_ms": round(wav_onset, 1),
        "wav_duration_ms": round(duration, 1),
        "speech_dispatched_before_ndjson_done": submitted < ndjson_done_at,
        "wav_received_before_ndjson_done": received_at < ndjson_done_at,
        "ndjson_completion_observed_ms": round((ndjson_done_at - begin) * 1000, 1),
    }


def _row(client, fixture, expected, wake, *, pace, live_reply=False, select=None):
    with _opened_session(client, live_reply=live_reply and expected is not None) as (session, open_ms):
        authorized_acoustic = live_reply and expected is not None
        first = _segment(client, session, wake if expected else fixture, pace=pace,
                         confirmed_acoustic=authorized_acoustic)
        first_final = first.pop("final")
        expected_wake = expected is not None
        wake_observed = first["wake_ack_ms_from_segment_send"] is not None
        row = {
            "expected_wake": expected_wake, "first_stage": first,
            "session_start_ms": open_ms, "failures": [],
        }
        failures = row["failures"]
        if first["interim_transcript_exposed"] or first_final:
            failures.append("transcript_before_command")
        if expected_wake and not (wake_observed and first["armed_at_end"]):
            failures.append("wake_missing_or_not_armed")
        elif not expected_wake and (wake_observed or first["armed_at_end"]):
            failures.append("false_wake")
        if expected is not None and not failures:
            command = _segment(client, session, fixture, pace=pace, confirmed_acoustic=authorized_acoustic)
            final_at = time.monotonic()
            text = command.pop("final")
            words = edit_count(expected, text)
            row["command_stage"] = command
            row["word_edits"], row["reference_word_count"] = words
            if command["interim_transcript_exposed"]:
                failures.append("partial_command_exposed")
            if not text:
                failures.append("missing_final_command")
            elif words[0] / words[1] > .25:
                failures.append("command_word_error_above_25_percent")
            if live_reply and not failures:
                try:
                    with client.open("/api/events/stream") as source:
                        if "text/event-stream" not in source.getheader("Content-Type", ""):
                            raise BenchmarkError("Yerel ses olay akışı hazır değil.")
                        row["live_request_attempted"] = True
                        timing = _live_reply(client, source, session, text, final_at, select)
                except (BenchmarkError, OSError, ValueError, wave.Error, http.client.HTTPException):
                    # Never display a model reply, audio, transcript or stale event.
                    failures.append("live_reply_or_correlated_wav_failed")
                else:
                    timing["command_tail_to_wav_received_ms"] = round(
                        command["first_tail_block_to_final_ms"] + timing["final_pcm_to_wav_received_ms"], 1,
                    )
                    row["reply_stage"] = timing
        return row


def run(client, repeats: int, *, pace: bool = True, live_reply: bool = False, select=None,
        owner_clip_paths: list[str] | None = None) -> dict:
    if live_reply and select is None:
        with exact_browser_selector(native_live_brief=True) as shared_select:
            return run(client, repeats, pace=pace, live_reply=True, select=shared_select,
                       owner_clip_paths=owner_clip_paths)
    _require_profile(client, live_reply=live_reply)
    positives = _LIVE_POSITIVE if live_reply else _POSITIVE
    phrases = (_WAKE, *_NEGATIVE, *positives)
    # Obtain an isolated session *before* fixture synthesis. If another
    # capture is active, never use its provider queue and never close it.
    fixture_preparation_session_ms = None
    if owner_clip_paths is None:
        with _opened_session(client) as (_, fixture_preparation_session_ms):
            encoded = {phrase: _resampled_fixture(client.reply(f"{_SPEECH}/synthesize", {"text": phrase}))
                       for phrase in phrases}
    else:
        encoded = prepare_owner_clips(owner_clip_paths, live_reply=live_reply)
    rows = []
    for pass_number in range(1, repeats + 1):
        for i, phrase in enumerate((*_NEGATIVE, *positives), start=1):
            row = _row(client, encoded[phrase], phrase if phrase in positives else None, encoded[_WAKE],
                       pace=pace, live_reply=live_reply, select=select)
            rows.append({"fixture_id": i, **({"pass": pass_number} if live_reply else {}), **row})
    good_positives = [row for row in rows if row["expected_wake"] and not row["failures"]]

    def metrics(values: list[float]):
        if not values:
            return None
        return {"p50": median(values), "p95_nearest_rank": sorted(values)[math.ceil(len(values) * .95) - 1]}

    return {
        "schema_version": 4 if owner_clip_paths is not None else (3 if live_reply else 1),
        "machine": metadata(), "paced_by_100ms_input_clock": pace, "profile": "nemotron-tr",
        "fixture_type": ("explicit_owner_selected_wav_files"
                         if owner_clip_paths is not None else "fixed_synthetic_antalia_only"),
        **({"speaker_identity_verified": False, "actual_utterance_offset_measured": False,
            "timing_reference": "first_padded_tail_block_after_complete_file_input",
            "source_clips_reported_or_persisted_by_harness": False,
            "local_core_replay_not_live_microphone": True} if owner_clip_paths is not None else {}),
        "fixture_preparation_session_ms": fixture_preparation_session_ms,
        "speaker_first_audible_measured": False, "microphone_opened": False,
        "llm_called": any("reply_stage" in row for row in rows),
        **({
            "model_residency_verified": False,
            "speech_segment_policy": "production_browser_selector_v2",
            "local_selector_roundtrip_included": True,
            "reply_and_audio_receive_concurrent": True,
            "llm_request_attempted": any(row.get("live_request_attempted", False) for row in rows),
            "first_trial_tail_to_wav_received_ms": next((
                row["reply_stage"]["command_tail_to_wav_received_ms"] for row in rows
                if row["pass"] == 1 and row["fixture_id"] == 4 and "reply_stage" in row
            ), None),
            "later_trials_tail_to_wav_received_ms": metrics([
                row["reply_stage"]["command_tail_to_wav_received_ms"] for row in rows
                if (row["pass"], row["fixture_id"]) != (1, 4) and "reply_stage" in row
            ]),
        } if live_reply else {}),
        "false_wake_count": sum("false_wake" in row["failures"] for row in rows),
        "wake_miss_count": sum("wake_missing_or_not_armed" in row["failures"] for row in rows),
        "failed_trials": sum(bool(row["failures"]) for row in rows),
        "wake_ack_ms_from_send": metrics([
            row["first_stage"]["wake_ack_ms_from_segment_send"] for row in good_positives]),
        "command_first_tail_block_to_final_ms": metrics([
            row["command_stage"]["first_tail_block_to_final_ms"] for row in good_positives]),
        "trials": rows,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", help="Ör. http://127.0.0.1:18132")
    parser.add_argument("--repeats", type=int, default=3, choices=range(1, 6), metavar="1..5")
    parser.add_argument("--after-approved-runtime-review", action="store_true",
                        help="Yalnız bağımsız çalışma zamanı ve ağ incelemesi tamamlandıktan sonra.")
    parser.add_argument("--live-reply", action="store_true",
                        help="Uyandırma ve tanımadan ilk doğrulanmış WAV teslimine kadar ölç.")
    parser.add_argument("--onayli-ses", action="append", metavar="KIMLIK=DOSYA",
                        help="İsteğe bağlı: yalnız dinletme izni olan yerel dosyalar. Altısının da yolunu ayrı ayrı ver: "
                             + ", ".join(_OWNER_CLIP_IDS))
    parser.add_argument("--seslerin-kullanimini-onayliyorum", action="store_true",
                        help="Yalnız bu altı kayıt için: sesleri yerel AURA'ya tanıma amacıyla dinlet.")
    parser.add_argument("--ornek-cumleleri-goster", action="store_true",
                        help="Kayıt kimliklerini ve sabit Türkçe örnek cümleleri göster; AURA'ya bağlanmaz.")
    args = parser.parse_args()
    if args.ornek_cumleleri_goster:
        print(json.dumps(dict(zip(_OWNER_CLIP_IDS,
            (_WAKE, *_NEGATIVE, *(_LIVE_POSITIVE if args.live_reply else _POSITIVE)), strict=True)),
            ensure_ascii=False, indent=2))
        return 0
    if bool(args.onayli_ses) != args.seslerin_kullanimini_onayliyorum:
        parser.error("Seçilen WAV kayıtları için ayrı kullanım onayı gerekir; hiçbir kayıt açılmadı.")
    if not args.base:
        parser.error("Yerel AURA adresini --base ile ver.")
    if not args.after_approved_runtime_review:
        parser.error("Önce bağımsız çalışma zamanı ve ağ güvenliği incelemesi gerekli; hiçbir istek yapılmadı.")
    try:
        http = LoopbackClient(args.base, os.environ.get("AURA_API_BEARER_TOKEN", ""), timeout=20)
        report = run(http, args.repeats, live_reply=args.live_reply, owner_clip_paths=args.onayli_ses)
    except (BenchmarkError, BrowserSelectionError, OSError, ValueError, wave.Error, http.client.HTTPException) as exc:
        # Never echo third-party exceptions or audio/text content.
        print(str(exc) if isinstance(exc, (BenchmarkError, BrowserSelectionError)) else "Yerel akustik ölçüm tamamlanamadı.", file=sys.stderr)
        return 2
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 1 if report["failed_trials"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
