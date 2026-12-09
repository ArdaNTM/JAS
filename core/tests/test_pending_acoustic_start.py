"""Actual authenticated local speech routes with held preparation, never a microphone."""
from __future__ import annotations

import asyncio

import httpx
import pytest

from aura_core.application.assistant_stream_capacity import AssistantStreamCapacity
from test_acoustic_pcm_batch import HEADERS, URL, Recognizer, frame, make_app, packet
from test_live_voice_warmup import _serve


class NativeSetup(Recognizer):
    def __init__(self):
        super().__init__()
        self.calls = 0
        self.entered = asyncio.Event()
        self.release = asyncio.Event()

    async def prepare(self):
        self.calls += 1
        if self.calls == 1:
            self.entered.set()
            await self.release.wait()


class ConfirmedModel:
    def __init__(self, *, held: bool):
        self.calls = 0
        self.held = held
        self.entered = asyncio.Event()
        self.release = asyncio.Event()

    async def verify_installed(self):
        self.calls += 1
        if self.held and self.calls == 1:
            self.entered.set()
            await self.release.wait()
        return True


class TracedCapacity(AssistantStreamCapacity):
    def __init__(self):
        super().__init__()
        self.reserved = []

    def reserve_for_acoustic(self, session_id):
        self.reserved.append(session_id)
        super().reserve_for_acoustic(session_id)


class TracedWarmup:
    def __init__(self):
        self.started = []
        self.canceled = []

    def start(self, session_id):
        self.started.append(session_id)

    def cancel_nowait(self, session_id):
        self.canceled.append(session_id)
        return None


async def open_voice(client, session_id, *, confirmed=True):
    return await client.post(URL, headers=HEADERS, json={
        "session_id": session_id, "confirmed": confirmed, "acoustic_chat": True,
    })


async def send_quiet_frame(client, session_id):
    return await client.post(URL + "/pcm", headers=HEADERS, json={
        "session_id": session_id, "confirmed": True, **frame(0),
    })


@pytest.mark.parametrize("held_stage", ["local-catalog", "recognizer"])
def test_retiring_exact_inflight_start_prevents_old_commit_and_unblocks_replacement(monkeypatch, held_stage):
    async def check():
        recognition = NativeSetup() if held_stage == "recognizer" else Recognizer()
        model = ConfirmedModel(held=held_stage == "local-catalog")
        held = model if held_stage == "local-catalog" else recognition
        app = make_app(monkeypatch, recognition)
        manager = app.state.speech_session_manager
        app.state.live_voice_model_profile = model
        app.state.live_voice_warmup = warmer = TracedWarmup()
        app.state.assistant_stream_gate = capacity = TracedCapacity()
        async with _serve(app) as base, httpx.AsyncClient(base_url=base, trust_env=False, timeout=4) as client:
            # Unknown or unconfirmed IDs never gain a pending reservation.
            assert (await open_voice(client, "never-consented", confirmed=False)).status_code == 409
            assert (await client.delete(URL + "/never-consented", headers=HEADERS)).status_code == 404
            prior = asyncio.create_task(open_voice(client, "old"))
            replacement = None
            try:
                await asyncio.wait_for(held.entered.wait(), 1)
                assert manager.snapshot().state == "idle"
                assert not capacity.reserved and not warmer.started
                assert (await client.delete(URL + "/old")).status_code == 401
                assert (await client.delete(URL + "/not-old", headers=HEADERS)).status_code == 404
                retired = await client.delete(URL + "/old", headers=HEADERS)
                assert retired.status_code == 200 and retired.json() == {"session_id": "old", "state": "idle"}
                assert not prior.done()
                assert not manager.permits_pcm_batch("old")
                assert not capacity.reserved and not warmer.started and not warmer.canceled
                assert (await client.post(URL + "/pcm-batch", headers=HEADERS,
                                          json=packet(frame(.5), frame(.25), sid="old"))).status_code == 404

                replacement = asyncio.create_task(open_voice(client, "new"))
                async with asyncio.timeout(1):
                    while model.calls != 2:
                        await asyncio.sleep(.01)
                if held_stage == "recognizer":
                    assert not replacement.done()
                    assert manager.snapshot().state == "idle", "held native work may still own its mutex, not the live slot"
                    overflow = await open_voice(client, "third")
                    assert overflow.status_code == 409
                    assert model.calls == 2, "bounded admission must precede catalog work"
                else:
                    assert (await replacement).status_code == 200, "a revoked catalog read cannot block approved replacement"
                    assert manager.snapshot().session_id == "new"
            finally:
                held.release.set()
                results = await asyncio.gather(prior, *([replacement] if replacement else []), return_exceptions=True)
            older, newer = results
            assert older.status_code == 409
            assert newer.status_code == 200 and newer.json()["acoustic_start_ready"] == 1
            assert manager.snapshot().session_id == "new"
            assert capacity.reserved == warmer.started == []
            assert (await send_quiet_frame(client, "new")).status_code == 200
            assert capacity.reserved == warmer.started == ["new"]
            assert warmer.canceled == []
            assert (await client.delete(URL + "/old", headers=HEADERS)).status_code == 404
            assert manager.permits_pcm_batch("new")
            assert (await client.delete(URL + "/new", headers=HEADERS)).status_code == 200
            assert manager.snapshot().state == "idle"
            assert warmer.canceled == ["new"]

    asyncio.run(check())


def test_two_retired_starts_remain_bounded_until_native_setup_returns(monkeypatch):
    async def check():
        recognition = NativeSetup()
        model = ConfirmedModel(held=False)
        app = make_app(monkeypatch, recognition)
        manager = app.state.speech_session_manager
        app.state.live_voice_model_profile = model
        capacity = TracedCapacity()
        app.state.assistant_stream_gate = capacity
        async with _serve(app) as base, httpx.AsyncClient(base_url=base, trust_env=False, timeout=4) as client:
            first = asyncio.create_task(open_voice(client, "first"))
            second = None
            try:
                await asyncio.wait_for(recognition.entered.wait(), 1)
                duplicate = await open_voice(client, "first")
                assert duplicate.status_code == 409 and model.calls == 1
                assert (await client.delete(URL + "/first", headers=HEADERS)).status_code == 200
                second = asyncio.create_task(open_voice(client, "second"))
                async with asyncio.timeout(1):
                    while model.calls != 2:
                        await asyncio.sleep(.01)
                assert (await client.delete(URL + "/second", headers=HEADERS)).status_code == 200
                # Cancellation may not free admission for unlimited queued
                # requests while an exact native setup still owns the mutex.
                assert (await open_voice(client, "third")).status_code == 409
                assert model.calls == 2 and recognition.calls == 1
                assert not capacity.reserved and manager.snapshot().state == "idle"
            finally:
                recognition.release.set()
                results = await asyncio.gather(first, *([second] if second else []), return_exceptions=True)
            assert [response.status_code for response in results] == [409, 409]
            assert recognition.calls == 1, "an already revoked queued start must never ask native setup again"
            assert manager.snapshot().state == "idle" and not capacity.reserved
            genuine = await open_voice(client, "third")
            assert genuine.status_code == 200 and capacity.reserved == []
            assert (await send_quiet_frame(client, "third")).status_code == 200
            assert capacity.reserved == ["third"]
            assert (await client.delete(URL + "/second", headers=HEADERS)).status_code == 404
            assert manager.snapshot().session_id == "third"
            assert (await client.delete(URL + "/third", headers=HEADERS)).status_code == 200

    asyncio.run(check())


def test_pending_setup_retirement_matches_principal_and_generation(monkeypatch):
    async def check():
        recognition = NativeSetup()
        app = make_app(monkeypatch, recognition)
        manager = app.state.speech_session_manager
        async with _serve(app) as base, httpx.AsyncClient(base_url=base, trust_env=False, timeout=4) as client:
            first = asyncio.create_task(open_voice(client, "original"))
            try:
                await asyncio.wait_for(recognition.entered.wait(), 1)
                # The configuration normally fixes one authenticated owner;
                # the lower-level lease still cannot be revoked by another
                # principal if the service's configuration changes mid-wait.
                app.state.http_principal_id = "different_owner"
                assert (await client.delete(URL + "/original", headers=HEADERS)).status_code == 404
                app.state.http_principal_id = "local_owner"
            finally:
                recognition.release.set()
                opened = await first
            assert opened.status_code == 200 and manager.snapshot().session_id == "original"
            assert (await client.delete(URL + "/original", headers=HEADERS)).status_code == 200
            assert manager.snapshot().state == "idle"

    asyncio.run(check())


def test_failed_model_check_does_not_keep_pending_acoustic_admission(monkeypatch):
    class RejectOnce:
        def __init__(self):
            self.calls = 0

        async def verify_installed(self):
            self.calls += 1
            return self.calls > 1

    async def check():
        app = make_app(monkeypatch, Recognizer())
        app.state.live_voice_model_profile = model = RejectOnce()
        async with _serve(app) as base, httpx.AsyncClient(base_url=base, trust_env=False, timeout=4) as client:
            denied = await open_voice(client, "invalid-first-check")
            assert denied.status_code == 409
            assert denied.json()["detail"]["code"] == "live_voice_model_unverified"
            assert (await client.delete(URL + "/invalid-first-check", headers=HEADERS)).status_code == 404
            opened = await open_voice(client, "verified-next-check")
            assert opened.status_code == 200 and model.calls == 2
            assert (await client.delete(URL + "/verified-next-check", headers=HEADERS)).status_code == 200

    asyncio.run(check())


@pytest.mark.parametrize("held_stage", ["local-catalog", "recognizer"])
def test_disconnected_tcp_starter_cannot_publish_or_keep_next_tab_closed(monkeypatch, held_stage):
    import json
    from urllib.parse import urlsplit

    async def check():
        recognition = NativeSetup() if held_stage == "recognizer" else Recognizer()
        model = ConfirmedModel(held=held_stage == "local-catalog")
        held = model if held_stage == "local-catalog" else recognition
        app = make_app(monkeypatch, recognition)
        manager = app.state.speech_session_manager
        app.state.live_voice_model_profile = model
        app.state.live_voice_warmup = warmer = TracedWarmup()
        app.state.assistant_stream_gate = capacity = TracedCapacity()
        original_ended = asyncio.Event()
        streamed_events = []
        real_emit = manager._emit

        def emit(event, extra):
            streamed_events.append((event, manager.snapshot().session_id))
            real_emit(event, extra)

        monkeypatch.setattr(manager, "_emit", emit)

        async def record_original(scope, receive, send):
            try:
                await app(scope, receive, send)
            finally:
                if scope["type"] == "http" and (b"x-test-request", b"closed-tab") in scope["headers"]:
                    original_ended.set()

        async with _serve(record_original) as base, httpx.AsyncClient(
            base_url=base, trust_env=False, timeout=4,
        ) as client:
            url = urlsplit(base)
            _, socket = await asyncio.open_connection(url.hostname, url.port)
            blob = json.dumps({"session_id": "closed-tab", "confirmed": True, "acoustic_chat": True}).encode()
            auth = "\r\n".join(f"{key}: {value}" for key, value in HEADERS.items())
            socket.write((f"POST {URL} HTTP/1.1\r\nHost: {url.netloc}\r\n{auth}\r\n"
                          f"X-Test-Request: closed-tab\r\nContent-Type: application/json\r\n"
                          f"Content-Length: {len(blob)}\r\n\r\n").encode() + blob)
            await socket.drain()
            try:
                await asyncio.wait_for(held.entered.wait(), 2)
                assert manager.snapshot().state == "idle"
                # Actual TCP loss, with no DELETE and no replacement credentials in this request.
                socket.close()
                await socket.wait_closed()
                # The healthy socket queues a genuinely new checked admission even though
                # native setup still owns its mutex. Poll only while real transport delivery
                # has not yet been observed by the route, not for successful setup itself.
                async def next_open():
                    while True:
                        opened = await open_voice(client, "new-tab")
                        if opened.status_code != 409:
                            return opened
                        assert "hazırlığı hâlâ bekliyor" in opened.text, opened.text
                        await asyncio.sleep(.01)

                replacement = asyncio.create_task(next_open())
                try:
                    async with asyncio.timeout(.6):
                        while model.calls < 2:
                            await asyncio.sleep(.01)
                    assert not manager.permits_pcm_batch("closed-tab")
                    assert not original_ended.is_set(), "disconnect must not cancel the underlying work"
                    assert not warmer.started or warmer.started == ["new-tab"]
                finally:
                    held.release.set()
                    if not replacement.done():
                        try:
                            opened = await asyncio.wait_for(replacement, 3)
                        except (TimeoutError, AssertionError):
                            replacement.cancel()
                            await asyncio.gather(replacement, return_exceptions=True)
                            raise
                    else:
                        opened = replacement.result()
                await asyncio.wait_for(original_ended.wait(), 2)
                assert opened.status_code == 200 and opened.json()["acoustic_start_ready"] == 1
                assert manager.snapshot().session_id == "new-tab"
                assert warmer.started == capacity.reserved == []
                assert (await send_quiet_frame(client, "new-tab")).status_code == 200
                assert warmer.started == capacity.reserved == ["new-tab"]
                assert [sid for event, sid in streamed_events if event == "SpeechSessionStarted"] == ["new-tab"]
                assert (await client.delete(URL + "/closed-tab", headers=HEADERS)).status_code == 404
                assert (await client.delete(URL + "/new-tab", headers=HEADERS)).status_code == 200
            finally:
                held.release.set()
                if not socket.is_closing():
                    socket.close()
                    await socket.wait_closed()

    asyncio.run(check())


@pytest.mark.parametrize("retirement", ["owner-delete", "socket-disconnect"])
def test_retired_stock_catalog_connections_close_before_next_start(monkeypatch, retirement):
    """Retirement releases both the Core admission and the real upstream GET."""
    import json
    from urllib.parse import urlsplit

    from fastapi import FastAPI
    from fastapi.responses import StreamingResponse
    from aura_core.application import installed_voice_model
    from test_installed_voice_model import configured, model_row

    # Distinguish cancellation from the stock short catalog deadline:
    # without explicit retirement the real upstream stays open for this check.
    monkeypatch.setattr(installed_voice_model, "_CHECK_SECONDS", 3.0)

    async def check():
        app = make_app(monkeypatch, Recognizer())
        upstream = FastAPI()
        entered = [asyncio.Event(), asyncio.Event()]
        disconnected = [asyncio.Event(), asyncio.Event()]
        release = asyncio.Event()
        calls = []

        @upstream.get("/api/tags")
        async def catalog():
            index = len(calls)
            calls.append(index)
            if index >= 2:
                return {"models": [model_row()]}

            async def hold():
                try:
                    # Prove the old response transport is closed while an
                    # incomplete catalog could not have validated anything.
                    entered[index].set()
                    yield b'{"models":'
                    await release.wait()
                    yield b"[]}"
                finally:
                    disconnected[index].set()

            return StreamingResponse(hold(), media_type="application/json")

        manager = app.state.speech_session_manager
        app.state.live_voice_warmup = warmer = TracedWarmup()
        async with _serve(upstream) as model_base, _serve(app) as base, httpx.AsyncClient(
            base_url=base, trust_env=False, timeout=4,
        ) as client:
            app.state.live_voice_model_profile = configured(model_base)
            endpoint = urlsplit(base)
            try:
                for index in range(2):
                    name = f"old-{index}"
                    if retirement == "owner-delete":
                        previous = asyncio.create_task(open_voice(client, name))
                        try:
                            await asyncio.wait_for(entered[index].wait(), 1)
                            stopped = await client.delete(URL + "/" + name, headers=HEADERS)
                            assert stopped.status_code == 200
                            await asyncio.wait_for(disconnected[index].wait(), 1)
                            assert (await previous).status_code == 409
                        finally:
                            if not previous.done():
                                release.set()
                            await previous
                    else:
                        _, sender = await asyncio.open_connection(endpoint.hostname, endpoint.port)
                        try:
                            data = json.dumps({
                                "session_id": name, "confirmed": True, "acoustic_chat": True,
                            }).encode()
                            header = HEADERS["Authorization"]
                            sender.write((
                                f"POST {URL} HTTP/1.1\r\nHost: {endpoint.netloc}\r\n"
                                f"Authorization: {header}\r\nContent-Type: application/json\r\n"
                                f"Content-Length: {len(data)}\r\n\r\n"
                            ).encode() + data)
                            await sender.drain()
                            await asyncio.wait_for(entered[index].wait(), 1)
                        finally:
                            sender.close()
                            await sender.wait_closed()
                        await asyncio.wait_for(disconnected[index].wait(), 1)

                assert not release.is_set()
                assert manager.snapshot().state == "idle"
                replacement = await open_voice(client, "verified-next")
                assert replacement.status_code == 200 and replacement.json()["acoustic_start_ready"] == 1
                assert calls == [0, 1, 2]
                assert not warmer.started
                assert (await send_quiet_frame(client, "verified-next")).status_code == 200
                assert warmer.started == ["verified-next"]
                assert (await client.delete(URL + "/verified-next", headers=HEADERS)).status_code == 200
            finally:
                release.set()

    asyncio.run(check())


@pytest.mark.parametrize("lane", ["single", "batch"])
def test_only_first_confirmed_delivered_pcm_activates_headroom_and_optional_warm(monkeypatch, lane):
    async def check():
        recognition = Recognizer()
        app = make_app(monkeypatch, recognition)
        manager = app.state.speech_session_manager
        app.state.live_voice_warmup = warmer = TracedWarmup()
        app.state.assistant_stream_gate = capacity = TracedCapacity()
        async with _serve(app) as base, httpx.AsyncClient(base_url=base, trust_env=False, timeout=4) as client:
            assert (await open_voice(client, "old")).status_code == 200
            assert warmer.started == capacity.reserved == [], "an undelivered capture must not start optional work"
            one = await capacity.acquire(voice=False)
            two = await asyncio.wait_for(capacity.acquire(voice=False), 1)
            two.release()
            one.release()
            assert (await client.delete(URL + "/old", headers=HEADERS)).status_code == 200
            assert (await open_voice(client, "active")).status_code == 200
            invalid = await client.post(URL + "/pcm-batch", headers=HEADERS,
                                        json=packet(frame(.125), frame(float("nan")), sid="active"))
            assert invalid.status_code == 422
            unknown = await client.post(URL + "/pcm", headers=HEADERS,
                                        json={"session_id": "old", "confirmed": True, **frame(.125)})
            assert unknown.status_code == 404
            discard = await client.post(URL + "/pcm", headers=HEADERS,
                                        json={"session_id": "active", "confirmed": True, "discard": True})
            assert discard.status_code == 200
            unconfirmed = await client.post(URL + "/pcm", headers=HEADERS,
                                          json={"session_id": "active", "confirmed": False, **frame(.125)})
            assert unconfirmed.status_code == 200
            assert (await client.post(URL + "/pcm", headers=HEADERS,
                                      json={"session_id": "active", "confirmed": "true", **frame(.125)})).status_code == 422
            assert warmer.started == capacity.reserved == []
            before = len(recognition.seen)
            # Stall the native decoder to distinguish a request offered from
            # one accepted in the still-current, exact capture.
            recognition.blocked = asyncio.Event()
            if lane == "single":
                tail = "/pcm"
                data = {"session_id": "active", "confirmed": True, **frame(.125)}
            else:
                tail = "/pcm-batch"
                data = packet(frame(.125), frame(.25), sid="active")
            accepted = asyncio.create_task(client.post(URL + tail, headers=HEADERS, json=data))
            try:
                await asyncio.wait_for(recognition.started.wait(), 1)
                assert warmer.started == capacity.reserved == []
            finally:
                recognition.blocked.set()
                sent = await accepted
            assert sent.status_code == 200
            assert warmer.started == capacity.reserved == ["active"]
            assert len(recognition.seen) == before + (1 if lane == "single" else 2)
            extras = await client.post(URL + tail, headers=HEADERS, json=data)
            assert extras.status_code == 200
            assert warmer.started == capacity.reserved == ["active"]
            assert (await client.delete(URL + "/active", headers=HEADERS)).status_code == 200
            assert manager.snapshot().state == "idle"
            assert capacity._acoustic_session is None

    asyncio.run(check())


def test_first_confirmed_packet_does_not_preempt_occupied_live_lane(monkeypatch):
    from types import SimpleNamespace

    async def check():
        app = make_app(monkeypatch, Recognizer())
        app.state.live_voice_warmup = warmer = TracedWarmup()
        app.state.assistant_stream_gate = capacity = TracedCapacity()
        app.state.live_voice_turns = active = SimpleNamespace(occupied=True)
        async with _serve(app) as base, httpx.AsyncClient(base_url=base, trust_env=False, timeout=4) as client:
            assert (await open_voice(client, "occupied")).status_code == 200
            assert (await send_quiet_frame(client, "occupied")).status_code == 200
            assert capacity.reserved == ["occupied"]
            assert warmer.started == []
            # Later PCM can keep its own headroom, not revive a preparation
            # that already yielded to an actively served turn.
            active.occupied = False
            assert (await send_quiet_frame(client, "occupied")).status_code == 200
            assert capacity.reserved == ["occupied"]
            assert warmer.started == []
            assert (await client.delete(URL + "/occupied", headers=HEADERS)).status_code == 200
            assert (await open_voice(client, "fresh")).status_code == 200
            assert (await send_quiet_frame(client, "fresh")).status_code == 200
            assert warmer.started == ["fresh"]
            assert (await client.delete(URL + "/fresh", headers=HEADERS)).status_code == 200

    asyncio.run(check())


@pytest.mark.parametrize("existing", ["acoustic", "ordinary", "closing"])
def test_busy_live_slot_rejects_redundant_catalog_work_before_admission(monkeypatch, existing):
    """Actual local HTTP catalog and speech routes; no microphone or model inference."""
    from fastapi import FastAPI
    from test_installed_voice_model import configured, model_row

    class HoldClose(Recognizer):
        def __init__(self):
            super().__init__()
            self.entered = asyncio.Event()
            self.release = asyncio.Event()

        async def close_session(self, session_id):
            self.entered.set()
            await self.release.wait()

    async def check():
        recognition = HoldClose() if existing == "closing" else Recognizer()
        app = make_app(monkeypatch, recognition)
        manager = app.state.speech_session_manager
        app.state.live_voice_warmup = warmer = TracedWarmup()
        provider = FastAPI()
        calls = []

        @provider.get("/api/tags")
        async def real_catalog():
            calls.append("tags")
            return {"models": [model_row()]}

        async with _serve(provider) as endpoint, _serve(app) as base, httpx.AsyncClient(
            base_url=base, trust_env=False, timeout=4,
        ) as client:
            app.state.live_voice_model_profile = configured(endpoint)
            if existing == "ordinary":
                active = await client.post(URL, headers=HEADERS, json={
                    "session_id": "already-live", "confirmed": True, "acoustic_chat": False,
                })
                assert active.status_code == 200 and calls == []
            else:
                assert (await open_voice(client, "already-live")).status_code == 200
                assert (await send_quiet_frame(client, "already-live")).status_code == 200
                assert calls == ["tags"] and warmer.started == ["already-live"]
            before = len(calls)
            snapshot = manager.snapshot()
            closing = None
            try:
                if existing == "closing":
                    closing = asyncio.create_task(client.delete(URL+"/already-live",headers=HEADERS))
                    await asyncio.wait_for(recognition.entered.wait(), 1)
                for redundant in ("already-live", "another-tab"):
                    denied = await asyncio.wait_for(open_voice(client, redundant), 1)
                    assert denied.status_code == 409
                    assert len(calls) == before, "no repeated real GET may run"
                    assert denied.json()["detail"] == "Başka bir yerel ses oturumu açık veya kapanıyor."
                    assert denied.headers.get("x-aura-acoustic-session") == ("closing" if existing == "closing" else None)
                if existing == "closing":
                    candidate = {"session_id": "unclaimed", "confirmed": True, "acoustic_chat": True}
                    missing_auth = await client.post(URL, json=candidate)
                    unconfirmed = await client.post(URL, headers=HEADERS, json={**candidate, "confirmed": False})
                    legacy = await client.post(URL, headers=HEADERS, json={**candidate, "acoustic_chat": False})
                    off_device = httpx.ASGITransport(app=app, client=("198.51.100.10", 49000))
                    async with httpx.AsyncClient(base_url="http://127.0.0.1", transport=off_device) as other:
                        remote = await other.post(URL, headers=HEADERS, json=candidate)
                    assert [row.status_code for row in (missing_auth, unconfirmed, legacy, remote)] == [401, 409, 409, 403]
                    assert all("x-aura-acoustic-session" not in response.headers for response in (
                        missing_auth, unconfirmed, legacy, remote,
                    ))
                    assert len(calls) == before
                assert not manager._pending_acoustic_starts
                assert manager.snapshot().session_id == "already-live"
                if existing != "closing":
                    assert manager.snapshot() == snapshot
            finally:
                if closing is not None:
                    recognition.release.set()
                    assert (await closing).status_code == 200
                else:
                    assert (await client.delete(URL+"/already-live",headers=HEADERS)).status_code == 200
            assert manager.snapshot().state == "idle"
            assert (await open_voice(client, "another-tab")).status_code == 200
            assert calls == ["tags"]*(before+1)
            assert manager.permits_pcm_batch("another-tab")
            assert (await client.delete(URL+"/another-tab",headers=HEADERS)).status_code == 200

    asyncio.run(check())
