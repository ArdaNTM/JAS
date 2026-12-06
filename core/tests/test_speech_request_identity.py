import asyncio

from fastapi import FastAPI
from fastapi.testclient import TestClient

from aura_core.application.full_duplex_session import EventBusAudioPlayer, FullDuplexSessionManager
from aura_core.application.speech_api import router
from aura_core.application.ui_event_stream_api import project_ui_event
from aura_core.kernel.events import EventBus


def test_authenticated_local_request_id_reaches_real_audio_event_and_legacy_omits_it():
    sent = []
    calls = []

    class LocalSynth:
        async def synthesize(self, text, *, session_id):
            calls.append((text, session_id))
            return {"audio_base64": "YQ==", "mime_type": "audio/wav",
                    "speech_request_id": "untrusted-provider-payload"}

    bus = EventBus()
    bus.subscribe("SpeechAudioReady", sent.append)
    manager = FullDuplexSessionManager(recognizer=object(), synthesizer=LocalSynth(),
                                      player=EventBusAudioPlayer(bus))
    app = FastAPI()
    app.include_router(router)
    app.state.speech_session_manager = manager
    app.state.http_bearer_token = "a" * 48
    app.state.http_principal_id = "local_owner"
    token = {"Authorization": f"Bearer {app.state.http_bearer_token}"}
    body = {"session_id": "local-session", "confirmed": True}
    first = "cf8185dc-aca2-453c-8f86-f54aa288b99d"
    next_id = "cf8185dc-aca2-453c-8f86-f54aa288b99e"
    with TestClient(app) as client:
        assert client.post("/api/speech/sessions", json=body, headers=token).status_code == 200
        assert client.post("/api/speech/sessions/speak", json={**body, "text": "Selam", "speech_request_id": "e" * 128}, headers=token).status_code == 422
        assert client.post("/api/speech/sessions/speak", json={**body, "text": "Selam", "speech_request_id": first}).status_code == 401
        for request_id in (first, next_id, None):
            request = {**body, "text": "Selam"}
            if request_id is not None:
                request["speech_request_id"] = request_id
            result = client.post("/api/speech/sessions/speak", json=request, headers=token)
            assert result.status_code == 200
            assert result.json().get("speech_request_id") == request_id
    async def dispatch():
        for _ in calls:
            assert await bus.dispatch_once()
    asyncio.run(dispatch())
    projected = [project_ui_event({"event": item.event_type, "data": item.payload}) for item in sent]
    assert [item["data"].get("speech_request_id") for item in projected] == [first, next_id, None]
    assert all(item["data"]["session_id"] == body["session_id"] for item in projected)
    assert len(calls) == 3
