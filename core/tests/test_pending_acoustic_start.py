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
            assert genuine.status_code == 200 and capacity.reserved == ["third"]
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
