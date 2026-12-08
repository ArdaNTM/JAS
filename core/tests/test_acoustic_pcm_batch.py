"""Actual local Core HTTP with a stock-route synthetic recognizer, no devices."""
import asyncio
import base64
import struct

import httpx

from aura_core.application import speech_api
from aura_core.application.api import create_api
from aura_core.application.full_duplex_session import FullDuplexSessionManager
from aura_core.config.backend import BackendConfig
from aura_core.config.runtime import RuntimeConfig
from test_live_voice_warmup import _serve


HEADERS = {"Authorization": "Bearer " + "t" * 40}
URL = "/api/speech/sessions"


class Recognizer:
    def __init__(self):
        self.seen = []
        self.armed = False
        self.blocked = None
        self.started = asyncio.Event()
        self.closed = asyncio.Event()

    async def consume_pcm(self, audio, *, session_id, end):
        marker = struct.unpack_from("<f", audio)[0]
        self.seen.append((session_id, marker, end))
        if self.blocked:
            self.started.set()
            await self.blocked.wait()
        wake = marker == 0.5
        self.armed |= wake
        return {"wake_detected": wake, "listening": self.armed,
                "transcript": "Yeni komut." if self.armed else ""}

    async def close_session(self, presiding):
        self.armed = False
        self.closed.set()


class Player:
    async def stop(self, *, session_id):
        return None


def frame(marker, end=False):
    return {"pcm_base64": base64.b64encode(struct.pack("<f", marker) * 1600).decode(), "end": end}


def packet(*frames, sid="test", confirmed=True):
    return {"session_id": sid, "confirmed": confirmed, "frames": frames}


def make_app(monkeypatch, provider):
    app = create_api(RuntimeConfig(runtime="ollama", model="fixture"),
                     backend_config=BackendConfig(endpoint="http://127.0.0.1:30111"))
    app.state.http_bearer_token = "t" * 40
    app.state.http_principal_id = "local_owner"
    app.state.speech_session_manager = FullDuplexSessionManager(
        recognizer=provider, synthesizer=None, player=Player(),
    )
    app.include_router(speech_api.router)
    monkeypatch.setattr(speech_api, "_voice_readiness", lambda _: {"local_acoustic_conversation_available": True})
    return app


async def open_session(client, acoustic=True):
    return await client.post(URL, headers=HEADERS, json={"session_id": "test", "confirmed": True,
                             "acoustic_chat": acoustic})


def test_socket_requires_negotiated_scope_and_checks_entire_packet_before_forwarding(monkeypatch):
    async def verify():
        provider = Recognizer()
        async with _serve(make_app(monkeypatch, provider)) as base, httpx.AsyncClient(
                base_url=base, trust_env=False, timeout=3) as client:
            same = packet(frame(.5), frame(.25, end=True))
            assert (await client.post(URL + "/pcm-batch", json=same)).status_code == 401
            ordinary = await open_session(client, False)
            assert ordinary.status_code == 200 and "pcm_batch_max" not in ordinary.json()
            assert (await client.post(URL + "/pcm-batch", headers=HEADERS, json=same)).status_code == 403
            assert (await client.delete(URL + "/test", headers=HEADERS)).status_code == 200
            assert (await open_session(client)).json()["pcm_batch_max"] == 3
            for body, status in (
                (packet(frame(.5), frame(.25), sid="foreign"), 404),
                (packet(frame(.5), frame(.25), confirmed=False), 403),
                (packet(frame(.5), frame(.25), confirmed="true"), 422),
                (packet(frame(.5, end=True), frame(.25)), 422),
                (packet(frame(.5), frame(float("nan"))), 422),
                (packet(frame(.5), frame(1.5)), 422),
                (packet(frame(.5), frame(.25), frame(.25), frame(.25)), 413),
            ):
                answer = await client.post(URL + "/pcm-batch", headers=HEADERS, json=body)
                assert answer.status_code == status
                assert body["frames"][0]["pcm_base64"] not in answer.text
                assert provider.seen == []
            result = await client.post(URL + "/pcm-batch", headers=HEADERS, json=same)
            assert result.json() == {"session_id": "test", "frames": [
                {"wake_detected": True, "listening": True, "transcript": "", "complete": False},
                {"wake_detected": False, "listening": True, "transcript": "Yeni komut.", "complete": True},
            ]}
            assert provider.seen == [("test", .5, False), ("test", .25, True)]

    asyncio.run(verify())


def test_overlapping_pcm_rejected_and_closing_exact_capture_fences_old_result(monkeypatch):
    async def verify():
        provider = Recognizer()
        async with _serve(make_app(monkeypatch, provider)) as base, httpx.AsyncClient(
                base_url=base, trust_env=False, timeout=3) as client:
            assert (await open_session(client)).status_code == 200
            provider.blocked = asyncio.Event()
            offered = packet(frame(.5), frame(.25, end=True))
            old = asyncio.create_task(client.post(URL + "/pcm-batch", headers=HEADERS, json=offered))
            try:
                await asyncio.wait_for(provider.started.wait(), 1)
                assert (await client.post(URL + "/pcm-batch", headers=HEADERS, json=offered)).status_code == 409
                assert (await client.post(URL + "/pcm", headers=HEADERS,
                                          json={"session_id": "test", **frame(.125)})).status_code == 409
                closing = asyncio.create_task(client.delete(URL + "/test", headers=HEADERS))
                async with asyncio.timeout(1):
                    while True:
                        denied = await client.post(URL + "/pcm-batch", headers=HEADERS, json=offered)
                        if denied.status_code in {403, 404}:
                            break
                        assert denied.status_code == 409
                assert not closing.done()
                provider.blocked.set()
                assert (await old).status_code == 409
                assert (await closing).status_code == 200
                assert provider.closed.is_set()
                assert provider.seen == [("test", .5, False)]
                assert (await open_session(client)).status_code == 200
                fresh = await client.post(URL + "/pcm-batch", headers=HEADERS,
                                          json=packet(frame(.125), frame(.25, end=True)))
                assert fresh.json()["frames"][-1]["transcript"] == ""
            finally:
                provider.blocked.set()
                await asyncio.gather(old, return_exceptions=True)

    asyncio.run(verify())
