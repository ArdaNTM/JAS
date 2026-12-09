"""Actual loopback HTTP: slow echo discard must not block local playback cut."""
from __future__ import annotations

import asyncio
from uuid import uuid4

import httpx
import pytest

from test_acoustic_pcm_batch import HEADERS, URL, Recognizer, frame, make_app
from test_live_voice_warmup import _serve
from test_pending_acoustic_start import open_voice


class HeldDiscardRecognizer(Recognizer):
    def __init__(self):
        super().__init__()
        self.reset = asyncio.Event()
        self.release = asyncio.Event()
        self.closes = []

    async def close_session(self, session_id):
        self.closes.append(session_id)
        if len(self.closes) == 1:
            self.reset.set()
            await self.release.wait()
        await super().close_session(session_id)


class CorrelatedPlayer:
    def __init__(self):
        self.played = []
        self.cut = []
        self.stopped = asyncio.Event()

    async def play(self, audio, *, session_id, speech_request_id):
        self.played.append((session_id, speech_request_id))

    async def stop(self, *, session_id):
        self.stopped.set()

    async def stop_request(self, *, session_id, speech_request_id, interrupt_request_id):
        self.cut.append((session_id, speech_request_id, interrupt_request_id))


class LocalSynthesis:
    async def synthesize(self, text, *, session_id):
        assert text=="Yalnız deneme sesi." and session_id=="active"
        return {"audio_base64":"QUJD","mime_type":"audio/wav"}


@pytest.mark.parametrize("retirement",["cut","close","lease"])
def test_slow_native_echo_reset_does_not_hold_audio_control_or_publish_late(monkeypatch,retirement):
    async def exercise():
        recognition=HeldDiscardRecognizer()
        app=make_app(monkeypatch,recognition)
        manager=app.state.speech_session_manager
        manager._synthesizer=LocalSynthesis()
        manager._player=player=CorrelatedPlayer()
        if retirement=="lease":
            manager._ACOUSTIC_INITIAL_PACKET_SECONDS=.45
        async with _serve(app) as base,httpx.AsyncClient(base_url=base,headers=HEADERS,trust_env=False,timeout=4) as client:
            owner={"session_id":"active","confirmed":True}
            first,cut,fresh=(str(uuid4()) for _ in range(3))
            start=await open_voice(client,"active")
            assert start.status_code==200 and start.json()["targeted_interrupt"] is True
            response=await client.post(URL+"/speak",json={**owner,"text":"Yalnız deneme sesi.","speech_request_id":first})
            assert response.status_code==200 and player.played==[("active",first)]
            discarded=asyncio.create_task(client.post(URL+"/pcm",json={**owner,"discard":True}))
            closer=None
            try:
                await asyncio.wait_for(recognition.reset.wait(),1)
                if retirement=="cut":
                    # The exact playback cut crosses the actual authenticated
                    # route while native reset continues for the same scope.
                    scoped=await asyncio.wait_for(client.post(URL+"/interrupt",json={
                        **owner,"interrupt_request_id":cut,"target_speech_request_id":first,
                    }),.8)
                    assert scoped.status_code==200 and scoped.json()["applied"] is True
                    assert player.cut==[("active",first,cut)]
                    reply=await asyncio.wait_for(client.post(URL+"/speak",json={
                        **owner,"text":"Yalnız deneme sesi.","speech_request_id":fresh,
                    }),.8)
                    assert reply.status_code==200 and player.played==[("active",first),("active",fresh)]
                else:
                    if retirement=="close":
                        closer=asyncio.create_task(client.delete(URL+"/active"))
                    await asyncio.wait_for(player.stopped.wait(),1.1)
                    assert manager._closing and not manager.permits_pcm_batch("active")
                    assert not recognition.closed.is_set()
                assert not discarded.done() and recognition.closes==["active"]
                queued=await client.post(URL+"/pcm",json={**owner,**frame(.125)})
                assert queued.status_code in {404,409}
                assert recognition.seen==[]
            finally:
                recognition.release.set()
                results=await asyncio.gather(discarded,*([closer] if closer else []),return_exceptions=True)
            if retirement=="cut":
                assert results[0].status_code==200 and results[0].json()["discarded"] is True
                assert (await client.post(URL+"/pcm",json={**owner,**frame(.125)})).status_code==200
                assert (await client.delete(URL+"/active")).status_code==200
            else:
                assert results[0].status_code==409, "retired reset cannot publish success for a newer epoch"
                if closer:
                    assert results[1].status_code==200
                else:
                    async with asyncio.timeout(1):
                        while manager._closing:
                            await asyncio.sleep(.01)
            assert recognition.closes==["active","active"]
            assert manager.snapshot().state=="idle" and not manager.snapshot().last_transcript
            assert (await open_voice(client,"active")).status_code==200
            refilled=await client.post(URL+"/pcm",json={**owner,**frame(.125)})
            assert refilled.status_code==200 and refilled.json()["transcript"]==""
            assert (await client.delete(URL+"/active")).status_code==200

    asyncio.run(exercise())
