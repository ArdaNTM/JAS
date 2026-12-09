"""Authenticated HTTP proves abandoned acoustic sessions cannot reserve a local Core indefinitely."""
from __future__ import annotations

import asyncio
import base64

import httpx
import pytest

from test_acoustic_pcm_batch import HEADERS, URL, Recognizer, frame, make_app, packet
from test_live_voice_warmup import _serve
from test_pending_acoustic_start import TracedWarmup, open_voice
from aura_core.application.assistant_stream_capacity import AssistantStreamCapacity
from aura_core.application.full_duplex_session import FullDuplexSessionManager


async def eventually(predicate, timeout=4):
    async with asyncio.timeout(timeout):
        while not predicate():
            await asyncio.sleep(.01)


def make_short_app(monkeypatch, provider, *, opening=.34, active=.34):
    monkeypatch.setattr(FullDuplexSessionManager, "_ACOUSTIC_INITIAL_PACKET_SECONDS", opening, raising=False)
    monkeypatch.setattr(FullDuplexSessionManager, "_ACOUSTIC_RENEW_PACKET_SECONDS", active, raising=False)
    app = make_app(monkeypatch, provider)
    app.state.live_voice_warmup = TracedWarmup()
    # Much longer than the test. The next ordinary permit can only be
    # allocated promptly if voice transport retirement clears headroom.
    app.state.assistant_stream_gate = AssistantStreamCapacity(lease_seconds=10)
    return app


@pytest.mark.parametrize("orphaned_after_capture", [False, True])
def test_abandoned_acoustic_http_scope_expires_with_no_delete(monkeypatch, orphaned_after_capture):
    async def verify():
        provider = Recognizer()
        app = make_short_app(monkeypatch, provider, opening=9.0 if orphaned_after_capture else .34)
        manager = app.state.speech_session_manager
        gate = app.state.assistant_stream_gate
        async with _serve(app) as base, httpx.AsyncClient(base_url=base, trust_env=False, timeout=3) as client:
            response = await open_voice(client, "old-browser")
            assert response.status_code == 200 and response.json()["acoustic_start_ready"] == 1
            if orphaned_after_capture:
                silent = await client.post(URL + "/pcm-batch", headers=HEADERS,
                                           json=packet(frame(0), frame(0), sid="old-browser"))
                assert silent.status_code == 200
                assert len(provider.seen) == 2  # real production endpoint, synthetic PCM only
            ordinary = await gate.acquire(voice=False)
            queued = asyncio.create_task(gate.acquire(voice=False))
            try:
                # The completed HTTP response is followed by no traffic
                # from the owner. No explicit DELETE or socket watcher can
                # retire a session after that response.
                await asyncio.sleep(.03)
                assert queued.done() is not orphaned_after_capture
                assert app.state.live_voice_warmup.started == (["old-browser"] if orphaned_after_capture else [])
                await asyncio.wait_for(provider.closed.wait(), 1.5)
                await eventually(lambda: manager.snapshot().state == "idle")
                released = await asyncio.wait_for(queued, .5)
                released.release()
                assert app.state.live_voice_warmup.canceled == ["old-browser"]
                assert not manager.permits_pcm_batch("old-browser")
                assert not manager.snapshot().last_transcript
                stale = await client.post(URL + "/pcm-batch", headers=HEADERS,
                                          json=packet(frame(0), frame(0), sid="old-browser"))
                assert stale.status_code == 404
                replacement = await open_voice(client, "new-browser")
                assert replacement.status_code == 200
                assert (await client.delete(URL + "/new-browser", headers=HEADERS)).status_code == 200
            finally:
                if not queued.done():
                    queued.cancel()
                await asyncio.gather(queued, return_exceptions=True)
                ordinary.release()

    asyncio.run(verify())


@pytest.mark.parametrize("validity", ["valid-single", "valid-batch", "malformed", "unconfirmed", "other-session"])
def test_only_in_scope_confirmed_valid_transport_can_renew(monkeypatch, validity):
    async def verify():
        provider = Recognizer()
        app = make_short_app(monkeypatch, provider, opening=.7, active=.7)
        manager = app.state.speech_session_manager
        async with _serve(app) as base, httpx.AsyncClient(base_url=base, trust_env=False, timeout=3) as client:
            assert (await open_voice(client, "local")).status_code == 200
            for _ in range(4):
                if validity == "valid-single":
                    response = await client.post(URL + "/pcm", headers=HEADERS,
                                                 json={**frame(0), "confirmed": True, "session_id": "local"})
                elif validity == "valid-batch":
                    response = await client.post(URL + "/pcm-batch", headers=HEADERS,
                                                 json=packet(frame(0), frame(0), sid="local"))
                elif validity == "malformed":
                    response = await client.post(URL + "/pcm", headers=HEADERS,
                                                 json={**frame(0), "pcm_base64": base64.b64encode(b"oops").decode(),
                                                       "confirmed": True, "session_id": "local"})
                elif validity == "unconfirmed":
                    response = await client.post(URL + "/pcm-batch", headers=HEADERS,
                                                 json=packet(frame(0), frame(0), sid="local", confirmed=False))
                else:
                    response = await client.post(URL + "/pcm-batch", headers=HEADERS,
                                                 json=packet(frame(0), frame(0), sid="other"))
                want = {"valid-single": {200}, "valid-batch": {200}, "malformed": {404, 422},
                        "unconfirmed": {403, 404}, "other-session": {404}}
                assert response.status_code in want[validity]
                await asyncio.sleep(.23)
            if validity.startswith("valid-"):
                assert not provider.closed.is_set()
                assert manager.snapshot().session_id == "local"
                assert all(item[0] == "local" for item in provider.seen)
                assert (await client.delete(URL + "/local", headers=HEADERS)).status_code == 200
            else:
                assert not provider.seen
                await asyncio.wait_for(provider.closed.wait(), .7)
                await eventually(lambda: manager.snapshot().state == "idle")

    asyncio.run(verify())


def test_legacy_session_is_not_leased_and_explicit_close_discards_acoustic_alarm(monkeypatch):
    async def verify():
        provider = Recognizer()
        app = make_short_app(monkeypatch, provider, opening=.22, active=.22)
        async with _serve(app) as base, httpx.AsyncClient(base_url=base, trust_env=False, timeout=3) as client:
            assert (await open_voice(client, "same-id")).status_code == 200
            assert (await client.delete(URL + "/same-id", headers=HEADERS)).status_code == 200
            provider.closed.clear()
            older = await client.post(URL, headers=HEADERS,
                                      json={"session_id": "same-id", "confirmed": True, "acoustic_chat": False})
            assert older.status_code == 200 and "acoustic_start_ready" not in older.json()
            await asyncio.sleep(.35)
            assert not provider.closed.is_set()
            assert (await client.delete(URL + "/same-id", headers=HEADERS)).status_code == 200

    asyncio.run(verify())


def test_expiring_transport_fences_held_native_pcm_and_reused_exact_id(monkeypatch):
    async def verify():
        provider = Recognizer()
        app = make_short_app(monkeypatch, provider, opening=.43, active=.43)
        manager = app.state.speech_session_manager
        async with _serve(app) as base, httpx.AsyncClient(base_url=base, trust_env=False, timeout=3) as client:
            response = await open_voice(client, "reused-id")
            assert response.status_code == 200
            old = manager._acoustic_transport
            assert old is not None
            provider.blocked = asyncio.Event()
            decode = asyncio.create_task(client.post(URL + "/pcm-batch", headers=HEADERS,
                json=packet(frame(.5), frame(.25, end=True), sid="reused-id")))
            try:
                await asyncio.wait_for(provider.started.wait(), 1)
                await eventually(lambda: not manager.permits_pcm_batch("reused-id"))
                # The close fence is immediate, but the recognizer still
                # owns one in-flight frame and its native cleanup mutex.
                assert not provider.closed.is_set()
                assert not decode.done()
                fresh_while_locked = await open_voice(client, "reused-id")
                assert fresh_while_locked.status_code == 409
                assert not manager.snapshot().last_transcript
            finally:
                provider.blocked.set()
                results = await asyncio.gather(decode, return_exceptions=True)
            assert results[0].status_code == 409
            assert "transcript" not in results[0].json()
            assert provider.seen == [("reused-id", .5, False)]
            await asyncio.wait_for(provider.closed.wait(), 2)
            await eventually(lambda: manager.snapshot().state == "idle")

            renewed = await open_voice(client, "reused-id")
            assert renewed.status_code == 200 and manager._acoustic_transport is not old
            # Replaying a callback whose old deadline definitely passed
            # cannot release the freshly authorized same-ID capture.
            manager._acoustic_expiry_alarm(old)
            await asyncio.sleep(.01)
            assert manager.permits_pcm_batch("reused-id")
            silent = await client.post(URL + "/pcm-batch", headers=HEADERS,
                                       json=packet(frame(0), frame(0, end=True), sid="reused-id"))
            assert silent.status_code == 200
            assert silent.json()["frames"][-1]["transcript"] == ""
            assert app.state.live_voice_warmup.canceled == ["reused-id"]
            assert (await client.delete(URL + "/reused-id", headers=HEADERS)).status_code == 200

    asyncio.run(verify())
