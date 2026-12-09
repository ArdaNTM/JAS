"""Loopback ownership tests: a delayed cut must not touch the next real HTTP turn."""
from __future__ import annotations

import asyncio
import socket
from contextlib import asynccontextmanager
from uuid import uuid4

import httpx
import pytest
import uvicorn
from fastapi import FastAPI

from aura_core.application import speech_api
from aura_core.application.full_duplex_session import (
    EventBusAudioPlayer, FullDuplexSessionManager, ScopedCutCapacity, ScopedSpeechCutLedger,
)
from aura_core.kernel.events import EventBus


class LocalRecognition:
    async def consume_pcm(self, *args, **kwargs):
        raise AssertionError("This test captures no audio")


class LocalVoice:
    def __init__(self):
        self.started: asyncio.Queue[str] = asyncio.Queue()
        self.blocked: dict[str, asyncio.Event] = {}
        self.retired: asyncio.Queue[str] = asyncio.Queue()
        self.release_reap: dict[str, asyncio.Event] = {}
        self.finish_on_retire: set[str] = set()

    async def synthesize(self, text: str, *, session_id: str):
        self.started.put_nowait(text)
        if text in self.blocked:
            try:
                await self.blocked[text].wait()
            except asyncio.CancelledError:
                if text not in self.finish_on_retire:
                    raise
                # Emulate a provider returning a completed buffer as its
                # pending cancellation is observed at the transport edge.
            finally:
                self.retired.put_nowait(text)
                if text in self.release_reap:
                    await self.release_reap[text].wait()
        return {"audio_base64": "YQ==", "mime_type": "audio/wav"}


class WirePlayer(EventBusAudioPlayer):
    def __init__(self, bus, recorded):
        super().__init__(bus)
        self.bus = bus
        self.recorded = recorded

    async def play(self, *args, **kwargs):
        await super().play(*args, **kwargs)
        assert await self.bus.dispatch_once()

    async def stop(self, **kwargs):
        await super().stop(**kwargs)
        assert await self.bus.dispatch_once()

    async def stop_request(self, **kwargs):
        await super().stop_request(**kwargs)
        assert await self.bus.dispatch_once()


@asynccontextmanager
async def composed(monkeypatch, acoustic=True, ledger_capacity=None):
    monkeypatch.setattr(speech_api, "_voice_readiness", lambda _: {
        "local_acoustic_conversation_available": True,
    })
    events = []
    bus = EventBus()
    bus.subscribe("*", events.append)
    voice = LocalVoice()
    manager = FullDuplexSessionManager(
        recognizer=LocalRecognition(), synthesizer=voice, player=WirePlayer(bus, events),
    )
    if ledger_capacity is not None:
        manager._scoped_cuts = ScopedSpeechCutLedger(capacity=ledger_capacity)
    app = FastAPI()
    app.include_router(speech_api.router)
    app.state.speech_session_manager = manager
    app.state.http_bearer_token = token = "v" * 48
    app.state.http_principal_id = "local_owner"
    server = uvicorn.Server(uvicorn.Config(
        app, lifespan="off", log_level="error", timeout_graceful_shutdown=1,
    ))
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        job = asyncio.create_task(server.serve(sockets=[sock]))
        try:
            async with asyncio.timeout(4):
                while not server.started and not job.done():
                    await asyncio.sleep(.01)
                assert server.started
            address = f"http://127.0.0.1:{sock.getsockname()[1]}"
            async with httpx.AsyncClient(
                base_url=address, headers={"Authorization": f"Bearer {token}"},
                trust_env=False, timeout=4,
            ) as client:
                session = {"session_id": "local-acoustic-turn", "confirmed": True}
                start = await client.post("/api/speech/sessions", json={**session, "acoustic_chat": acoustic})
                assert start.status_code == 200
                assert (start.json().get("targeted_interrupt") is True) is acoustic
                yield client, manager, voice, events, session
        finally:
            for gate in [*voice.blocked.values(), *voice.release_reap.values()]:
                gate.set()
            server.should_exit = True
            await asyncio.wait_for(job, 4)


def speak(client, session, request_id, text):
    return client.post("/api/speech/sessions/speak", json={
        **session, "speech_request_id": request_id, "text": text,
    })


def cut(client, session, request_id, marker=None):
    return client.post("/api/speech/sessions/interrupt", json={
        **session, "target_speech_request_id": request_id,
        **({"interrupt_request_id": marker} if marker is not None else {}),
    })


def test_delayed_previous_cut_preserves_new_turn_and_matching_cut_stops_only_its_id(monkeypatch):
    async def scenario():
        async with composed(monkeypatch) as (client, manager, voice, events, session):
            old, fresh, final, marker = (str(uuid4()) for _ in range(4))
            assert (await speak(client, session, old, "Önceki yanıt")).status_code == 200
            assert await voice.started.get() == "Önceki yanıt"
            voice.blocked["Yeni yanıt"] = asyncio.Event()
            pending = asyncio.create_task(speak(client, session, fresh, "Yeni yanıt"))
            assert await asyncio.wait_for(voice.started.get(), 2) == "Yeni yanıt"
            before = manager.snapshot()
            stale = await cut(client, session, old)
            assert stale.status_code == 200 and stale.json()["applied"] is False
            assert manager.snapshot() == before
            assert voice.retired.empty()
            assert [event.event_type for event in events] == ["SpeechAudioReady"]

            matching = await cut(client, session, fresh, marker)
            assert matching.status_code == 200 and matching.json()["applied"] is True
            assert (await pending).status_code == 409
            assert await voice.retired.get() == "Yeni yanıt"
            assert events[-1].event_type == "SpeechAudioStop"
            assert events[-1].payload == {"session_id": session["session_id"],
                "target_speech_request_id": fresh, "interrupt_request_id": marker}
            assert (await speak(client, session, final, "Son yanıt")).status_code == 200
            assert events[-1].payload["speech_request_id"] == final

    asyncio.run(scenario())


def test_early_cut_refuses_same_late_request_without_starting_synthesis(monkeypatch):
    async def scenario():
        async with composed(monkeypatch) as (client, manager, voice, events, session):
            early = str(uuid4())
            before = manager.snapshot()
            assert (await cut(client, session, early)).json()["applied"] is False
            assert (await cut(client, session, early)).json()["applied"] is False
            delayed = await speak(client, session, early, "Kesilen yanıt")
            assert delayed.status_code == 409
            assert voice.started.empty() and not events
            assert manager.snapshot() == before
            assert (await speak(client, session, str(uuid4()), "Başka yanıt")).status_code == 200

    asyncio.run(scenario())


def test_target_is_reserved_before_reaping_previous_provider(monkeypatch):
    async def scenario():
        async with composed(monkeypatch) as (client, _manager, voice, events, session):
            old, incoming = str(uuid4()), str(uuid4())
            voice.blocked["Kapanan yanıt"] = asyncio.Event()
            voice.release_reap["Kapanan yanıt"] = asyncio.Event()
            first = asyncio.create_task(speak(client, session, old, "Kapanan yanıt"))
            assert await asyncio.wait_for(voice.started.get(), 2) == "Kapanan yanıt"
            replacing = asyncio.create_task(speak(client, session, incoming, "Bekleyen yanıt"))
            assert await asyncio.wait_for(voice.retired.get(), 2) == "Kapanan yanıt"
            selected = await cut(client, session, incoming)
            assert selected.status_code == 200 and selected.json()["applied"] is True
            voice.release_reap["Kapanan yanıt"].set()
            assert (await first).status_code == 409
            assert (await replacing).status_code in {409, 502}
            assert voice.started.empty()
            assert all(event.payload.get("speech_request_id") != incoming for event in events)
            assert events[-1].payload["target_speech_request_id"] == incoming
            assert (await speak(client, session, str(uuid4()), "Temiz yanıt")).status_code == 200

    asyncio.run(scenario())


def test_scoped_payload_requires_capability_confirmation_valid_id_and_same_session(monkeypatch):
    async def scenario():
        async with composed(monkeypatch, acoustic=False) as (client, manager, voice, events, session):
            before = manager.snapshot()
            assert (await cut(client, session, str(uuid4()))).status_code == 403
            assert manager.snapshot() == before and not events and voice.started.empty()
            legacy = await client.post("/api/speech/sessions/interrupt", json=session)
            assert legacy.status_code == 200
            assert "target_speech_request_id" not in events[-1].payload
        async with composed(monkeypatch) as (client, manager, voice, events, session):
            before = manager.snapshot()
            assert (await cut(client, {**session, "confirmed": False}, str(uuid4()))).status_code == 403
            assert (await cut(client, {**session, "session_id": "other"}, str(uuid4()))).status_code == 404
            assert (await cut(client, session, "unbounded")).status_code == 422
            assert manager.snapshot() == before and not events and voice.started.empty()

    asyncio.run(scenario())


def test_duplicate_early_cut_cannot_extend_tombstone_or_evict_peers():
    ledger = ScopedSpeechCutLedger(lifetime=3, capacity=2)
    ledger.remember("A", 0)
    ledger.remember("B", 1)
    ledger.remember("A", 2)
    with pytest.raises(ScopedCutCapacity):
        ledger.remember("C", 2)
    assert ledger.contains("A", 2.99) and ledger.contains("B", 2.99)
    assert not ledger.contains("A", 3)
    ledger.remember("C", 3)
    ledger.clear()
    assert not ledger.contains("B", 3) and not ledger.contains("C", 3)


def test_default_cut_fence_outlives_browser_reply_wait_without_retaining_history():
    ledger = ScopedSpeechCutLedger()
    ledger.remember("local-request", 0)
    assert ledger.contains("local-request", 45)
    assert ledger.contains("local-request", 119.9)
    assert not ledger.contains("local-request", 120)


def test_full_speculative_ledger_cannot_keep_an_active_reply_running(monkeypatch):
    async def scenario():
        async with composed(monkeypatch) as (client, manager, voice, events, session):
            speculative = [str(uuid4()) for _ in range(64)]
            current, unknown = str(uuid4()), str(uuid4())
            voice.blocked["Şu anki konuşma"] = asyncio.Event()
            pending = asyncio.create_task(speak(client, session, current, "Şu anki konuşma"))
            assert await asyncio.wait_for(voice.started.get(), 2) == "Şu anki konuşma"

            before = manager.snapshot()
            for request_id in speculative:
                response = await cut(client, session, request_id)
                assert response.status_code == 200 and response.json()["applied"] is False
            assert (await cut(client, session, unknown)).status_code == 409
            assert manager.snapshot() == before and not events and voice.retired.empty()

            matching = await cut(client, session, current)
            assert matching.status_code == 200 and matching.json()["applied"] is True
            assert (await pending).status_code == 409
            assert await voice.retired.get() == "Şu anki konuşma"
            for already_cut in (current, speculative[0], speculative[-1]):
                assert (await speak(client, session, already_cut, "Yeniden oynatma")).status_code == 409
            assert voice.started.empty()
            assert [event.event_type for event in events] == ["SpeechAudioStop"]
            assert events[0].payload["target_speech_request_id"] == current

            fresh = str(uuid4())
            assert (await speak(client, session, fresh, "Yeni yanıt")).status_code == 200
            assert events[-1].payload["speech_request_id"] == fresh

    asyncio.run(scenario())


def test_overflow_fences_admission_until_last_unrecorded_accepted_cut_expires():
    ledger = ScopedSpeechCutLedger(lifetime=3, capacity=2)
    ledger.remember("A", 0)
    ledger.remember("B", 0)
    ledger.remember_accepted("C", .25)
    ledger.remember_accepted("D", .5)
    ledger.check_admission("E", 1)
    ledger.remember_accepted("E", 1)
    assert ledger.contains("A", 2) and ledger.contains("D", 2)
    assert not ledger.contains("E", 2)
    with pytest.raises(ScopedCutCapacity, match="Yeni ses isteği"):
        ledger.check_admission("E", 3.99)
    with pytest.raises(ScopedCutCapacity):
        ledger.check_admission("fresh", 3.99)
    ledger.check_admission("fresh", 4)
    ledger.clear()
    ledger.check_admission("fresh", 2)


def test_exhausted_acceptance_reserve_still_stops_audio_and_closes_replay_http(monkeypatch):
    async def scenario():
        async with composed(monkeypatch, ledger_capacity=1) as (client, manager, voice, events, session):
            early, accepted, overflow, fresh = (str(uuid4()) for _ in range(4))
            assert (await cut(client, session, early)).status_code == 200
            assert (await speak(client, session, accepted, "İlk yanıt")).status_code == 200
            assert await voice.started.get() == "İlk yanıt"
            assert (await cut(client, session, accepted)).json()["applied"] is True

            voice.blocked["İkinci yanıt"] = asyncio.Event()
            pending = asyncio.create_task(speak(client, session, overflow, "İkinci yanıt"))
            assert await asyncio.wait_for(voice.started.get(), 2) == "İkinci yanıt"
            assert (await cut(client, session, overflow)).json()["applied"] is True
            assert (await pending).status_code == 409
            assert await voice.retired.get() == "İkinci yanıt"
            assert manager.snapshot().state == "listening"
            assert events[-1].payload["target_speech_request_id"] == overflow

            for blocked in (overflow, fresh):
                response = await speak(client, session, blocked, "Çalışmamalı")
                assert response.status_code == 409
                assert response.json()["detail"] == "Yeni ses isteği geçici olarak bekletiliyor."
            assert voice.started.empty()
            assert [event.event_type for event in events] == [
                "SpeechAudioReady", "SpeechAudioStop", "SpeechAudioStop",
            ]

    asyncio.run(scenario())


async def wait_for_generation(manager, generation):
    async with asyncio.timeout(1):
        while manager.snapshot().generation != generation:
            await asyncio.sleep(.001)


def test_tcp_three_replacements_share_one_provider_retirement(monkeypatch):
    async def scenario():
        async with composed(monkeypatch) as (client, manager, voice, events, session):
            old, middle, newest = (str(uuid4()) for _ in range(3))
            voice.blocked["İlk yanıt"] = asyncio.Event()
            reap = voice.release_reap["İlk yanıt"] = asyncio.Event()
            first = asyncio.create_task(speak(client, session, old, "İlk yanıt"))
            assert await asyncio.wait_for(voice.started.get(), 1) == "İlk yanıt"
            generation = manager.snapshot().generation
            second = asyncio.create_task(speak(client, session, middle, "Atlanan yanıt"))
            assert await asyncio.wait_for(voice.retired.get(), 1) == "İlk yanıt"
            third = asyncio.create_task(speak(client, session, newest, "Son yanıt"))
            await wait_for_generation(manager, generation + 2)
            assert (await asyncio.wait_for(second, .5)).status_code == 409
            assert voice.started.empty(), "latest generation must not enter an occupied provider"
            assert not first.done() and not third.done()
            assert not events

            reap.set()
            assert (await first).status_code == 409
            assert await asyncio.wait_for(voice.started.get(), 1) == "Son yanıt"
            assert (await third).status_code == 200
            assert [(e.event_type, e.payload.get("speech_request_id")) for e in events] == [
                ("SpeechAudioReady", newest),
            ]

    asyncio.run(scenario())


def test_tcp_targeted_stop_is_published_before_cleanup_and_only_fresh_answer_plays(monkeypatch):
    async def scenario():
        async with composed(monkeypatch) as (client, manager, voice, events, session):
            old, fresh, marker = (str(uuid4()) for _ in range(3))
            voice.blocked["Kesilecek yanıt"] = asyncio.Event()
            reap = voice.release_reap["Kesilecek yanıt"] = asyncio.Event()
            first = asyncio.create_task(speak(client, session, old, "Kesilecek yanıt"))
            await asyncio.wait_for(voice.started.get(), 1)
            interrupted = asyncio.create_task(cut(client, session, old, marker))
            assert await asyncio.wait_for(voice.retired.get(), 1) == "Kesilecek yanıt"
            async with asyncio.timeout(.5):
                while not events:
                    await asyncio.sleep(.001)
            assert events[0].event_type == "SpeechAudioStop"
            assert events[0].payload == {"session_id": session["session_id"],
                "target_speech_request_id": old, "interrupt_request_id": marker}
            assert not first.done(), "publishing stop must not depend on reaping"
            generation = manager.snapshot().generation
            latest = asyncio.create_task(speak(client, session, fresh, "Yeni yanıt"))
            await wait_for_generation(manager, generation + 1)
            assert voice.started.empty() and not latest.done()
            assert (await asyncio.wait_for(interrupted, .8)).json()["applied"] is True
            assert not first.done(), "cut's bounded wait cannot cancel cleanup"
            assert not latest.done()
            reap.set()
            assert (await first).status_code == 409
            assert await asyncio.wait_for(voice.started.get(), 1) == "Yeni yanıt"
            assert (await latest).status_code == 200
            assert [(event.event_type, event.payload.get("speech_request_id")) for event in events] == [
                ("SpeechAudioStop", None), ("SpeechAudioReady", fresh),
            ]

    asyncio.run(scenario())


def test_tcp_retirement_timeout_and_session_restart_keep_the_same_fence(monkeypatch):
    monkeypatch.setattr(FullDuplexSessionManager, "_RETIREMENT_ADMISSION_SECONDS", .12)
    monkeypatch.setattr(FullDuplexSessionManager, "_STOP_REAP_SECONDS", .025)

    async def scenario():
        async with composed(monkeypatch) as (client, manager, voice, events, session):
            old, stalled, denied, fresh = (str(uuid4()) for _ in range(4))
            voice.blocked["Kapanan yanıt"] = asyncio.Event()
            reap = voice.release_reap["Kapanan yanıt"] = asyncio.Event()
            first = asyncio.create_task(speak(client, session, old, "Kapanan yanıt"))
            assert await asyncio.wait_for(voice.started.get(), 1) == "Kapanan yanıt"
            refused = await speak(client, session, stalled, "Bekleyen yanıt")
            assert refused.status_code == 504
            assert await asyncio.wait_for(voice.retired.get(), .5) == "Kapanan yanıt"
            assert voice.started.empty()
            assert manager.snapshot().state == "listening"

            result = await client.delete(f"/api/speech/sessions/{session['session_id']}")
            assert result.status_code == 200
            new_session = {**session, "session_id": "new-local-acoustic-turn"}
            result = await client.post("/api/speech/sessions", json={**new_session, "acoustic_chat": True})
            assert result.status_code == 200
            assert (await speak(client, new_session, denied, "Daha erken yanıt")).status_code == 504
            assert voice.started.empty() and not first.done()
            assert not any(e.event_type == "SpeechAudioReady" for e in events)

            reap.set()
            assert (await first).status_code == 409
            assert (await speak(client, new_session, fresh, "Dönen yanıt")).status_code == 200
            assert await asyncio.wait_for(voice.started.get(), 1) == "Dönen yanıt"
            assert events[-1].payload["session_id"] == new_session["session_id"]
            assert events[-1].payload["speech_request_id"] == fresh

    asyncio.run(scenario())


@pytest.mark.parametrize("supersede", ["scoped_cut", "new_reply"])
def test_tcp_late_retired_provider_value_never_acknowledges_absent_waveform(monkeypatch, supersede):
    async def scenario():
        async with composed(monkeypatch) as (client, manager, voice, events, session):
            old, fresh = str(uuid4()), str(uuid4())
            old_text, fresh_text = "Kesilen eski yanıt", "Geçerli yeni yanıt"
            voice.blocked[old_text] = asyncio.Event()
            reap = voice.release_reap[old_text] = asyncio.Event()
            voice.finish_on_retire.add(old_text)
            first = asyncio.create_task(speak(client, session, old, old_text))
            assert await asyncio.wait_for(voice.started.get(), 1) == old_text
            if supersede == "scoped_cut":
                running = asyncio.create_task(cut(client, session, old))
            else:
                running = asyncio.create_task(speak(client, session, fresh, fresh_text))
            try:
                assert await asyncio.wait_for(voice.retired.get(), 1) == old_text
                assert not first.done() and voice.started.empty()
                reap.set()
                displaced = await first
                assert displaced.status_code == 409
                assert "speech_request_id" not in displaced.json()
                replacement = await running
                if supersede == "scoped_cut":
                    assert replacement.status_code == 200 and replacement.json()["applied"] is True
                    replacement = await speak(client, session, fresh, fresh_text)
                assert replacement.status_code == 200 and replacement.json()["speech_request_id"] == fresh
                assert await asyncio.wait_for(voice.started.get(), 1) == fresh_text
                assert [e.payload["speech_request_id"] for e in events if e.event_type == "SpeechAudioReady"] == [fresh]
                assert manager.latency_snapshot()["tts_first_audio"]["count"] == 1
            finally:
                reap.set()
                await asyncio.gather(first, running, return_exceptions=True)

    asyncio.run(scenario())
