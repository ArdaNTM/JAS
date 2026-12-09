"""Race regressions for interruptible voice session generations (#14).

No microphone, model weights, OS permissions, or MCP tool executions are used.
"""
from __future__ import annotations

import asyncio

import pytest

from aura_core.application.full_duplex_session import FullDuplexSessionManager


class GateRecognizer:
    def __init__(self):
        self.entered = asyncio.Event()
        self.release = asyncio.Event()
        self.calls = []

    async def transcribe(self, audio, *, session_id):
        self.calls.append((session_id, audio))
        self.entered.set()
        await self.release.wait()
        return "old session transcript"


class Synthesizer:
    async def synthesize(self, text, *, session_id):
        return text.encode("utf-8")


class Player:
    def __init__(self):
        self.started = asyncio.Event()
        self.stop_calls = []

    async def play(self, audio, *, session_id):
        self.started.set()
        await asyncio.Future()  # cancellation stops the player

    async def stop(self, *, session_id):
        self.stop_calls.append(session_id)


def _manager(recognizer, player=None):
    return FullDuplexSessionManager(
        recognizer=recognizer, synthesizer=Synthesizer(),
        player=player or Player(),
    )


def test_delayed_transcript_cannot_reopen_closed_or_restarted_session():
    async def scenario():
        recognizer = GateRecognizer()
        mgr = _manager(recognizer)
        await mgr.start("former-owner")
        pending = asyncio.create_task(mgr.ingest_audio(b"old-voice"))
        await asyncio.wait_for(recognizer.entered.wait(), timeout=1)
        await mgr.close()
        assert mgr.snapshot().state == "idle"
        await mgr.start("new-owner")
        recognizer.release.set()
        with pytest.raises(RuntimeError, match="superseded"):
            await asyncio.wait_for(pending, timeout=1)
        result = mgr.snapshot()
        assert result.session_id == "new-owner"
        assert result.state == "listening"
        assert result.last_transcript == ""
        assert recognizer.calls == [("former-owner", b"old-voice")]
        await mgr.close()
    asyncio.run(scenario())


def test_stale_recognition_cannot_interrupt_newer_speech_playback():
    async def scenario():
        recognizer, player = GateRecognizer(), Player()
        mgr = _manager(recognizer, player)
        await mgr.start("session-a")
        pending = asyncio.create_task(mgr.ingest_audio(b"voice"))
        await asyncio.wait_for(recognizer.entered.wait(), timeout=1)
        speaking = asyncio.create_task(mgr.speak("new announcement"))
        await asyncio.wait_for(player.started.wait(), timeout=1)
        recognizer.release.set()
        with pytest.raises(RuntimeError, match="superseded"):
            await asyncio.wait_for(pending, timeout=1)
        assert mgr.snapshot().state == "speaking"
        assert mgr.snapshot().last_transcript == ""
        await mgr.interrupt(reason="test", keep_listening=True)
        with pytest.raises(asyncio.CancelledError):
            await speaking
        assert mgr.snapshot().state == "listening"
        assert player.stop_calls
        await mgr.close()
    asyncio.run(scenario())


def test_cancelling_recognizer_restores_listening_only_for_same_generation():
    async def scenario():
        recognizer = GateRecognizer()
        mgr = _manager(recognizer)
        await mgr.start("session")
        pending = asyncio.create_task(mgr.ingest_audio(b"voice"))
        await asyncio.wait_for(recognizer.entered.wait(), timeout=1)
        pending.cancel()
        with pytest.raises(asyncio.CancelledError):
            await pending
        assert mgr.snapshot().state == "listening"
        assert mgr.snapshot().last_transcript == ""
        await mgr.close()
    asyncio.run(scenario())


def test_multiple_audio_turns_use_newest_transcript_only():
    class TwoRecognizer:
        def __init__(self):
            self.entered = [asyncio.Event(), asyncio.Event()]
            self.release = [asyncio.Event(), asyncio.Event()]
            self.count = 0
        async def transcribe(self, audio, *, session_id):
            idx = self.count
            self.count += 1
            self.entered[idx].set()
            await self.release[idx].wait()
            return "old transcript" if idx == 0 else "new transcript"

    async def scenario():
        recognizer = TwoRecognizer()
        mgr = _manager(recognizer)
        await mgr.start("session")
        older = asyncio.create_task(mgr.ingest_audio(b"old"))
        await asyncio.wait_for(recognizer.entered[0].wait(), timeout=1)
        newer = asyncio.create_task(mgr.ingest_audio(b"new"))
        await asyncio.wait_for(recognizer.entered[1].wait(), timeout=1)
        recognizer.release[1].set()
        assert await asyncio.wait_for(newer, timeout=1) == "new transcript"
        recognizer.release[0].set()
        with pytest.raises(RuntimeError, match="superseded"):
            await asyncio.wait_for(older, timeout=1)
        assert mgr.snapshot().last_transcript == "new transcript"
        assert mgr.snapshot().state == "listening"
        await mgr.close()
    asyncio.run(scenario())


def test_existing_barge_in_behavior_still_cancels_playback():
    class InstantRecognizer:
        async def transcribe(self, audio, *, session_id):
            return "user interrupt"

    async def scenario():
        player = Player()
        mgr = _manager(InstantRecognizer(), player)
        await mgr.start("session")
        speaking = asyncio.create_task(mgr.speak("speaking"))
        await asyncio.wait_for(player.started.wait(), timeout=1)
        assert await mgr.ingest_audio(b"incoming audio") == "user interrupt"
        with pytest.raises(asyncio.CancelledError):
            await speaking
        assert mgr.snapshot().state == "listening"
        assert player.stop_calls == ["session"]
        await mgr.close()
    asyncio.run(scenario())


def test_cancel_replacement_before_install_restores_only_its_generation():
    import asyncio
    from contextlib import suppress

    from aura_core.application.full_duplex_session import FullDuplexSessionManager

    async def verify():
        provider_entered = asyncio.Event()
        provider_cleanup_started = asyncio.Event()
        allow_cleanup = asyncio.Event()
        fresh_entered = asyncio.Event()
        allow_fresh = asyncio.Event()
        events, played = [], []

        class Synth:
            async def synthesize(self, text, *, session_id):
                if text == "eski":
                    provider_entered.set()
                    try:
                        await asyncio.Future()
                    finally:
                        provider_cleanup_started.set()
                        await allow_cleanup.wait()
                elif text == "yeni":
                    fresh_entered.set()
                    await allow_fresh.wait()
                    return text
                else:
                    raise AssertionError("Retired replacement entered the provider")

        class Player:
            async def play(self, audio, *, session_id):
                played.append(audio)

        manager = FullDuplexSessionManager(recognizer=object(), synthesizer=Synth(), player=Player())
        manager._emit = lambda name, data: events.append((name, data))
        await manager.start("local")
        async with asyncio.timeout(3):
            old = asyncio.create_task(manager.speak("eski"))
            await provider_entered.wait()
            replacement = asyncio.create_task(manager.speak("iptal"))
            await provider_cleanup_started.wait()
            generation = manager.snapshot().generation
            replacement.cancel()
            with suppress(asyncio.CancelledError):
                await replacement
            assert manager.snapshot().state == "listening"
            assert ("SpeechPlaybackInterrupted", {"generation": generation}) in events
            assert ("SpeechPlaybackCompleted", {"generation": generation}) not in events
            assert not old.done(), "old cleanup wasn't cancelled a second time"

            fresh = asyncio.create_task(manager.speak("yeni"))
            await asyncio.sleep(0)
            assert not fresh_entered.is_set(), "new provider call must wait for actual cleanup"
            allow_cleanup.set()
            await fresh_entered.wait()
            with suppress(asyncio.CancelledError):
                await old
            assert manager.snapshot().state == "speaking", "late old cleanup changed fresh state"
            allow_fresh.set()
            await fresh
        assert manager.snapshot().state == "listening"
        assert played == ["yeni"]

    asyncio.run(verify())


def test_close_with_stale_session_id_preserves_current_listening_and_player():
    class Recognizer:
        async def transcribe(self, audio, *, session_id):
            return "yalnızca geçerli oturum"

    async def scenario():
        player = Player()
        manager = _manager(Recognizer(), player)
        await manager.start("old")
        assert await manager.close(expected_session_id="old")
        await manager.start("new")
        stops = list(player.stop_calls)
        assert not await manager.close(expected_session_id="old")
        assert manager.snapshot().session_id == "new"
        assert manager.snapshot().state == "listening"
        assert player.stop_calls == stops
        assert await manager.ingest_audio(b"new") == "yalnızca geçerli oturum"
        assert await manager.close(expected_session_id="new")
        assert manager.snapshot().state == "idle"

    asyncio.run(scenario())
