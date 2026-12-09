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


def test_chunked_http_body_is_rejected_before_decoder_and_legacy_can_still_send_one_frame(monkeypatch):
    async def verify():
        provider = Recognizer()

        async def oversized_stream():
            for _ in range(7):
                yield b" " * 4096

        async with _serve(make_app(monkeypatch, provider)) as base, httpx.AsyncClient(
                base_url=base, trust_env=False, timeout=3) as client:
            assert (await open_session(client)).status_code == 200
            too_big = await client.post(URL + "/pcm-batch", headers={**HEADERS, "Content-Type": "application/json"},
                                        content=oversized_stream())
            assert too_big.status_code == 413
            assert not provider.seen
            first = await client.post(URL + "/pcm", headers=HEADERS,
                                      json={"session_id": "test", **frame(.5)})
            assert first.status_code == 200 and first.json()["wake_detected"] is True
            assert first.json()["transcript"] == ""  # partial stays process-local.
            second = await client.post(URL + "/pcm-batch", headers=HEADERS,
                                       json=packet(frame(.125), frame(.25, end=True)))
            assert second.json()["frames"][-1]["transcript"] == "Yeni komut."
            assert provider.seen == [("test", .5, False), ("test", .125, False), ("test", .25, True)]

    asyncio.run(verify())


def test_nonlocal_caller_cannot_pass_negotiated_pcm_check(monkeypatch):
    async def verify():
        provider = Recognizer()
        app = make_app(monkeypatch, provider)
        async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app, client=("127.0.0.1", 54321)),
                base_url="http://127.0.0.1") as local:
            assert (await open_session(local)).json()["pcm_batch_max"] == 3
        async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app, client=("192.0.2.5", 54321)),
                base_url="http://127.0.0.1") as remote:
            response = await remote.post(URL + "/pcm-batch", headers=HEADERS,
                                         json=packet(frame(.5), frame(.25, end=True)))
            assert response.status_code == 403
        assert provider.seen == []

    asyncio.run(verify())


def test_stalled_local_body_expires_without_partial_decoding_or_disturbing_session(monkeypatch, caplog):
    """Use a real socket that deliberately does not finish sending the request."""
    from urllib.parse import urlsplit

    monkeypatch.setattr(speech_api, "_PCM_BATCH_RECEIPT_SECONDS", .15)
    sentinel = b'{"sentinel":"synthetic-private-audio-fixture","frames":['

    async def verify():
        provider = Recognizer()
        async with _serve(make_app(monkeypatch, provider)) as base, httpx.AsyncClient(
                base_url=base, trust_env=False, timeout=3) as client:
            assert (await open_session(client)).json()["pcm_batch_max"] == 3
            local = urlsplit(base)
            reader, writer = await asyncio.open_connection(local.hostname, local.port)
            try:
                writer.write((
                    f"POST {URL}/pcm-batch HTTP/1.1\r\nHost: {local.netloc}\r\n"
                    f"Authorization: {HEADERS['Authorization']}\r\n"
                    "Content-Type: application/json\r\nContent-Length: 13000\r\nConnection: close\r\n\r\n"
                ).encode() + sentinel)
                await writer.drain()
                # Nothing else is uploaded. The server must answer on its own
                # deadline, rather than only when the test client gives up.
                async with asyncio.timeout(2):
                    status = await reader.readline()
                    response = await reader.read()
                assert b" 408 " in status
                assert "Akustik ses paketi zamanında ulaşmadı.".encode() in response
                assert sentinel not in response
                assert provider.seen == []
            finally:
                writer.close()
                await writer.wait_closed()
            following = await client.post(URL + "/pcm-batch", headers=HEADERS,
                                          json=packet(frame(.5), frame(.25, end=True)))
            assert following.status_code == 200
            assert following.json()["frames"][-1]["transcript"] == "Yeni komut."
            assert provider.seen == [("test", .5, False), ("test", .25, True)]

    # Include requests and error logs in the non-reflection check.
    with caplog.at_level("INFO"):
        asyncio.run(verify())
    assert "synthetic-private-audio-fixture" not in caplog.text


def test_disconnect_during_pcm_receipt_does_not_decode_or_publish(monkeypatch):
    async def verify():
        provider = Recognizer()
        app = make_app(monkeypatch, provider)
        async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app, client=("127.0.0.1", 54321)),
                base_url="http://127.0.0.1") as client:
            assert (await open_session(client)).json()["pcm_batch_max"] == 3

        request = httpx.Request("POST", f"http://127.0.0.1{URL}/pcm-batch", headers=HEADERS)
        scope = {"type": "http", "asgi": {"version": "3.0", "spec_version": "2.4"},
                 "http_version": "1.1", "method": "POST", "scheme": "http",
                 "path": request.url.path, "raw_path": request.url.raw_path,
                 "query_string": b"", "root_path": "", "headers": request.headers.raw,
                 "client": ("127.0.0.1", 54321), "server": ("127.0.0.1", 80)}
        inbound = iter([{"type": "http.request", "body": b'{"frames":[', "more_body": True},
                        {"type": "http.disconnect"}])
        sent = []

        async def receive():
            return next(inbound, {"type": "http.disconnect"})

        async def send(message):
            sent.append(message)

        await asyncio.wait_for(app(scope, receive, send), 1)
        assert provider.seen == []
        assert any(row.get("status") == 400 for row in sent)

    asyncio.run(verify())


def test_confirmed_single_pcm_matches_batch_validation_and_refreshes_exact_acoustic_slot(monkeypatch):
    from aura_core.application.assistant_stream_capacity import AssistantStreamCapacity

    async def verify():
        provider = Recognizer()
        app = make_app(monkeypatch, provider)
        gate = AssistantStreamCapacity(lease_seconds=.35)
        app.state.assistant_stream_gate = gate
        async with _serve(app) as base, httpx.AsyncClient(
                base_url=base, trust_env=False, timeout=3) as client:
            assert (await open_session(client)).json()["pcm_batch_max"] == 3
            # Startup ACK alone must leave written work unthrottled.
            first_writer = await gate.acquire(voice=False)
            already_in_flight = await asyncio.wait_for(gate.acquire(voice=False), 1)
            packet_started = await client.post(URL + "/pcm", headers=HEADERS, json={
                "session_id": "test", "confirmed": True, **frame(.125),
            })
            assert packet_started.status_code == 200 and not already_in_flight._released
            already_in_flight.release()
            second_writer = asyncio.create_task(gate.acquire(voice=False))
            try:
                # Continuously valid 100 ms single frame requests do not need
                # enough backlog to form a batch to renew the existing slot.
                for _ in range(6):
                    answer = await client.post(URL + "/pcm", headers=HEADERS, json={
                        "session_id": "test", "confirmed": True, **frame(.125),
                    })
                    assert answer.json() == {"session_id": "test", "complete": False,
                                             "wake_detected": False, "listening": False, "transcript": ""}
                    await asyncio.sleep(.075)
                assert not second_writer.done()
                voice = await asyncio.wait_for(gate.acquire(voice=True), .2)
                voice.release()
                assert len(provider.seen) == 7

                # Bad, foreign and unconfirmed packets never sustain the
                # owner's reservation. Unconfirmed valid single frames
                # remain interoperable with earlier local clients.
                bad_frames = [frame(float("nan")), frame(float("inf")), frame(1.251),
                              {"pcm_base64": "AA==", "end": False}]
                for offer in bad_frames:
                    assert (await client.post(URL + "/pcm", headers=HEADERS, json={
                        "session_id": "test", "confirmed": True, **offer,
                    })).status_code == 422
                assert (await client.post(URL + "/pcm", headers=HEADERS, json={
                    "session_id": "old", "confirmed": True, **frame(.125),
                })).status_code == 404
                assert len(provider.seen) == 7
                for _ in range(6):
                    assert (await client.post(URL + "/pcm", headers=HEADERS, json={
                        "session_id": "test", **frame(.125),
                    })).status_code == 200
                    await asyncio.sleep(.065)
                released = await asyncio.wait_for(second_writer, .2)
                released.release()
                assert (await client.delete(URL + "/test", headers=HEADERS)).status_code == 200
            finally:
                first_writer.release()
                if not second_writer.done():
                    second_writer.cancel()
                    await asyncio.gather(second_writer, return_exceptions=True)

    asyncio.run(verify())
