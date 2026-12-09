"""Loopback scheduling with controlled provider streams, never physical speech."""
from __future__ import annotations

import asyncio
import json
from contextlib import AsyncExitStack

import httpx
import pytest
from fastapi import FastAPI, Request
from fastapi.responses import StreamingResponse

from aura_core.application import speech_api
from aura_core.application.api import create_api
from aura_core.application.assistant_stream_capacity import AssistantStreamCapacity
from aura_core.application.full_duplex_session import FullDuplexSessionManager
from aura_core.config.backend import BackendConfig
from aura_core.config.runtime import RuntimeConfig
from test_live_voice_warmup import _serve, confirmed_quiet_packet, QuietSyntheticRecognizer


def test_cancellation_after_grant_does_not_consume_the_live_slot():
    async def verify():
        gate = AssistantStreamCapacity()
        first = await gate.acquire(voice=False)
        gate.reserve_for_acoustic("approved")
        waiting = asyncio.create_task(gate.acquire(voice=False))
        await asyncio.sleep(0)
        assert not waiting.done()
        voice = await gate.acquire(voice=True)
        waiting_voice = asyncio.create_task(gate.acquire(voice=True))
        await asyncio.sleep(0)
        assert not waiting_voice.done()
        voice.release()  # grants before the waiting coroutine resumes
        waiting_voice.cancel()
        with pytest.raises(asyncio.CancelledError):
            await waiting_voice
        next_voice = await asyncio.wait_for(gate.acquire(voice=True), .2)
        assert not waiting.done()
        next_voice.release()
        gate.clear_acoustic("old-session")
        assert not waiting.done()
        gate.clear_acoustic("approved")
        extra = await asyncio.wait_for(waiting, .2)
        first.release()
        extra.release()

    asyncio.run(verify())


def test_pending_canceled_entry_does_not_get_a_future_grant():
    async def verify():
        gate = AssistantStreamCapacity()
        first = await gate.acquire(voice=False)
        second = await gate.acquire(voice=False)
        waiting = asyncio.create_task(gate.acquire(voice=False))
        other = asyncio.create_task(gate.acquire(voice=True))
        await asyncio.sleep(0)
        waiting.cancel()
        with pytest.raises(asyncio.CancelledError):
            await waiting
        assert not other.done()
        first.release()
        winner = await asyncio.wait_for(other, .2)
        winner.release()
        winner.release()
        second.release()
        extra = [await gate.acquire(voice=False) for _ in range(2)]
        blocked = asyncio.create_task(gate.acquire(voice=True))
        await asyncio.sleep(0)
        assert not blocked.done()
        for permit in extra:
            permit.release()
        (await blocked).release()

    asyncio.run(verify())


@pytest.mark.parametrize("enabled", [False, True])
def test_local_acoustic_slot_is_available_without_stopping_writing(monkeypatch, enabled):
    monkeypatch.setenv("AURA_LIVE_VOICE_RESERVE_STREAM_SLOT", "1" if enabled else "0")
    monkeypatch.setattr(speech_api, "_voice_readiness", lambda _: {
        "local_acoustic_conversation_available": True,
    })

    async def verify():
        provider = FastAPI()
        arrivals: asyncio.Queue[str] = asyncio.Queue()
        writing = {key: asyncio.Event() for key in ("Yazı A", "Yazı B", "Yazı C", "Yazı D")}

        @provider.post("/api/chat")
        async def ollama(request: Request):
            data = await request.json()
            text = data["messages"][-1]["content"].removeprefix("User message:\n")
            arrivals.put_nowait(text)

            async def reply():
                yield '{"message":{"content":"Hazır."}}\n'
                if text in writing:
                    await writing[text].wait()
                yield '{"done":true,"done_reason":"stop"}\n'

            return StreamingResponse(reply())

        async with AsyncExitStack() as stack:
            address = await stack.enter_async_context(_serve(provider))
            app = create_api(RuntimeConfig(runtime="ollama", model="local-tested"),
                             backend_config=BackendConfig(endpoint=address))
            app.include_router(speech_api.router)
            manager = FullDuplexSessionManager(
                recognizer=QuietSyntheticRecognizer(), synthesizer=object(), player=object(),
            )
            app.state.speech_session_manager = manager
            app.state.http_bearer_token = token = "t" * 40
            app.state.http_principal_id = "local_owner"
            base = await stack.enter_async_context(_serve(app))
            async with httpx.AsyncClient(base_url=base, trust_env=False, timeout=5,
                                         headers={"Authorization": f"Bearer {token}"}) as client:
                tasks = []
                session_url = "/api/speech/sessions"

                def ask(text, *, voice=False):
                    task = asyncio.create_task(client.post("/api/assistant/respond/stream", json={
                        "message": text, "conversation_only": True, **({"live_voice": True} if voice else {}),
                    }))
                    tasks.append(task)
                    return task

                async def arrived(expected):
                    assert await asyncio.wait_for(arrivals.get(), 1) == expected

                try:
                    # An ordinary microphone session or denied action cannot reserve.
                    assert (await client.post(session_url, json={"session_id":"x", "acoustic_chat":True})).status_code == 409
                    assert (await client.post(session_url, json={"session_id":"plain", "confirmed":True})).status_code == 200
                    first = ask("Yazı A")
                    await arrived("Yazı A")
                    second = ask("Yazı B")
                    await arrived("Yazı B")
                    assert not first.done() and not second.done()
                    assert (await client.delete(f"{session_url}/plain")).status_code == 200
                    assert (await client.post(session_url, json={
                        "session_id":"acoustic", "acoustic_chat":True, "confirmed":True,
                    })).status_code == 200

                    # A confirmed quiet transport activates headroom, without cancelling active writing.
                    assert (await confirmed_quiet_packet(client, "acoustic")).status_code == 200
                    assert not first.done() and not second.done()
                    prior = await ask("Önceden dolu", voice=True)
                    assert "live_voice_busy" in prior.text
                    assert arrivals.empty()
                    assert not first.done() and not second.done()
                    writing["Yazı A"].set()
                    assert (await first).status_code == 200

                    third = ask("Yazı C")
                    if enabled:
                        result = await ask("Canlı ses", voice=True)
                        await arrived("Canlı ses")
                        assert json.loads(result.text.splitlines()[0]) == {"delta": "Hazır."}
                        assert arrivals.empty() and not third.done() and not second.done()
                        # A stale close must neither clear the reservation nor
                        # preempt the waiting writer.
                        assert (await client.delete(f"{session_url}/plain")).status_code == 404
                        assert arrivals.empty()
                        assert (await client.delete(f"{session_url}/acoustic")).status_code == 200
                        await arrived("Yazı C")
                        assert not third.done() and not second.done()
                    else:
                        await arrived("Yazı C")
                        prior = await ask("Canlı ses", voice=True)
                        assert "live_voice_busy" in prior.text and arrivals.empty()
                        assert (await client.delete(f"{session_url}/acoustic")).status_code == 200
                    writing["Yazı B"].set()
                    writing["Yazı C"].set()
                    assert all(response.status_code == 200 for response in await asyncio.gather(second, third))
                    fourth = ask("Yazı D")
                    await arrived("Yazı D")
                    writing["Yazı D"].set()
                    assert (await fourth).status_code == 200
                finally:
                    for done in writing.values():
                        done.set()
                    await asyncio.gather(*tasks, return_exceptions=True)

    asyncio.run(verify())


def test_capture_loss_expires_headroom_and_exact_same_session_can_restore_it():
    async def verify():
        gate = AssistantStreamCapacity(lease_seconds=.1)
        gate.reserve_for_acoustic("exact")
        first = await gate.acquire(voice=False)
        waiting = asyncio.create_task(gate.acquire(voice=False))
        await asyncio.sleep(.02)
        gate.refresh_acoustic("other")
        assert not waiting.done()
        resumed = await asyncio.wait_for(waiting, .5)
        resumed.release()
        gate.refresh_acoustic("exact")
        waiting_again = asyncio.create_task(gate.acquire(voice=False))
        await asyncio.sleep(0)
        assert not waiting_again.done()
        voice = await gate.acquire(voice=True)
        voice.release()
        gate.clear_acoustic("exact")
        resumed_again = await asyncio.wait_for(waiting_again, .2)
        resumed_again.release()
        first.release()

    asyncio.run(verify())
