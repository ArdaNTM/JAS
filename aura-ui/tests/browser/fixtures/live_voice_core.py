"""Loopback-only Core and Ollama-wire fixtures for the real Chromium proxy test."""
from __future__ import annotations

import asyncio
import base64
from contextlib import AsyncExitStack, nullcontext
import io
import json
import os
import signal
import socket
import struct
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import wave

from fastapi import Depends, FastAPI, Request
from fastapi.responses import StreamingResponse
import uvicorn

from aura_core.application import api as application_api
from aura_core.application import installed_voice_model
from aura_core.application.api import create_api
from aura_core.application.event_bridge import EventBusLiveBridge
from aura_core.application.full_duplex_session import EventBusAudioPlayer, FullDuplexSessionManager
from aura_core.application.live_events import LiveEventBroker
from aura_core.application.speech_api import router as speech_router
from aura_core.application.ui_event_stream_api import router as event_router
from aura_core.config.backend import BackendConfig
from aura_core.config.runtime import RuntimeConfig
from aura_core.kernel.events import EventBus, KernelEvent
from aura_core.application.voice_event_wake import wake_idle_voice_bridge
from aura_core.security.http_auth import authenticated_principal
from aura_core.tts.offline_voice import OfflineVoiceConfig

MODEL = "yalniz-sentetik:latest"
DIGEST = "f1" * 32
_FIRST = "Önce bekleyen örnek."
_ROLLING_TURN = "Uzun konuşma sırasını sına."
_ROLLING_PARTS = ("İlk cümle tamamlandı.", "İkinci cümle hazırdır.", "Üçüncü cümle burada.",
                  "Dördüncü cümle bekliyor.", "Beşinci cümle oynatılır.")
_NEXT = "Şimdi diğer örnek."
_DRIFT = "Geçersiz modelle yanıt verme."
_RETRY = "Düzelince yeniden yanıtla."
_RETRY_FIRST = "Memnuniyetle yardımcı olurum."
_RETRY_TAIL = "İkinci açıklamayı da birlikte gözden geçirebiliriz."
_PARAGRAPH = "Önce kısa bir yanıt ver."
_PARAGRAPH_TAIL = "Bu koşulda farklı çalışır."
_UNCERTAINTY = "Bunu kesin biliyor musun?"
_UNCERTAINTY_FIRST = "Bilmiyorum"
_UNCERTAINTY_TAIL = "Bunu mevcut bağlamdan çıkaramam."
_GREETING = "Bugün selamlaşalım."
_GREETING_FIRST = "Günaydın"
_GREETING_TAIL = "Dün açık bıraktığımız iki konudan önce hangisine dönelim?"
_LIST = "Sırayla iki adımı söyle."
_LIST_FIRST = "Önce dosyayı aç."
_LIST_TAIL = "Sonra taslağı incele."
_DASH_LIST = "İki kısa madde ver."
_PLUS_LIST = "İki ayrı öneri ver."
_DOT_LIST = "İş sırasını noktalarla numaralandır."
_PAREN_LIST = "İş sırasını parantezle numaralandır."
_ORDERED_LISTS = {
    _LIST: ("list", "*", "*", _LIST_FIRST, _LIST_TAIL),
    _DASH_LIST: ("dash-list", "-", "-", "Önce kâğıdı katla.", "Ardından kenarları hizala."),
    _PLUS_LIST: ("plus-list", "+", "+", "Artı işaretli aracı seç.", "Sonra önizlemeyi aç."),
    _DOT_LIST: ("dot-list", "1.", "2.", "Birinci parçayı işaretle.", "İkinci parçayı incele."),
    _PAREN_LIST: ("paren-list", "1)", "2)", "Önce çizgiyi belirle.", "Sonra ölçüyü kaydet."),
}
_INLINE_EMPHASIS = "Kaç seçeneğimiz var?"
_INLINE_EMPHASIS_FIRST = "Bugün iki seçeneğimiz var."
_INLINE_EMPHASIS_TAIL = "İkisini de kısaca açıklayabilirim."
_TYPED_STREAM = "Son yanıtını bir daha söyler misin?"
_TYPED_FIRST = "Yazılı ilk bölüm."
_TYPED_LAST = " İkinci bölüm de geldi."
_EMPHATIC = "Kısa bir yanıtla devam edelim mi?"
_EMPHATIC_FIRST = "Evet!"
_EMPHATIC_TAIL = "İkinci seçeneğe birlikte bakalım."
_STANDALONE_TURNS = {
    _EMPHATIC: (_EMPHATIC_FIRST, _EMPHATIC_TAIL),
    _INLINE_EMPHASIS: (_INLINE_EMPHASIS_FIRST, _INLINE_EMPHASIS_TAIL),
    **{prompt: entry[3:] for prompt, entry in _ORDERED_LISTS.items()},
    _UNCERTAINTY: (_UNCERTAINTY_FIRST, _UNCERTAINTY_TAIL),
    _GREETING: (_GREETING_FIRST, _GREETING_TAIL),
}
_ATOMIC = "Adı neydi?"
_LIMIT_BRIEF = "Kısa yanıt uygun mu?"
_SILENT_TURN = "Boş ilk sesi sına."
_SILENT_TEXT = "İlk ses boş."
_RECOVERY_TURN = "Yeni bir soru soruyorum."
_RECOVERY_TEXT = "Yeni yanıt sağlam."
_REPLAY_ASK = "Son yanıtını tekrar et."
_REPLAY_ALIAS = _TYPED_STREAM  # The identical words still make an ordinary model request when typed.
_REPLAY_SOURCE = "Önce tasarımın iki aşamasını anlat."
_REPLAY_FIRST = "Önce taslağı seç."
_REPLAY_SECOND = "Sonra gerçekten istediğin değişikliği belirt."
_REPLAY_FOLLOW = "Şimdi sonraki adıma geç."
_REPLAY_NEXT = "Önce hangi taslağı seçtiğini söyle."
_REMOTE_CUT_TURN = "İlk klibi uzaktan kes."
_REMOTE_CUT_TEXT = "Bu ilk klip bekliyor."
_DECODE_CUT_TURN = "Çözülmekte olan klibi kes."
_DECODE_CUT_TEXT = "Bu ses verisi hazırlanıyor."
_REPLACE_TURN = "Bitmiş metni seslendirmeyi dene."
_REPLACE_FIRST = "Önce bunu söyleyeceğim."
_REPLACE_TAIL = "Bu ikinci cümleyi söylemeyeceğim."
_RETAIN_TURN = "Onaylanan ilk sesi tamamla."
_RETAIN_TEXT = "İlk ses onaylandı."
_RETAIN_TAIL = "İkinci ses de sırada."
_STALLED_CLIENT_TURN = "Yalıtılmış bekleyen istemci."
_STALLED_CLIENT_TEXT = "Teras"
_STALLED_INTERIM_TURN = "Yalıtılmış ara metin istemcisi."
_STALLED_INTERIM_TEXT = "Çatı"
_ENDPOINT_WHOLE = "Sentetik işaretin iki kısmı."
_ENDPOINT_PREFIX = "Sentetik işaretin ilk kısmı."
_ENDPOINT_WHOLE_REPLY = "İki kısım ulaştı."
_ENDPOINT_SPLIT_REPLY = "Yalnız bir kısım ulaştı."
_CUT_TURNS = {_REMOTE_CUT_TURN: ("synthesis", _REMOTE_CUT_TEXT),
              _DECODE_CUT_TURN: ("decode", _DECODE_CUT_TEXT)}





class Observation:
    def __init__(self) -> None:
        self.catalog = []
        self.native_endpoint_enabled = os.getenv("AURA_BROWSER_TEST_NATIVE_ENDPOINT") == "1"
        self.active_restart = os.getenv("AURA_BROWSER_TEST_ACTIVE_RESTART") == "1"
        self.native_turn_recovery = os.getenv("AURA_BROWSER_TEST_NATIVE_TURN_RECOVERY") == "1"
        self.rolling_enabled = os.getenv("AURA_BROWSER_TEST_VOICE_ROLLING_WINDOW") == "1"
        self.rolling_prefix_sent = asyncio.Event()
        self.release_rolling_terminal = asyncio.Event()
        self.rolling_provider_closed = asyncio.Event()
        self.hold_active_close = False
        self.active_close_entered = asyncio.Event()
        self.active_close_release = asyncio.Event()
        self.endpoint_signals = {"wake": 0, "ambient": 0, "whole": 0, "split": 0, "reset": 0}
        self.capture_warm_started = 0
        self.capture_warm_stopped = asyncio.Event()
        self.trace_catalog_refused = False
        self.pending_catalog_hold = False
        self.pending_catalog_entered = asyncio.Event()
        self.pending_catalog_disconnected = asyncio.Event()
        self.pending_catalog_release = asyncio.Event()
        self.generated = []
        self.generated_after_check = []
        self.synthesized = []
        self.old_provider_closed = asyncio.Event()
        self.hold_next_recognizer_setup = False
        self.recognizer_setup_entered = asyncio.Event()
        self.recognizer_setup_release = asyncio.Event()
        self.release_formatted_tail = asyncio.Event()
        self.release_explanation_audio = asyncio.Event()
        self.retry_sent_terminal = False
        self.paragraph_partial_sent = asyncio.Event()
        self.release_paragraph_boundary = asyncio.Event()
        self.release_paragraph_tail = asyncio.Event()
        self.private_delta_entered = asyncio.Event()
        self.private_delta_release = asyncio.Event()
        self.typed_prefix_sent = asyncio.Event()
        self.typed_tail_release = asyncio.Event()
        self.standalone = {
            message: SimpleNamespace(partial_sent=asyncio.Event(), boundary=asyncio.Event(), tail=asyncio.Event())
            for message in _STANDALONE_TURNS
        }
        self.atomic_record_offered = False
        self.atomic_body_sent = False
        self.atomic_has_terminal = False
        self.release_atomic_writer = asyncio.Event()
        self.stalled_client_write = asyncio.Event()
        self.stalled_client_release = asyncio.Event()
        self.stalled_client_provider_closed = asyncio.Event()
        self.interim_writer_offered = 0
        self.interim_writer_canceled = 0
        self.interim_provider_closed = 0
        self.interim_writer_delivered = 0
        self.silent_clip_generated = False
        self.silent_ack_waiting = False
        self.silent_provider_closed = asyncio.Event()
        self.release_silent_ack = asyncio.Event()
        self.recovery_context_valid = False
        self.replacement_synthesis_started = asyncio.Event()
        self.replacement_synthesis_ended = asyncio.Event()
        self.cut = {
            stage: SimpleNamespace(provider_closed=asyncio.Event(), synthesis_started=asyncio.Event(),
                                   hold_ack=asyncio.Event(), ack_waiting=False, release_ack=asyncio.Event())
            for stage in ("synthesis", "decode")
        }




    def snapshot(self):
        return {
            "capture_warm_started": self.capture_warm_started,
            **({"native_endpoint": dict(self.endpoint_signals)} if self.native_endpoint_enabled else {}),
            **({"fixture_close_entered": self.active_close_entered.is_set()} if self.active_restart else {}),
            "capture_warm_stopped": self.capture_warm_stopped.is_set(),
            "test_catalog_entered": self.pending_catalog_entered.is_set(),
            "test_catalog_disconnected": self.pending_catalog_disconnected.is_set(),
            "test_catalog_released": self.pending_catalog_release.is_set(),
            "catalog_connection_count": len(set(self.catalog)),
            "catalog_checks": len(self.catalog),
            "reused": [port == self.catalog[index - 1] for port, index in
                       zip(self.generated, self.generated_after_check, strict=True)],
            "requests": len(self.generated),
            "retired": self.old_provider_closed.is_set(),
            "recognizer_setup_entered": self.recognizer_setup_entered.is_set(),
            "recognizer_setup_released": self.recognizer_setup_release.is_set(),
            "formatted_tail_released": self.release_formatted_tail.is_set(),
            "explanation_audio_released": self.release_explanation_audio.is_set(),
            "retry_sent_terminal": self.retry_sent_terminal,
            "paragraph_partial_sent": self.paragraph_partial_sent.is_set(),
            "paragraph_tail_released": self.release_paragraph_tail.is_set(),
            "private_delta_entered": self.private_delta_entered.is_set(),
            "typed_prefix_sent": self.typed_prefix_sent.is_set(),
            "typed_tail_release": self.typed_tail_release.is_set(),
            "standalone": {
                message: {"partial_sent": state.partial_sent.is_set(), "tail_released": state.tail.is_set()}
                for message, state in self.standalone.items()
            },
            "atomic_body_sent": self.atomic_body_sent,
            "atomic_has_terminal": self.atomic_has_terminal,
            "atomic_writer_released": self.release_atomic_writer.is_set(),
            "stalled_client_write": self.stalled_client_write.is_set(),
            "stalled_client_release": self.stalled_client_release.is_set(),
            "stalled_client_provider_closed": self.stalled_client_provider_closed.is_set(),
            "interim_writer_offered": self.interim_writer_offered,
            "interim_writer_canceled": self.interim_writer_canceled,
            "interim_provider_closed": self.interim_provider_closed,
            "interim_writer_delivered": self.interim_writer_delivered,
            "silent_ack_waiting": self.silent_ack_waiting,
            "silent_provider_closed": self.silent_provider_closed.is_set(),
            "silent_ack_released": self.release_silent_ack.is_set(),
            "recovery_context_valid": self.recovery_context_valid,
            "replacement_synthesis_started": self.replacement_synthesis_started.is_set(),
            "replacement_synthesis_ended": self.replacement_synthesis_ended.is_set(),
            "cut": {stage: {"provider_closed": state.provider_closed.is_set(),
                             "synthesis_started": state.synthesis_started.is_set(),
                             "ack_waiting": state.ack_waiting,
                             "ack_released": state.release_ack.is_set()}
                    for stage, state in self.cut.items()},



            "speech": self.synthesized,
        }


def daemon(evidence: Observation) -> FastAPI:
    app = FastAPI()

    @app.get("/api/tags")
    async def tags(request: Request):
        assert request.headers.get("authorization") is None
        evidence.catalog.append(request.client.port)
        if evidence.pending_catalog_hold:
            evidence.pending_catalog_hold = False

            async def hold():
                try:
                    evidence.pending_catalog_entered.set()
                    yield b'{"models":'
                    await evidence.pending_catalog_release.wait()
                    yield b"[]}"
                finally:
                    evidence.pending_catalog_disconnected.set()

            return StreamingResponse(hold(), media_type="application/json")
        # A local installed tag is replaced once. Never infer with it or
        # believe the previous verify result still applies.
        drift = os.getenv("AURA_BROWSER_TEST_STABLE_CATALOG") != "1" and len(evidence.catalog) == 4
        trace_refusal = evidence.trace_catalog_refused
        evidence.trace_catalog_refused = False
        digest = "ae" * 32 if drift or trace_refusal else DIGEST
        return {"models": [{"name": MODEL, "model": MODEL, "size": 20_000, "digest": digest,
                            "details": {"format": "gguf"}}]}

    @app.post("/api/chat")
    async def chat(request: Request):
        assert request.headers.get("authorization") is None
        request_body = await request.json()
        if request_body["messages"] == [] and os.getenv("AURA_BROWSER_TEST_CAPTURE_WARM") == "1":
            assert request_body["model"] == MODEL and request_body["stream"] is False and "think" not in request_body
            evidence.capture_warm_started += 1
            while (await request.receive())["type"] != "http.disconnect":
                pass
            evidence.capture_warm_stopped.set()
            return {"done": True, "done_reason": "load"}
        turn = request_body["messages"][-1]
        if turn == {"role": "user", "content": "User message:\n" + _TYPED_STREAM}:
            assert request_body["model"] == "not-a-deployed-model:latest"
            async def typed_frames():
                yield (json.dumps({"message":{"content":_TYPED_FIRST}}) + "\n").encode()
                evidence.typed_prefix_sent.set()
                await asyncio.wait_for(evidence.typed_tail_release.wait(), 3)
                yield (json.dumps({"message":{"content":_TYPED_LAST}, "done":True}) + "\n").encode()
            return StreamingResponse(typed_frames(), media_type="application/x-ndjson")
        assert request_body["model"] == MODEL and request_body["think"] is False
        exact_endpoint_request = evidence.native_endpoint_enabled and turn["content"] in (_ENDPOINT_WHOLE, _ENDPOINT_PREFIX)
        rolling_request = evidence.rolling_enabled and turn["content"] == _ROLLING_TURN
        assert turn["role"] == "user" and (exact_endpoint_request or rolling_request or turn["content"] in (_FIRST, _NEXT, _RETRY, _PARAGRAPH, *_STANDALONE_TURNS, _ATOMIC, _LIMIT_BRIEF, _SILENT_TURN, _RECOVERY_TURN, _REPLACE_TURN, _RETAIN_TURN, _STALLED_CLIENT_TURN, _STALLED_INTERIM_TURN, _REPLAY_SOURCE, _REPLAY_FOLLOW, _REPLAY_ALIAS, *_CUT_TURNS))
        if turn["content"] == _RECOVERY_TURN:
            excluded = (_SILENT_TURN, _SILENT_TEXT, *_CUT_TURNS, _REMOTE_CUT_TEXT,
                        _DECODE_CUT_TEXT, _REPLACE_TURN, _REPLACE_FIRST, _REPLACE_TAIL,
                        _RETAIN_TURN, _RETAIN_TEXT, _RETAIN_TAIL,
                        _STALLED_CLIENT_TURN, _STALLED_CLIENT_TEXT, _STALLED_INTERIM_TURN, _STALLED_INTERIM_TEXT)
            evidence.recovery_context_valid = all(
                marker not in prior["content"]
                for prior in request_body["messages"][:-1]
                for marker in excluded
            )
        evidence.generated.append(request.client.port)
        evidence.generated_after_check.append(len(evidence.catalog))

        async def frames():
            if exact_endpoint_request:
                spoken = _ENDPOINT_WHOLE_REPLY if turn["content"] == _ENDPOINT_WHOLE else _ENDPOINT_SPLIT_REPLY
                yield (json.dumps({"message":{"content":spoken}, "done":True,"done_reason":"stop"}) + "\n").encode()
            elif rolling_request:
                if os.getenv("AURA_BROWSER_TEST_VOICE_ROLLING_NUMBERED") == "1":
                    prefix = "\n".join(f"{i}. **{part}**" for i,part in enumerate(_ROLLING_PARTS,1)) + "\n6. **Altıncı cümle yarım"
                else:
                    prefix = " ".join(_ROLLING_PARTS) + " Altıncı cümle yarım"
                yield (json.dumps({"message":{"content":prefix}}) + "\n").encode()
                evidence.rolling_prefix_sent.set()
                try:
                    await asyncio.wait_for(evidence.release_rolling_terminal.wait(), 12)
                    yield b'{"done":true,"done_reason":"length"}\n'
                finally:
                    evidence.rolling_provider_closed.set()
            elif turn["content"] == _FIRST:
                try:
                    yield b'{"message":{"content":"Yarim kalan"}}\n'
                    await asyncio.Event().wait()  # No eventual EOF to rescue the client.
                finally:
                    evidence.old_provider_closed.set()
            elif turn["content"] == _SILENT_TURN:
                try:
                    yield (json.dumps({"message":{"content":_SILENT_TEXT + " "}}) + "\n").encode()
                    await asyncio.Event().wait()  # No model EOF, even after the first clip is rejected.
                finally:
                    evidence.silent_provider_closed.set()
            elif turn["content"] in _CUT_TURNS:
                stage, text = _CUT_TURNS[turn["content"]]
                try:
                    yield (json.dumps({"message":{"content":text + " "}}) + "\n").encode()
                    await asyncio.Event().wait()  # No eventual EOF to rescue an unpropagated cut.
                finally:
                    evidence.cut[stage].provider_closed.set()
            elif turn["content"] == _REPLACE_TURN:
                text = _REPLACE_FIRST + " " + _REPLACE_TAIL
                yield (json.dumps({"message":{"content":text},"done":True,"done_reason":"stop"}) + "\n").encode()
            elif turn["content"] == _RETAIN_TURN:
                yield (json.dumps({"message":{"content":f"{_RETAIN_TEXT} {_RETAIN_TAIL}"},"done":True,"done_reason":"stop"}) + "\n").encode()
            elif turn["content"] == _RECOVERY_TURN:
                yield (json.dumps({"message":{"content":_RECOVERY_TEXT},"done":True,"done_reason":"stop"}) + "\n").encode()
            elif turn["content"] == _STALLED_CLIENT_TURN:
                try:
                    yield (json.dumps({"message":{"content":_STALLED_CLIENT_TEXT},"done":True,"done_reason":"stop"}) + "\n").encode()
                    await asyncio.Event().wait()  # Final Ollama row, stalled HTTP transport.
                finally:
                    evidence.stalled_client_provider_closed.set()
            elif turn["content"] == _STALLED_INTERIM_TURN:
                try:
                    yield (json.dumps({"message":{"content":_STALLED_INTERIM_TEXT},"done":False}) + "\n").encode()
                    await asyncio.Event().wait()  # Incomplete provider row: there is no fallback footer.
                finally:
                    evidence.interim_provider_closed += 1
            elif turn["content"] == _REPLAY_ALIAS:
                # The unchanged candidate legitimately sent this phrase to
                # its ordinary local model; software evidence can distinguish
                # that operation from selecting the same completed WAV text.
                text = "Yerel model yeni bir yanıt üretti."
                yield (json.dumps({"message":{"content":text}, "done":True,"done_reason":"stop"}) + "\n").encode()
            elif turn["content"] in (_REPLAY_SOURCE, _REPLAY_FOLLOW):
                if turn["content"] == _REPLAY_FOLLOW:
                    # Only the genuine, fully played earlier response goes
                    # into the next local Ollama request. The replay action,
                    # denied old clip and empty reply are not model turns.
                    assert request_body["messages"][1:-1] == [
                        {"role": "user", "content": _REPLAY_SOURCE},
                        {"role": "assistant", "content": f"{_REPLAY_FIRST} {_REPLAY_SECOND}"},
                    ]
                text = (f"{_REPLAY_FIRST} {_REPLAY_SECOND}" if turn["content"] == _REPLAY_SOURCE else _REPLAY_NEXT)
                yield (json.dumps({"message":{"content":text},
                                   "done":True,"done_reason":"stop"}) + "\n").encode()
            elif turn["content"] == _ATOMIC:
                evidence.atomic_record_offered = True
                # One already complete provider row, not two packets and
                # not an incomplete unpunctuated streaming reply.
                yield b'{"message":{"content":"Misket"},"done":true,"done_reason":"stop"}\n'
            elif turn["content"] == _LIMIT_BRIEF:
                # The answer and authenticated token budget terminal arrive
                # together; the text has no final provider whitespace.
                yield (json.dumps({"message":{"content":"Hayır."},
                                   "done":True,"done_reason":"length"}) + "\n").encode()
            elif turn["content"] in _STANDALONE_TURNS:
                first, tail = _STANDALONE_TURNS[turn["content"]]
                state = evidence.standalone[turn["content"]]
                # No case has a complete, stable first boundary yet.
                kind = turn["content"]
                if kind == _EMPHATIC:
                    parts, boundary, remaining = (first,), " ", tail
                elif kind in _ORDERED_LISTS:
                    _, marker, peer, _, _ = _ORDERED_LISTS[kind]
                    raw_item = first if marker == "*" else "**" + first + "**"
                    parts = (marker + " " + raw_item, "\r", "\n", *peer, " ")
                    boundary, remaining = tail[0], tail[1:]
                elif kind == _INLINE_EMPHASIS:
                    evidence.private_delta_entered.set()
                    await asyncio.wait_for(evidence.private_delta_release.wait(), 2)
                    parts = ("Bu", "gün ", "**", "i", "ki*", "* ", "seç", "ene", "ğimiz", " var")
                    boundary, remaining = ". ", tail
                else:
                    parts, boundary, remaining = ("**" + first[:3], first[3:] + "*", "*\r", "\n", "\r"), "\n", tail
                for part in parts:
                    yield (json.dumps({"message":{"content":part}}) + "\n").encode()
                    if kind == _INLINE_EMPHASIS:
                        await asyncio.sleep(.035)  # Distinct renderer opportunities before any sentence is speakable.
                state.partial_sent.set()
                await asyncio.wait_for(state.boundary.wait(), 2)
                yield (json.dumps({"message":{"content":boundary}}) + "\n").encode()
                await asyncio.wait_for(state.tail.wait(), 3)
                yield (json.dumps({"message":{"content":remaining},
                                   "done":True,"done_reason":"stop"}) + "\n").encode()
            elif turn["content"] == _PARAGRAPH:
                for part in ("Ha", "yır\r", "\n", "\r"):
                    yield (json.dumps({"message":{"content":part}}) + "\n").encode()
                evidence.paragraph_partial_sent.set()
                await asyncio.wait_for(evidence.release_paragraph_boundary.wait(), 2)
                yield b'{"message":{"content":"\\n"}}\n'
                await asyncio.wait_for(evidence.release_paragraph_tail.wait(), 2)
                yield (json.dumps({"message":{"content":_PARAGRAPH_TAIL}}) + "\n").encode()
                yield b'{"done":true, "done_reason":"stop"}\n'
            elif turn["content"] == _RETRY:
                # The leading italic marks remain deliberately unsafe while
                # text is open; this exercises the completed-reply path only.
                for part in (f"*{_RETRY_FIRST}* ", _RETRY_TAIL):
                    yield (json.dumps({"message":{"content":part}}) + "\n").encode()
                evidence.retry_sent_terminal = True
                yield b'{"done":true, "done_reason":"stop"}\n'
            else:
                # No terminal or following text until the driver observes
                # the qualified first clip scheduled in the real browser.
                # Some native templates leave a blank paragraph after a
                # hidden thought block and send the closing newline alone.
                for part in ("<th", "ink>gizli örnek</think>", "\n\n", "**Ev", "et.**", "\r", "\n"):
                    yield (json.dumps({"message":{"content":part}}) + "\n").encode()
                await asyncio.wait_for(evidence.release_formatted_tail.wait(), 2)
                yield b'{"message":{"content":"Yeni yanit hazir."}}\n'
                yield b'{"done":true, "done_reason":"stop"}\n'

        return StreamingResponse(frames(), media_type="application/x-ndjson")

    return app


class SyntheticRecognition:
    def __init__(self, evidence):
        self.armed = set()
        self.evidence = evidence

    async def prepare(self):
        if not self.evidence.hold_next_recognizer_setup:
            return
        self.evidence.hold_next_recognizer_setup = False
        self.evidence.recognizer_setup_entered.set()
        await asyncio.wait_for(self.evidence.recognizer_setup_release.wait(), 10)

    def supports_acoustic_turn_reset(self):
        return self.evidence.native_turn_recovery

    async def consume_pcm(self, payload, *, session_id, end=False):
        first, = struct.unpack_from("<f", payload)
        if self.evidence.native_turn_recovery and end:
            if session_id not in self.armed:
                return {"wake_detected": False, "listening": False, "transcript": ""}
            if first == .5:
                from aura_core.voice import AcousticTurnLost
                self.armed.discard(session_id)
                raise AcousticTurnLost("controlled native recognition failure")
        if not end and first == 0:
            return {"wake_detected": False, "listening": session_id in self.armed, "transcript": ""}
        if not end:
            assert .7 < first < .8
            self.armed.add(session_id)
            return {"wake_detected": True, "listening": True, "transcript": ""}
        assert session_id in self.armed
        self.armed.discard(session_id)
        if self.evidence.rolling_enabled and .990 < first < .992:
            return {"wake_detected": False, "listening": False, "transcript": _ROLLING_TURN}
        return {"wake_detected": False, "listening": False,
                "transcript": _FIRST if first < .2 else _NEXT if first < .4
                else _DRIFT if first < .6 else _RETRY if first < .8 else _PARAGRAPH if first < .91
                else _UNCERTAINTY if first < .95 else _DASH_LIST if first < .9505
                else _PLUS_LIST if first < .951 else _DOT_LIST if first < .9515
                else _PAREN_LIST if first < .952 else _LIST if first < .953
                else _INLINE_EMPHASIS if first < .954 else _GREETING if first < .96
                else _REPLAY_SOURCE if first < .965 else _REPLAY_FOLLOW if first < .97
                else _ATOMIC if first < .98 else _SILENT_TURN if first < .995 else _RECOVERY_TURN if first < 1.01
                else _REMOTE_CUT_TURN if first < 1.04 else _DECODE_CUT_TURN if first < 1.08
                else _REPLACE_TURN if first < 1.15 else _STALLED_INTERIM_TURN if first > 1.242
                else _REPLAY_ASK if 1.214 < first < 1.226
                else _REPLAY_ALIAS if 1.226 < first < 1.231
                else _LIMIT_BRIEF if 1.232 < first < 1.235
                else _EMPHATIC if 1.235 < first < 1.238 else _RETAIN_TURN}

    async def close_session(self, session_id):
        if self.evidence.hold_active_close:
            self.evidence.hold_active_close = False
            self.evidence.active_close_entered.set()
            await asyncio.wait_for(self.evidence.active_close_release.wait(), 6)
        self.armed.discard(session_id)


class SyntheticWorkletRecognition(SyntheticRecognition):
    """Own coded waveforms, not speech/ASR. Never synthesize a wake for ambient PCM."""

    def __init__(self, evidence):
        super().__init__(evidence)
        self.parts = {}

    async def consume_pcm(self, payload, *, session_id, end=False):
        first, = struct.unpack_from("<f", payload)
        # Native Worklet determines energy and end. The few first-sample
        # amplitudes distinguish only our generated fixture blocks.
        detected = not end and .74 < first < .76 and session_id not in self.parts
        if detected:
            self.parts[session_id] = set()
            self.evidence.endpoint_signals["wake"] += 1
        parts = self.parts.get(session_id)
        if not end:
            if parts is not None:
                if .26 < first < .28:
                    parts.add("before")
                elif .33 < first < .35:
                    parts.add("after")
            return {"wake_detected": detected, "listening": parts is not None, "transcript": ""}
        text = ""
        if parts is None:
            self.evidence.endpoint_signals["ambient"] += 1
        else:
            assert "before" in parts, "silent or late frame falsely formed a test utterance"
            self.parts.pop(session_id)
            complete = parts == {"before", "after"}
            self.evidence.endpoint_signals["whole" if complete else "split"] += 1
            text = _ENDPOINT_WHOLE if complete else _ENDPOINT_PREFIX
        return {"wake_detected": False, "listening": False, "transcript": text}

    async def close_session(self, session_id):
        self.parts.pop(session_id, None)
        self.evidence.endpoint_signals["reset"] += 1


class SyntheticSynthesis:
    def __init__(self, evidence):
        self.evidence = evidence

    async def synthesize(self, text, *, session_id):
        self.evidence.synthesized.append(text)
        if text == _SILENT_TEXT:
            self.evidence.silent_clip_generated = True
        if text == _REMOTE_CUT_TEXT:
            scope = self.evidence.cut["synthesis"]
            scope.synthesis_started.set()
            try:
                await asyncio.Event().wait()
            finally:
                scope.hold_ack.set()
        if text == _DECODE_CUT_TEXT:
            scope = self.evidence.cut["decode"]
            scope.synthesis_started.set()
            scope.hold_ack.set()
        if text == _REPLACE_FIRST:
            self.evidence.replacement_synthesis_started.set()
            try:
                await asyncio.Event().wait()
            except asyncio.CancelledError:
                # A provider may produce a late valid waveform while it
                # drains. Core and UI must both reject the retired scope.
                pass
            finally:
                self.evidence.replacement_synthesis_ended.set()
        if _RETRY_TAIL in text:
            # A complete explanation is intentionally not ready until the
            # browser confirms the shorter, independent clip was scheduled.
            await asyncio.wait_for(self.evidence.release_explanation_audio.wait(), 2)
        output = io.BytesIO()
        with wave.open(output, "wb") as stream:
            stream.setparams((1, 2, 22050, 0, "NONE", "not compressed"))
            # Distinct first-waveform lead-in proves the reply diagnostic
            # never takes its offset from the subsequently playing segment.
            lead = bytes(2 * 2205) if text == "Evet." else b""
            stream.writeframes(lead + struct.pack("<h", 0 if text == _SILENT_TEXT else 300) * 1024)
        return {"audio_base64": base64.b64encode(output.getvalue()).decode("ascii"),
                "mime_type": "audio/wav"}


def core(provider: str, evidence: Observation, token: str) -> FastAPI:
    os.environ.update({
        "AURA_LIVE_VOICE_LOCAL_MODEL": MODEL, "AURA_LIVE_VOICE_LOCAL_MODEL_SHA256": DIGEST,
        "AURA_LIVE_VOICE_PREWARM": "1" if os.getenv("AURA_BROWSER_TEST_CAPTURE_WARM") == "1" else "0",
        "AURA_TTS_PROVIDER": "piper",
        "AURA_PIPER_VOICE_PROFILE": "antalia", "AURA_TURKISH_ACOUSTIC_CHAT_ENABLED": "1",
        "AURA_CHAT_MEMORY_ENABLED": "0", "AURA_LIVE_VOICE_RESERVE_STREAM_SLOT": "1",
    })
    OfflineVoiceConfig.from_environment = classmethod(lambda cls, *args, **kwargs: object())
    app = create_api(RuntimeConfig(runtime="ollama", model="not-a-deployed-model:latest"),
                     backend_config=BackendConfig(endpoint=provider))
    app.include_router(event_router)
    app.include_router(speech_router)

    def is_held_interim_body(body: bytes) -> bool:
        # Match the exact single NDJSON delta, not its byte serialization:
        # negotiated first-phase metadata may occupy the same interim row.
        # An atomic write containing delta plus terminal is not this fixture.
        if not body.endswith(b"\n"):
            return False
        def unique_record(pairs):
            record = dict(pairs)
            if len(record) != len(pairs):
                raise ValueError("duplicate interim fixture key")
            return record

        try:
            row = json.loads(body, object_pairs_hook=unique_record)
        except (ValueError, UnicodeDecodeError):
            return False
        if not isinstance(row, dict) or row.get("delta") != _STALLED_INTERIM_TEXT:
            return False
        if set(row) == {"delta"}:
            return True
        if set(row) != {"delta", "voice_phase"} or not isinstance(row["voice_phase"], dict):
            return False
        phase = row["voice_phase"]
        expected = {"v", "admission_ms", "provider_to_first_text_ms"}
        return (set(phase) in (expected, expected | {"model_check_ms"}) and phase["v"] == 1
                and all(type(value) is int and 0 <= value <= 60_000 for value in phase.values())
                and (phase.get("model_check_ms", 0) <= phase["admission_ms"]))

    class HeldTerminalWriter(application_api._RetiringVoiceResponse):
        async def stream_response(self, send):
            held_exact_interim = False

            async def hold(message):
                nonlocal held_exact_interim
                if (message["type"] == "http.response.body" and b'"delta": "Teras"' in message.get("body", b"")
                    and b'"voice_terminal": 1' in message["body"]):
                    evidence.stalled_client_write.set()
                    await asyncio.wait_for(evidence.stalled_client_release.wait(), 6)
                if (not held_exact_interim and message["type"] == "http.response.body"
                        and is_held_interim_body(message.get("body", b""))):
                    held_exact_interim = True
                    evidence.interim_writer_offered += 1
                    try:
                        # The outer production writer must preempt this. A
                        # separate test ceiling bounds a failing fixture.
                        await asyncio.wait_for(asyncio.Event().wait(), 12)
                    except asyncio.CancelledError:
                        evidence.interim_writer_canceled += 1
                        raise
                    evidence.interim_writer_delivered += 1
                await send(message)
            await super().stream_response(hold)

    # Inject exactly at the production writer, before any web middleware can
    # consume the terminal into its own buffer. Native Core, auth and socket
    # cleanup below are unchanged. Only the dummy concurrent client is held.
    application_api._RetiringVoiceResponse = HeldTerminalWriter

    # Control this one ASGI boundary after delivery: with the first output
    # row already sent, the endpoint cannot iterate its generator for a
    # second write until the test observes the browser's first clip.
    class HoldFixtureWrites:
        def __init__(self, app):
            self.app = app

        async def __call__(self, scope, receive, send):
            async def wrapped_send(message):
                if (scope.get("path") == "/api/speech/sessions/speak" and evidence.silent_clip_generated
                    and not evidence.silent_ack_waiting and message["type"] == "http.response.start"):
                    # TTS produced a canonical all-zero WAV and published it
                    # over real SSE. The original ACK remains held even while
                    # a genuinely new exact speech request can proceed.
                    evidence.silent_ack_waiting = True
                    await asyncio.wait_for(evidence.release_silent_ack.wait(), 6)

                if scope.get("path") == "/api/speech/sessions/speak" and message["type"] == "http.response.start":
                    for stage, status in (("synthesis", 409), ("decode", 200)):
                        cut = evidence.cut[stage]
                        if cut.hold_ack.is_set() and not cut.ack_waiting:
                            assert message["status"] == status
                            cut.ack_waiting = True
                            await asyncio.wait_for(cut.release_ack.wait(), 6)
                            break

                await send(message)
                body = message.get("body", b"")
                if (evidence.atomic_record_offered and not evidence.atomic_body_sent and b"Misket" in body
                    and scope.get("path") == "/api/assistant/respond/stream"
                    and message["type"] == "http.response.body"):
                    evidence.atomic_body_sent = True
                    evidence.atomic_has_terminal = b'"voice_terminal": 1' in body
                    await asyncio.wait_for(evidence.release_atomic_writer.wait(), 2)

            await self.app(scope, receive, wrapped_send)

    app.add_middleware(HoldFixtureWrites)

    app.state.http_bearer_token = token
    app.state.http_principal_id = "local_owner"
    app.state.tts_startup_available = True
    app.state.sherpa_onnx_config = SimpleNamespace(health=lambda: {
        "available": True, "enabled": True, "asr_profile": "nemotron-tr", "asr_language": "tr-TR",
        "wake_phrase": "Hey AURA", "sample_rate": 16000, "pcm_chunk_ms": 100,
    })
    broker = app.state.live_events = LiveEventBroker()
    bus = EventBus()
    # Exercise exactly the shipping authority path, not a fixture-driven
    # dispatch. The browser has a much shorter response budget than this
    # deliberately exaggerated idle interval. No speed claim derives from it.
    app.state.voice_fixture_bus = bus
    app.state.voice_fixture_bridge = EventBusLiveBridge(bus, broker, interval_seconds=15.0)
    app.state.speech_session_manager = FullDuplexSessionManager(
        recognizer=(SyntheticWorkletRecognition(evidence) if evidence.native_endpoint_enabled else SyntheticRecognition(evidence)),
        synthesizer=SyntheticSynthesis(evidence), player=EventBusAudioPlayer(bus),
    )
    abandoned_tab_test = os.getenv("AURA_BROWSER_TEST_ABANDONED_TAB") == "1"
    catalog_cancel_test = os.getenv("AURA_BROWSER_TEST_CATALOG_CANCEL") == "1"
    if catalog_cancel_test:
        # Keep the actual client/HTTP lifecycle, but make the deadline exceed
        # the proof window so natural exhaustion cannot count as cancellation.
        installed_voice_model._CHECK_SECONDS = 12.0

        @app.post("/api/browser-test/hold-start-catalog")
        async def hold_catalog(principal=Depends(authenticated_principal)):
            assert principal == "local_owner" and not evidence.pending_catalog_entered.is_set()
            evidence.pending_catalog_hold = True
            return {"held": True}
    if abandoned_tab_test:
        # Keep production code and its expiry order but compress fake test
        # time. This cannot configure a real AURA process or provider.
        manager = app.state.speech_session_manager
        manager._ACOUSTIC_INITIAL_PACKET_SECONDS = 3.8
        manager._ACOUSTIC_RENEW_PACKET_SECONDS = 1.4
    # Restricted to this loopback test process and the synthetic evidence only.
    @app.get("/api/browser-test/observation")
    async def observe(principal=Depends(authenticated_principal)):
        assert principal == "local_owner"
        snapshot = app.state.speech_session_manager.snapshot()
        state = {"state": snapshot.state}
        if abandoned_tab_test or os.getenv("AURA_BROWSER_TEST_CAPTURE_WARM") == "1":
            state["session_id"] = snapshot.session_id
        if os.getenv("AURA_BROWSER_TEST_CAPTURE_WARM") == "1":
            state["confirmed_headroom"] = app.state.assistant_stream_gate._acoustic_session
        if evidence.rolling_enabled:
            state["rolling_provider_closed"] = evidence.rolling_provider_closed.is_set()
        return {**evidence.snapshot(), **state}

    if evidence.rolling_enabled:
        @app.post("/api/browser-test/release-rolling-terminal")
        async def release_terminal(principal=Depends(authenticated_principal)):
            assert principal == "local_owner" and evidence.rolling_prefix_sent.is_set()
            evidence.release_rolling_terminal.set()
            return {"released": True}

    if evidence.active_restart:
        @app.post("/api/browser-test/owned-active-close/{action}")
        async def hold_owned_close(action: str, principal=Depends(authenticated_principal)):
            assert principal == "local_owner"
            if action == "hold":
                assert not evidence.hold_active_close
                evidence.active_close_entered.clear()
                evidence.active_close_release.clear()
                evidence.hold_active_close = True
            elif action == "drop-link":
                subscribers = tuple(broker._subscribers)
                assert subscribers
                for subscription in subscribers:
                    subscription.close()
            else:
                assert action == "release" and evidence.active_close_entered.is_set()
                evidence.active_close_release.set()
            return {"observed": True}

    if os.getenv("AURA_BROWSER_TEST_ACOUSTIC_TRACE") == "1":
        @app.post("/api/browser-test/refuse-next-trace-catalog")
        async def refuse_next_trace_catalog(principal=Depends(authenticated_principal)):
            assert principal == "local_owner" and not evidence.trace_catalog_refused
            evidence.trace_catalog_refused = True
            return {"refuse_next": True}

    @app.post("/api/browser-test/hold-recognizer-setup")
    async def hold_recognizer_setup(principal=Depends(authenticated_principal)):
        assert principal == "local_owner" and not evidence.recognizer_setup_entered.is_set()
        evidence.hold_next_recognizer_setup = True
        return {"held": True}

    @app.post("/api/browser-test/release-recognizer-setup")
    async def release_recognizer_setup(principal=Depends(authenticated_principal)):
        assert principal == "local_owner" and evidence.recognizer_setup_entered.is_set()
        evidence.recognizer_setup_release.set()
        return {"released": True}

    @app.post("/api/browser-test/release-formatted-tail")
    async def release_formatted_tail(principal=Depends(authenticated_principal)):
        assert principal == "local_owner"
        assert evidence.synthesized == ["Evet."] and not evidence.release_formatted_tail.is_set()
        evidence.release_formatted_tail.set()
        return {"released": True}

    @app.post("/api/browser-test/release-explanation-audio")
    async def release_explanation_audio(principal=Depends(authenticated_principal)):
        assert principal == "local_owner"
        assert _RETRY_FIRST in evidence.synthesized and not evidence.release_explanation_audio.is_set()
        evidence.release_explanation_audio.set()
        return {"released": True}

    @app.post("/api/browser-test/release-private-deltas")
    async def release_private_deltas(principal=Depends(authenticated_principal)):
        assert principal == "local_owner" and evidence.private_delta_entered.is_set()
        evidence.private_delta_release.set()
        return {"released": True}

    @app.post("/api/browser-test/release-typed-tail")
    async def release_typed_tail(principal=Depends(authenticated_principal)):
        assert principal == "local_owner" and evidence.typed_prefix_sent.is_set()
        evidence.typed_tail_release.set()
        return {"released": True}

    @app.post("/api/browser-test/standalone/{selector}/{stage}")
    async def release_standalone(selector: str, stage: str, principal=Depends(authenticated_principal)):
        assert principal == "local_owner"
        message = {
            "uncertainty": _UNCERTAINTY, "greeting": _GREETING, "inline-emphasis": _INLINE_EMPHASIS, "emphatic": _EMPHATIC,
            **{entry[0]: prompt for prompt, entry in _ORDERED_LISTS.items()},
        }[selector]
        first, _ = _STANDALONE_TURNS[message]
        state = evidence.standalone[message]
        if stage == "boundary":
            assert state.partial_sent.is_set() and first not in evidence.synthesized
            assert not state.boundary.is_set() and not state.tail.is_set()
            state.boundary.set()
        else:
            assert stage == "tail" and state.boundary.is_set() and not state.tail.is_set()
            assert evidence.synthesized[-1] == first
            state.tail.set()
        return {"released": True}

    @app.post("/api/browser-test/release-bare-paragraph-boundary")
    async def release_bare_paragraph(principal=Depends(authenticated_principal)):
        assert principal == "local_owner"
        assert evidence.paragraph_partial_sent.is_set() and "Hayır" not in evidence.synthesized
        evidence.release_paragraph_boundary.set()
        return {"released": True}

    @app.post("/api/browser-test/release-bare-paragraph-tail")
    async def release_bare_paragraph_tail(principal=Depends(authenticated_principal)):
        assert principal == "local_owner"
        assert evidence.synthesized[-1] == "Hayır" and not evidence.release_paragraph_tail.is_set()
        evidence.release_paragraph_tail.set()
        return {"released": True}

    @app.post("/api/browser-test/release-atomic-writer")
    async def release_atomic_writer(principal=Depends(authenticated_principal)):
        assert principal == "local_owner"
        assert evidence.atomic_body_sent and evidence.synthesized[-1] == "Misket"
        evidence.release_atomic_writer.set()
        return {"released": True}

    @app.post("/api/browser-test/release-silent-ack")
    async def release_silent_ack(principal=Depends(authenticated_principal)):
        assert principal == "local_owner"
        assert evidence.silent_ack_waiting and evidence.recovery_context_valid
        evidence.release_silent_ack.set()
        return {"released": True}

    @app.post("/api/browser-test/release-cut-ack/{stage}")
    async def release_cut_ack(stage: str, principal=Depends(authenticated_principal)):
        assert principal == "local_owner" and stage in evidence.cut
        cut = evidence.cut[stage]
        assert cut.ack_waiting and evidence.recovery_context_valid
        cut.release_ack.set()
        return {"released": True}

    @app.post("/api/browser-test/release-stalled-terminal")
    async def release_stalled_terminal(principal=Depends(authenticated_principal)):
        assert principal == "local_owner" and evidence.stalled_client_write.is_set()
        evidence.stalled_client_release.set()
        return {"released": True}

    return app


async def piper_priority_fixture(app, evidence: Observation, stack: AsyncExitStack) -> None:
    """Optional real authorized stdio provider for a single owned browser test."""
    from mcp.client.stdio import StdioServerParameters
    from aura_core.mcp.connection import MCPConnection
    from aura_core.tts import piper_continuity
    root = Path(__file__).resolve().parents[4]
    fixture = root / "core/tests/fixtures"
    sys.path.insert(0, str(fixture))
    from piper_fixture_gateway import fixture_gateway

    # Extend ONLY this process's observational ceiling so the causal test
    # cannot pass because the diagnostic timed out. Production remains .45s.
    piper_continuity._IDLE_READ_TIMEOUT_SECONDS = 8.0
    workspace = Path(stack.enter_context(TemporaryDirectory(prefix="aura-piper-priority-")))
    release, reads, listed = (workspace / name for name in ("release", "reads", "listed"))
    trace = workspace / "worker-trace"
    release.touch()
    connection = MCPConnection(read_timeout_seconds=12, cancel_active_calls=True)
    await connection.connect_stdio(StdioServerParameters(
        command=sys.executable, args=["-u", str(fixture / "piper_worker_substitute.py"), "mcp",
                                      str(workspace / "unused-block")],
        env={"PYTHONPATH": str(root / "core/src"), "PYTHONDONTWRITEBYTECODE": "1",
             "PIPER_STANDIN_CONTINUITY": "1", "PIPER_STANDIN_RECOVER_WARM": "1", "PIPER_STANDIN_BOOT": "1",
             "PIPER_STANDIN_PREPARE_LOG": str(trace), "PIPER_STANDIN_RESOURCE_READ_MARKER": str(reads),
             "PIPER_STANDIN_RESOURCE_READ_GATE": str(release), "PIPER_STANDIN_LIST_MARKER": str(listed)},
    ))
    stack.push_async_callback(connection.close)
    registry, _, authorized = fixture_gateway(connection)
    app.state.kernel = SimpleNamespace(provider_registry=registry)

    class FixtureGatewaySynthesis:
        async def synthesize(self, text, *, session_id):
            audio = await authorized.synthesize(text, session_id=session_id)
            evidence.synthesized.append(text)
            return audio

    app.state.speech_session_manager._synthesizer = FixtureGatewaySynthesis()

    # Queue two NORMAL notifications in the *real* EventBus. Hold one
    # already running, and make the queued one block when its turn arrives.
    # This gate exists in the opt-in browser fixture and never in Core.
    bus = app.state.voice_fixture_bus
    drain = asyncio.Event()
    entered_first = asyncio.Event()
    entered_second = asyncio.Event()
    release_first = asyncio.Event()
    release_second = asyncio.Event()
    drain.set()

    async def hold_pending_hud(event):
        if event.payload.get("fixture") != "voice-projection":
            return
        if event.payload["slot"] == "in-flight":
            entered_first.set()
            await release_first.wait()
        else:
            entered_second.set()
            await release_second.wait()
            drain.set()

    stack.callback(bus.subscribe("HUDPanelShown", hold_pending_hud))

    @app.get("/api/browser-test/voice-projection")
    async def observe_voice_projection(principal=Depends(authenticated_principal)):
        assert principal == "local_owner"
        return {"in_flight": entered_first.is_set(), "queued_entered": entered_second.is_set(),
                "drained": drain.is_set()}

    @app.post("/api/browser-test/voice-projection/{action}")
    async def change_voice_projection(action: str, principal=Depends(authenticated_principal)):
        assert principal == "local_owner"
        if action == "arm":
            async with asyncio.timeout(3):
                await drain.wait()
            for signal in (entered_first, entered_second, release_first, release_second, drain):
                signal.clear()
            for slot in ("in-flight", "queued"):
                bus.publish(KernelEvent(event_type="HUDPanelShown", source_component="test.fixture",
                                        payload={"fixture": "voice-projection", "slot": slot}))
            wake_idle_voice_bridge(bus)
            async with asyncio.timeout(3):
                await entered_first.wait()
        elif action == "release-in-flight":
            release_first.set()
        elif action == "release":
            release_first.set()
            release_second.set()
            async with asyncio.timeout(3):
                await drain.wait()
        else:
            raise ValueError("Unknown browser fixture action")
        return {"ok": True}

    @app.get("/api/browser-test/piper-priority")
    async def observe_piper_priority(principal=Depends(authenticated_principal)):
        assert principal == "local_owner"
        return {"hold": not release.exists(), "reads": len(reads.read_text().splitlines()) if reads.exists() else 0,
                "listings": len(listed.read_text().splitlines()) if listed.exists() else 0,
                "worker_events": [json.loads(row)["kind"] for row in trace.read_text().splitlines()]}

    @app.post("/api/browser-test/piper-priority/{action}")
    async def piper_gate(action: str, principal=Depends(authenticated_principal)):
        assert principal == "local_owner" and action in {"arm", "release"}
        if action == "arm":
            release.unlink(missing_ok=False)
        else:
            release.touch()
        return {"held": not release.exists()}


async def piper_output_flush_fixture(app, evidence: Observation, stack: AsyncExitStack) -> None:
    """Owned stand-in exercises the same local speaker tool/MCP cut boundary."""
    from mcp.client.stdio import StdioServerParameters
    from aura_core.mcp.connection import MCPConnection
    root = Path(__file__).resolve().parents[4]
    fixture = root / "core/tests/fixtures"
    sys.path.insert(0, str(fixture))
    from piper_fixture_gateway import fixture_gateway

    workspace = Path(stack.enter_context(TemporaryDirectory(prefix="aura-piper-output-flush-")))
    trace = workspace / "worker-trace"
    gate = workspace / "release-retired-reply"
    connection = MCPConnection(read_timeout_seconds=6, cancel_active_calls=True)
    await connection.connect_stdio(StdioServerParameters(
        command=sys.executable, args=["-u", str(fixture / "piper_worker_substitute.py"), "mcp",
                                      str(workspace / "unused-block")],
        env={"PYTHONPATH": str(root / "core/src"), "PYTHONDONTWRITEBYTECODE": "1",
             "PIPER_STANDIN_RECOVER_WARM": "1", "PIPER_STANDIN_BOOT": "1",
             "PIPER_STANDIN_PREPARE_LOG": str(trace), "PIPER_STANDIN_FLUSH_GATE": str(gate),
             "PIPER_STANDIN_FLUSH_TEXT": _REMOTE_CUT_TEXT,
             "PIPER_STANDIN_RELEASE_ON_FLUSH_CANCEL": str(gate),
             "PIPER_STANDIN_DELAY_RECOVERY_SECONDS": ".34"},
    ))
    stack.push_async_callback(connection.close)
    registry, _, authorized = fixture_gateway(connection)
    app.state.kernel = SimpleNamespace(provider_registry=registry)
    returned = []

    class GateSynthesis:
        async def synthesize(self, text, *, session_id):
            audio = await authorized.synthesize(text, session_id=session_id)
            returned.append(audio["pid"])
            evidence.synthesized.append(text)
            return audio

    app.state.speech_session_manager._synthesizer = GateSynthesis()

    @app.get("/api/browser-test/piper-output-flush")
    async def observe_piper_output_flush(principal=Depends(authenticated_principal)):
        assert principal == "local_owner"
        rows = [json.loads(row) for row in trace.read_text().splitlines(keepends=True)
                if row.endswith("\n")] if trace.exists() else []
        # Process identities are synthetic child handles in this fixture only.
        return {"prefix": [r["pid"] for r in rows if r["kind"] == "reply-prefix"],
                "finished": [r["pid"] for r in rows if r["kind"] == "reply-finished"],
                "spawned": [r["pid"] for r in rows if r["kind"] == "spawn"],
                "played_candidates": list(returned)}


async def run():
    token = os.environ["AURA_API_BEARER_TOKEN"]
    assert token.startswith("synthetic-browser-") and len(token) >= 32
    evidence = Observation()
    async with AsyncExitStack() as stack:
        upstream = stack.enter_context(socket.socket())
        downstream = stack.enter_context(socket.socket())
        for sock in (upstream, downstream):
            sock.bind(("127.0.0.1", 0))
        provider = "http://127.0.0.1:" + str(upstream.getsockname()[1])
        os.environ["AURA_CORE_PORT"] = str(downstream.getsockname()[1])
        voice_app = core(provider, evidence, token)
        if os.getenv("AURA_BROWSER_TEST_PIPER_PRIORITY") == "1":
            await piper_priority_fixture(voice_app, evidence, stack)
        if os.getenv("AURA_BROWSER_TEST_PIPER_OUTPUT_FLUSH") == "1":
            await piper_output_flush_fixture(voice_app, evidence, stack)
        bridge = voice_app.state.voice_fixture_bridge
        await bridge.start()
        stack.push_async_callback(bridge.stop)
        servers = [
            (uvicorn.Server(uvicorn.Config(app, lifespan="off", log_level="error",
                                           timeout_graceful_shutdown=1)), sock)
            for app, sock in ((daemon(evidence), upstream), (voice_app, downstream))
        ]
        for server, _ in servers:
            server.capture_signals = nullcontext
        tasks = [asyncio.create_task(server.serve(sockets=[sock])) for server, sock in servers]
        stop = asyncio.Event()
        asyncio.get_running_loop().add_signal_handler(signal.SIGTERM, stop.set)
        try:
            async with asyncio.timeout(5):
                while not all(server.started for server, _ in servers):
                    if any(task.done() for task in tasks):
                        raise RuntimeError("Synthetic voice service did not start")
                    await asyncio.sleep(.01)
            print(json.dumps({"core_port": downstream.getsockname()[1]}), flush=True)
            wait = asyncio.create_task(stop.wait())
            await asyncio.wait([*tasks, wait], return_when=asyncio.FIRST_COMPLETED)
            wait.cancel()
        finally:
            for server, _ in servers:
                server.should_exit = True
            await asyncio.gather(*tasks)


if __name__ == "__main__":
    asyncio.run(run())
