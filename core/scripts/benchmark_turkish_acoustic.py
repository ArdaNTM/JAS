"""Device-free Turkish acoustic wake/final acceptance, on an explicitly approved local Core."""
from __future__ import annotations

import argparse
from array import array
import base64
from contextlib import contextmanager
import http.client
from io import BytesIO
import json
import math
import os
from statistics import median
import sys
import time
from uuid import uuid4
import wave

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


def _require_profile(client) -> None:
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


def _segment(client, session: str, fixture: tuple[list[str], int], *, pace: bool) -> dict:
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
def _opened_session(client):
    session = str(uuid4())
    path = f"{_SPEECH}/sessions"
    began = time.monotonic()
    start = client.reply(path, {"session_id": session, "confirmed": True})
    try:
        if start.get("session_id") != session or start.get("state") != "listening":
            raise BenchmarkError("Yerel test oturumu doğrulanamadı.")
        open_ms = round((time.monotonic() - began) * 1000, 1)
        yield session, open_ms
    finally:
        closed = client.reply(f"{path}/{session}", method="DELETE")
        if closed.get("session_id") != session or closed.get("state") != "idle":
            raise BenchmarkError("Yerel test oturumunun kapandığı doğrulanamadı.")


def _row(client, fixture, expected, wake, *, pace):
    with _opened_session(client) as (session, open_ms):
        first = _segment(client, session, wake if expected else fixture, pace=pace)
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
            command = _segment(client, session, fixture, pace=pace)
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
        return row


def run(client, repeats: int, *, pace: bool = True) -> dict:
    _require_profile(client)
    phrases = (_WAKE, *_NEGATIVE, *_POSITIVE)
    # Obtain an isolated session *before* fixture synthesis. If another
    # capture is active, never use its provider queue and never close it.
    with _opened_session(client) as (_, fixture_preparation_session_ms):
        encoded = {phrase: _resampled_fixture(client.reply(f"{_SPEECH}/synthesize", {"text": phrase}))
                   for phrase in phrases}
    rows = []
    for _ in range(repeats):
        for i, phrase in enumerate((*_NEGATIVE, *_POSITIVE), start=1):
            row = _row(client, encoded[phrase], phrase if phrase in _POSITIVE else None, encoded[_WAKE], pace=pace)
            rows.append({"fixture_id": i, **row})
    good_positives = [row for row in rows if row["expected_wake"] and not row["failures"]]

    def metrics(values: list[float]):
        if not values:
            return None
        return {"p50": median(values), "p95_nearest_rank": sorted(values)[math.ceil(len(values) * .95) - 1]}

    return {
        "schema_version": 1, "machine": metadata(), "paced_by_100ms_input_clock": pace,
        "profile": "nemotron-tr", "fixture_type": "fixed_synthetic_antalia_only",
        "fixture_preparation_session_ms": fixture_preparation_session_ms,
        "speaker_first_audible_measured": False, "microphone_opened": False, "llm_called": False,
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
    parser.add_argument("--base", required=True, help="Ör. http://127.0.0.1:18132")
    parser.add_argument("--repeats", type=int, default=3, choices=range(1, 6), metavar="1..5")
    parser.add_argument("--after-approved-runtime-review", action="store_true",
                        help="Yalnız bağımsız çalışma zamanı ve ağ incelemesi tamamlandıktan sonra.")
    args = parser.parse_args()
    if not args.after_approved_runtime_review:
        parser.error("Önce bağımsız çalışma zamanı ve ağ güvenliği incelemesi gerekli; hiçbir istek yapılmadı.")
    try:
        http = LoopbackClient(args.base, os.environ.get("AURA_API_BEARER_TOKEN", ""), timeout=20)
        report = run(http, args.repeats)
    except (BenchmarkError, OSError, ValueError, wave.Error, http.client.HTTPException) as exc:
        # Never echo third-party exceptions or audio/text content.
        print(str(exc) if isinstance(exc, BenchmarkError) else "Yerel akustik ölçüm tamamlanamadı.", file=sys.stderr)
        return 2
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 1 if report["failed_trials"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
