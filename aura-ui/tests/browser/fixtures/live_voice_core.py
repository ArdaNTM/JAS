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
from types import SimpleNamespace
import wave

from fastapi import Depends, FastAPI, Request
from fastapi.responses import StreamingResponse
import uvicorn

from aura_core.application.api import create_api
from aura_core.application.event_bridge import EventBusLiveBridge
from aura_core.application.full_duplex_session import EventBusAudioPlayer, FullDuplexSessionManager
from aura_core.application.live_events import LiveEventBroker
from aura_core.application.speech_api import router as speech_router
from aura_core.application.ui_event_stream_api import router as event_router
from aura_core.config.backend import BackendConfig
from aura_core.config.runtime import RuntimeConfig
from aura_core.kernel.events import EventBus
from aura_core.security.http_auth import authenticated_principal
from aura_core.tts.offline_voice import OfflineVoiceConfig

MODEL = "yalniz-sentetik:latest"
DIGEST = "f1" * 32
_FIRST = "Önce bekleyen örnek."
_NEXT = "Şimdi diğer örnek."
_DRIFT = "Geçersiz modelle yanıt verme."
_RETRY = "Düzelince yeniden yanıtla."
_RETRY_FIRST = "Memnuniyetle yardımcı olurum."
_RETRY_TAIL = "İkinci açıklamayı da birlikte gözden geçirebiliriz."



class Observation:
    def __init__(self) -> None:
        self.catalog = []
        self.generated = []
        self.generated_after_check = []
        self.synthesized = []
        self.old_provider_closed = asyncio.Event()
        self.release_formatted_tail = asyncio.Event()
        self.release_explanation_audio = asyncio.Event()
        self.retry_sent_terminal = False

    def snapshot(self):
        return {
            "catalog_connection_count": len(set(self.catalog)),
            "catalog_checks": len(self.catalog),
            "reused": [port == self.catalog[index - 1] for port, index in
                       zip(self.generated, self.generated_after_check, strict=True)],
            "requests": len(self.generated),
            "retired": self.old_provider_closed.is_set(),
            "formatted_tail_released": self.release_formatted_tail.is_set(),
            "explanation_audio_released": self.release_explanation_audio.is_set(),
            "retry_sent_terminal": self.retry_sent_terminal,
            "speech": self.synthesized,
        }


def daemon(evidence: Observation) -> FastAPI:
    app = FastAPI()

    @app.get("/api/tags")
    async def tags(request: Request):
        assert request.headers.get("authorization") is None
        evidence.catalog.append(request.client.port)
        # A local installed tag is replaced once. Never infer with it or
        # believe the previous verify result still applies.
        digest = "ae" * 32 if len(evidence.catalog) == 4 else DIGEST
        return {"models": [{"name": MODEL, "model": MODEL, "size": 20_000, "digest": digest,
                            "details": {"format": "gguf"}}]}

    @app.post("/api/chat")
    async def chat(request: Request):
        assert request.headers.get("authorization") is None
        request_body = await request.json()
        assert request_body["model"] == MODEL and request_body["think"] is False
        turn = request_body["messages"][-1]
        assert turn["role"] == "user" and turn["content"] in (_FIRST, _NEXT, _RETRY)
        evidence.generated.append(request.client.port)
        evidence.generated_after_check.append(len(evidence.catalog))

        async def frames():
            if turn["content"] == _FIRST:
                try:
                    yield b'{"message":{"content":"Yarim kalan"}}\n'
                    await asyncio.Event().wait()  # No eventual EOF to rescue the client.
                finally:
                    evidence.old_provider_closed.set()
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
    def __init__(self):
        self.armed = set()

    async def consume_pcm(self, payload, *, session_id, end=False):
        first, = struct.unpack_from("<f", payload)
        if not end and first == 0:
            return {"wake_detected": False, "listening": session_id in self.armed, "transcript": ""}
        if not end:
            assert .7 < first < .8
            self.armed.add(session_id)
            return {"wake_detected": True, "listening": True, "transcript": ""}
        assert session_id in self.armed
        self.armed.discard(session_id)
        return {"wake_detected": False, "listening": False,
                "transcript": _FIRST if first < .2 else _NEXT if first < .4
                else _DRIFT if first < .6 else _RETRY}

    async def close_session(self, session_id):
        self.armed.discard(session_id)


class SyntheticSynthesis:
    def __init__(self, evidence):
        self.evidence = evidence

    async def synthesize(self, text, *, session_id):
        self.evidence.synthesized.append(text)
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
            stream.writeframes(lead + struct.pack("<h", 300) * 1024)
        return {"audio_base64": base64.b64encode(output.getvalue()).decode("ascii"),
                "mime_type": "audio/wav"}


def core(provider: str, evidence: Observation, token: str) -> FastAPI:
    os.environ.update({
        "AURA_LIVE_VOICE_LOCAL_MODEL": MODEL, "AURA_LIVE_VOICE_LOCAL_MODEL_SHA256": DIGEST,
        "AURA_LIVE_VOICE_PREWARM": "0", "AURA_TTS_PROVIDER": "piper",
        "AURA_PIPER_VOICE_PROFILE": "antalia", "AURA_TURKISH_ACOUSTIC_CHAT_ENABLED": "1",
        "AURA_CHAT_MEMORY_ENABLED": "0", "AURA_LIVE_VOICE_RESERVE_STREAM_SLOT": "1",
    })
    OfflineVoiceConfig.from_environment = classmethod(lambda cls, *args, **kwargs: object())
    app = create_api(RuntimeConfig(runtime="ollama", model="not-a-deployed-model:latest"),
                     backend_config=BackendConfig(endpoint=provider))
    app.include_router(event_router)
    app.include_router(speech_router)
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
    app.state.voice_fixture_bridge = EventBusLiveBridge(bus, broker, interval_seconds=15.0)
    app.state.speech_session_manager = FullDuplexSessionManager(
        recognizer=SyntheticRecognition(), synthesizer=SyntheticSynthesis(evidence), player=EventBusAudioPlayer(bus),
    )
    # Restricted to this loopback test process and the synthetic evidence only.
    @app.get("/api/browser-test/observation")
    async def observe(principal=Depends(authenticated_principal)):
        assert principal == "local_owner"
        return {**evidence.snapshot(), "state": app.state.speech_session_manager.snapshot().state}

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

    return app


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
