"""Actual Core NDJSON + numeric-loopback HTTP with project-owned text substitutes."""
from __future__ import annotations

import asyncio
import json
from contextlib import AsyncExitStack
from dataclasses import replace

import httpx
import pytest
from fastapi import FastAPI, Request
from fastapi.responses import Response, StreamingResponse

from aura_core.application import speech_api
from aura_core.application.api import create_api
from aura_core.application.live_voice_turn import LiveVoiceLimits, LiveVoiceTurnGovernor, TurnOutcome
from aura_core.application.live_voice_warmup import LiveVoiceWarmup, warm_local_ollama
from aura_core.config.backend import BackendConfig
from aura_core.config.runtime import RuntimeConfig
from test_live_voice_warmup import _serve


HEADERS = {"Authorization": "Bearer " + "t" * 40}
STREAM = "/api/assistant/respond/stream"
DIAGNOSTICS = "/api/speech/live-diagnostics"
DEFAULT = LiveVoiceLimits(admission_seconds=.3, first_text_seconds=.6, text_idle_seconds=.25, total_seconds=2)


class StubProvider:
    """Receives real HTTP and observes the source generator being canceled."""

    def __init__(self) -> None:
        self.api = FastAPI()
        self.api.post("/api/chat")(self.chat)
        self.started: asyncio.Queue[str] = asyncio.Queue()
        self.closed: asyncio.Queue[str] = asyncio.Queue()
        self.release = asyncio.Event()
        self.recovery_delay_seconds = 0.0
        self.request_modes = []

    async def chat(self, request: Request):
        data = await request.json()
        mode = data["messages"][-1]["content"].removeprefix("User message:\n")
        self.request_modes.append((mode, data.get("think")))
        return StreamingResponse(self.stream(mode), media_type="application/x-ndjson")

    @staticmethod
    def line(content: str = "", *, done=False, thinking=None) -> bytes:
        return (json.dumps({"message": {"content": content, "thinking": thinking}, "done": done}) + "\n").encode()

    async def stream(self, mode: str):
        self.started.put_nowait(mode)
        try:
            if mode == "Sonraki" and self.recovery_delay_seconds:
                await asyncio.sleep(self.recovery_delay_seconds)
            if mode.startswith("Yazılı") or mode == "Tut":
                await self.release.wait()
            elif mode == "Düşünce":
                while True:
                    yield self.line(thinking="not visible")
                    await asyncio.sleep(.035)
            elif mode == "Boşluk":
                while True:
                    yield self.line(" ")
                    await asyncio.sleep(.035)
            elif mode == "Durdu":
                yield self.line("İlk cümle.")
                await asyncio.Event().wait()
            elif mode == "Uzadı":
                while True:
                    yield self.line("e")
                    await asyncio.sleep(.035)
            elif mode in {"Model süreleri", "Geçersiz süreler", "Sınırda kesildi"}:
                yield self.line("Evet.")
                if mode == "Model süreleri":
                    terminal = b'{"done":true,"load_duration":172000000,"prompt_eval_duration":46000000,"eval_duration":79000000,"raw":"private metadata"}'
                elif mode == "Geçersiz süreler":
                    terminal = b'{"done":true,"load_duration":true,"prompt_eval_duration":"46000000","eval_duration":9999999999999999}'
                else:
                    terminal = b'{"done":true,"done_reason":"length","load_duration":77000000}'
                yield terminal + b"\n"
                return
            elif mode in ("Atomik ad", "Atomik bozuk bitiş", "Atomik kapanmayan düşünce"):
                text = "Misket<think>yalnız sentetik" if mode == "Atomik kapanmayan düşünce" else "Misket"
                yield (json.dumps({"message":{"content":text}, "done":True,
                                   "done_reason":"load" if mode == "Atomik bozuk bitiş" else "stop"}) + "\n").encode()
                return
            elif mode == "Artımlı atomik seçenek":
                yield self.line("Vaktim var.")
                await self.release.wait()
                yield self.line(done=True)
                return
            elif mode == "Atomik terminal, açık soket":
                yield b'{"message":{"content":"Misket"},"done":true,"done_reason":"stop"}\n'
                await asyncio.Event().wait()  # No eventual EOF to release an abandoned turn.
            elif mode in ("Açık bağlantı", "Bilinmeyen bitiş"):
                yield self.line("Evet.")
                if mode == "Bilinmeyen bitiş":
                    yield b'{"done":true,"done_reason":"load"}\n'
                    return
                yield self.line(done=True)
                await asyncio.Event().wait()
            elif mode == "Sürekli düşünce":
                yield self.line("<think>")
                while True:
                    yield self.line("gizli örnek.")
                    await asyncio.sleep(.035)
            elif mode in ("Ayrık düşünce", "Bitmeyen düşünce", "Yalnız düşünce"):
                for part in ("<th", "ink>gizli örnek.", "<THINK>ikinci örnek</t", "hink>"):
                    yield self.line(part, thinking="ayrı gizli örnek")
                if mode != "Bitmeyen düşünce":
                    for part in ("</th", "ink>"):
                        yield self.line(part)
                if mode == "Ayrık düşünce":
                    await self.release.wait()
                    yield self.line("Evet. Hazırım.")
                    await asyncio.Event().wait()
                yield self.line(done=True)
                return
            elif mode == "Boş bitti":
                yield self.line(" ")
                yield self.line(done=True)
                return
            yield self.line("Evet.")
            yield self.line(done=True)
        finally:
            self.closed.put_nowait(mode)


def request_body(text, *, live=True):
    return {"message": text, "conversation_only": True, **({"live_voice": True} if live else {})}


async def fixture(stack, provider, *, limits=DEFAULT, writes=None, governor=None):
    local = await stack.enter_async_context(_serve(provider.api))
    app = create_api(RuntimeConfig(runtime="ollama", model="fixture"), backend_config=BackendConfig(endpoint=local))
    app.state.live_voice_turns = governor if governor is not None else LiveVoiceTurnGovernor(limits)
    app.state.http_bearer_token = "t" * 40
    app.state.http_principal_id = "local_owner"
    app.include_router(speech_api.router)

    async def record_writes(scope, receive, send):
        async def record(message):
            if (message["type"] == "http.response.body" and message.get("body")
                    and scope.get("path") == STREAM):
                writes.append(message["body"])
            await send(message)

        await app(scope, receive, record)

    base = await stack.enter_async_context(_serve(app if writes is None else record_writes))
    client = await stack.enter_async_context(httpx.AsyncClient(base_url=base, trust_env=False, timeout=4))
    return client


async def turn(client, text, *, live=True):
    response = await client.post(STREAM, headers=HEADERS, json=request_body(text, live=live))
    assert response.status_code == 200
    return [json.loads(line) for line in response.text.splitlines()]


async def stats(client):
    response = await client.get(DIAGNOSTICS, headers=HEADERS)
    assert response.status_code == 200 and response.headers["Cache-Control"] == "no-store"
    return response.json()


async def wait_stats(client, check):
    async with asyncio.timeout(3):
        while True:
            sample = (await stats(client))["turns"]
            if check(sample):
                return sample
            await asyncio.sleep(.01)


def test_one_live_provider_slot_and_bounded_waiting_never_infer_rejected_turn(monkeypatch):
    monkeypatch.setenv("AURA_CHAT_MEMORY_ENABLED", "0")

    async def verify():
        provider = StubProvider()
        async with AsyncExitStack() as stack:
            client = await fixture(stack, provider, limits=replace(DEFAULT, admission_seconds=1))
            assert (await client.get(DIAGNOSTICS)).status_code == 401
            first = asyncio.create_task(turn(client, "Tut"))
            assert await asyncio.wait_for(provider.started.get(), 1) == "Tut"
            second = asyncio.create_task(turn(client, "Sıradaki"))
            await wait_stats(client, lambda s: s["waiting"])
            assert await turn(client, "Reddedilen özel cümle") == [{"error": "live_voice_busy"}]
            assert provider.request_modes == [("Tut", False)]
            provider.release.set()
            assert (await first)[-1]["done"] is True
            assert (await second)[0]["delta"] == "Evet."
            result = await wait_stats(client, lambda s: not s["active"])
            assert result["outcomes"]["busy"] == 1
            assert result["outcomes"]["complete"] == 2
            assert result["provider_to_visible_text"]["samples"] == 2
            assert result["admission"]["samples"] == 2
            assert set(provider.request_modes) == {("Tut", False), ("Sıradaki", False)}
            assert "Reddedilen" not in json.dumps(await stats(client))

    asyncio.run(verify())


@pytest.mark.parametrize(("mode", "error", "accept_visible"), [
    ("Düşünce", "first_text_timeout", False),
    ("Boşluk", "first_text_timeout", False),
    ("Durdu", "stalled", True),
    ("Uzadı", "total_timeout", True),
    ("Boş bitti", "invalid_model_stream", False),
])
def test_no_thoughts_or_whitespace_can_extend_turn_deadlines_and_provider_socket_is_released(
    monkeypatch, mode, error, accept_visible,
):
    monkeypatch.setenv("AURA_CHAT_MEMORY_ENABLED", "0")

    async def verify():
        provider = StubProvider()
        limits = replace(DEFAULT, total_seconds=.85)
        governor = LiveVoiceTurnGovernor(limits)
        async with AsyncExitStack() as stack:
            client = await fixture(stack, provider, governor=governor)
            failed = await turn(client, mode)
            last_error = "invalid_model_stream" if error == "invalid_model_stream" else f"live_voice_{error}"
            assert failed[-1]["error"] == last_error
            assert all("thinking" not in event and not event.get("done") for event in failed)
            assert any(event.get("delta", "").strip() for event in failed) == accept_visible
            assert await asyncio.wait_for(provider.closed.get(), 1) == mode
            result = await wait_stats(client, lambda s: not s["active"])
            outcome = "provider_error" if error == "invalid_model_stream" else error
            assert result["outcomes"][outcome] == 1
            assert result["completed_provider_to_cleanup"]["samples"] == 0
            assert result["provider_to_visible_text"]["samples"] == int(accept_visible)
            # The first turn still has its original strict test budgets.
            # Probe reuse of the very same governor, client and provider
            # after that turn retires, independent of hosted startup jitter.
            # Replacing the governor would hide a leaked admission slot.
            governor.limits = replace(DEFAULT, first_text_seconds=2, total_seconds=3)
            if mode == "Uzadı":
                provider.recovery_delay_seconds = limits.first_text_seconds + .07
            recovered = await turn(client, "Sonraki")
            assert recovered[0] == {"delta": "Evet."}, recovered
            assert recovered[-1].get("done") is True, recovered
            assert await asyncio.wait_for(provider.closed.get(), 1) == "Sonraki"
            await wait_stats(client, lambda s: not s["active"] and s["outcomes"]["complete"] == 1)
            assert provider.request_modes == [(mode, False), ("Sonraki", False)]

    asyncio.run(verify())


def test_busy_shared_written_slots_do_not_call_provider_or_change_written_inference(monkeypatch):
    monkeypatch.setenv("AURA_CHAT_MEMORY_ENABLED", "0")
    monkeypatch.setenv("AURA_OLLAMA_FAST_RESPONSE", "0")

    async def verify():
        provider = StubProvider()
        async with AsyncExitStack() as stack:
            client = await fixture(stack, provider)
            writes = [asyncio.create_task(turn(client, f"Yazılı {i}", live=False)) for i in range(2)]
            first = await asyncio.wait_for(provider.started.get(), 1)
            second = await asyncio.wait_for(provider.started.get(), 1)
            assert {first, second} == {"Yazılı 0", "Yazılı 1"}
            assert await turn(client, "Sohbet") == [{"error": "live_voice_busy"}]
            sample = await wait_stats(client, lambda s: not s["active"])
            assert sample["outcomes"]["busy"] == 1 and sample["admission"]["samples"] == 0
            provider.release.set()
            assert all(item[-1]["done"] for item in await asyncio.gather(*writes))
            assert set(provider.request_modes) == {("Yazılı 0", None), ("Yazılı 1", None)}
            assert (await turn(client, "Yeniden"))[0]["delta"] == "Evet."

    asyncio.run(verify())


def test_client_disconnect_releases_waiting_or_active_without_history_or_audio(monkeypatch):
    monkeypatch.setenv("AURA_CHAT_MEMORY_ENABLED", "0")

    async def verify():
        provider = StubProvider()
        async with AsyncExitStack() as stack:
            # This case observes disconnect order, not the fast-deadline
            # behavior covered above. The slow fixture must not expire
            # while other browser/Blender tests contend for the CPU.
            client = await fixture(stack, provider, limits=replace(
                DEFAULT, admission_seconds=6, first_text_seconds=6, total_seconds=10,
            ))
            async with client.stream("POST", STREAM, headers=HEADERS, json=request_body("Tut")):
                assert await asyncio.wait_for(provider.started.get(), 3) == "Tut"
                async with client.stream("POST", STREAM, headers=HEADERS, json=request_body("Bekleyen")):
                    await wait_stats(client, lambda s: s["waiting"])
                sample = await wait_stats(client, lambda s: not s["waiting"])
                assert sample["active"] and sample["outcomes"]["disconnected"] == 1
            assert await asyncio.wait_for(provider.closed.get(), 1) == "Tut"
            sample = await wait_stats(client, lambda s: not s["active"])
            assert sample["outcomes"]["disconnected"] == 2
            assert sample["provider_to_visible_text"]["samples"] == 0
            assert provider.request_modes == [("Tut", False)]

    asyncio.run(verify())




def test_live_thought_projection_handles_every_split_and_preserves_nonmarkers():
    from aura_core.runtime.adapter import _LiveVoiceAnswer

    transcript = 'Türkçe <think>örnek <THINK>ikinci örnek</tHInK></think>cevap. <thinker> Şu da doğru: 2 < 3.'
    expected = 'Türkçe cevap. <thinker> Şu da doğru: 2 < 3.'
    for split in range(len(transcript) + 1):
        answer = _LiveVoiceAnswer()
        parts = (answer.receive(transcript[:split]), answer.receive(transcript[split:]), answer.complete())
        assert "".join(parts) == expected
    answer = _LiveVoiceAnswer()
    assert "".join(answer.receive(part) for part in transcript) + answer.complete() == expected
    assert answer.receive("sonra <think>") == "sonra "
    assert answer.receive("gizli" * 1000 + "</thi") == ""
    assert answer._pending == "</thi"
    assert answer.receive("nk>artık görünür.") == "artık görünür."

def test_live_thought_tags_never_become_the_first_speakable_delta(monkeypatch):
    monkeypatch.setenv("AURA_CHAT_MEMORY_ENABLED", "0")

    async def verify():
        provider = StubProvider()
        async with AsyncExitStack() as stack:
            client = await fixture(stack, provider, limits=replace(DEFAULT, first_text_seconds=1))
            for mode in ("Bitmeyen düşünce", "Yalnız düşünce"):
                failed = await turn(client, mode)
                assert [line["error"] for line in failed] == ["invalid_model_stream"]
                assert await asyncio.wait_for(provider.closed.get(), 1) == mode
            stalled = await turn(client, "Sürekli düşünce")
            assert stalled == [{"error": "live_voice_first_text_timeout"}]
            assert await asyncio.wait_for(provider.closed.get(), 1) == "Sürekli düşünce"
            outcome = await wait_stats(client, lambda sample: not sample["active"])
            assert outcome["provider_to_visible_text"]["samples"] == 0

            async with client.stream("POST", STREAM, headers=HEADERS,
                                     json=request_body("Ayrık düşünce")) as response:
                # The adapter must not wait for done or source EOF once a
                # meaningful sentence is available after a split closing tag.
                provider.release.set()
                async with asyncio.timeout(1):
                    assert json.loads(await anext(response.aiter_lines())) == {"delta": "Evet. Hazırım."}
            assert await asyncio.wait_for(provider.closed.get(), 1) == "Ayrık düşünce"
            outcome = await wait_stats(client, lambda sample: not sample["active"])
            assert outcome["provider_to_visible_text"]["samples"] == 1
            assert outcome["outcomes"]["disconnected"] == 1
            assert "gizli" not in json.dumps(outcome)

    asyncio.run(verify())

def test_health_requires_local_owner_and_read_does_not_initialize_runtime(monkeypatch):
    monkeypatch.setenv("AURA_LIVE_VOICE_PREWARM", "0")
    app = create_api(RuntimeConfig(runtime="ollama", model="fixture"), backend_config=BackendConfig(endpoint="https://invalid.example"))
    app.state.http_bearer_token = "t" * 40
    app.state.http_principal_id = "local_owner"
    app.include_router(speech_api.router)

    async def verify():
        for host, principal, status in (("127.0.0.1", "viewer", 403), ("203.0.113.1", "local_owner", 403),
                                        ("127.0.0.1", "local_owner", 200)):
            app.state.http_principal_id = principal
            transport = httpx.ASGITransport(app=app, client=(host, 54321))
            async with httpx.AsyncClient(transport=transport, base_url="http://127.0.0.1") as client:
                response = await client.get(DIAGNOSTICS, headers=HEADERS)
                assert response.status_code == status
                if status == 200:
                    assert response.json() == {"prewarm": "disabled", "turns": None}

    asyncio.run(verify())


@pytest.mark.parametrize(("body", "state"), [
    (b'{"done":true,"done_reason":"load"}', "acknowledged"),
    (b'{"done":true,"done_reason":"stop"}', "unavailable"),
    (b'{"done":false,"done_reason":"load"}', "unavailable"),
    (b'{"done":true,"done_reason":"load"}' + b" " * 9000, "unavailable"),
])
def test_prewarm_acknowledgment_is_exact_bounded_and_not_claimed_resident(body, state):
    async def verify():
        service = FastAPI()

        @service.post("/api/chat")
        async def warming(request: Request):
            assert (await request.json())["messages"] == []
            return Response(body, media_type="application/json")

        async with _serve(service) as base:
            warm = LiveVoiceWarmup(lambda: warm_local_ollama(base, "fixture"))
            assert warm.public_snapshot() == "not_requested"
            warm.start("private-session")
            assert warm.public_snapshot() == "pending"
            async with asyncio.timeout(2):
                while warm.public_snapshot() == "pending":
                    await asyncio.sleep(.01)
            assert warm.public_snapshot() == state
            assert "private" not in warm.public_snapshot()

    asyncio.run(verify())


def test_recent_aggregate_sample_window_stays_bounded_without_content():
    async def verify():
        governor = LiveVoiceTurnGovernor()
        for _ in range(48):
            turn = await governor.offer()
            turn.provider_started()
            turn.visible_text("private visible content")
            turn.outcome = TurnOutcome.COMPLETE
            governor.retire(turn)
        result = governor.public_snapshot()
        assert result["outcomes"]["complete"] == 48
        assert result["admission"]["samples"] == 32
        assert result["provider_to_visible_text"]["samples"] == 32
        assert result["completed_provider_to_cleanup"]["samples"] == 32
        assert "private" not in json.dumps(result)

    asyncio.run(verify())


def test_local_runtime_reported_load_prompt_and_generation_are_optional_aggregate_only(monkeypatch):
    monkeypatch.setenv("AURA_CHAT_MEMORY_ENABLED", "0")

    async def verify():
        provider = StubProvider()
        async with AsyncExitStack() as stack:
            client = await fixture(stack, provider)
            reply = await turn(client, "Model süreleri")
            assert reply == [{"delta": "Evet."}, {"done": True, "finish_reason": "stop", "model": "fixture"}]
            data = await wait_stats(client, lambda s: not s["active"])
            expected = {key: {"samples": 1, "median_ms": value, "p95_ms": value}
                        for key, value in (("load", 172), ("prompt", 46), ("generation", 79))}
            assert data["ollama_reported"] == expected
            await turn(client, "Geçersiz süreler")
            assert (await turn(client, "Sınırda kesildi"))[-1]["finish_reason"] == "length"
            final = await wait_stats(client, lambda s: not s["active"])
            assert final["ollama_reported"] == expected
            assert final["outcomes"]["complete"] == 2
            assert final["outcomes"]["token_limit"] == 1 and final["outcomes"]["provider_error"] == 0
            assert final["completed_provider_to_cleanup"]["samples"] == 2
            assert "private metadata" not in json.dumps(final)

    asyncio.run(verify())


def test_negotiated_native_terminal_honors_scope_and_releases_provider_after_reader_disconnect(monkeypatch):
    monkeypatch.setenv("AURA_CHAT_MEMORY_ENABLED", "0")

    async def verify():
        provider = StubProvider()
        async with AsyncExitStack() as stack:
            client = await fixture(stack, provider)
            headers = dict(HEADERS, **{"X-AURA-Voice-Terminal": "1"})
            async with client.stream("POST", STREAM, headers=headers,
                                     json=request_body("Açık bağlantı")) as response:
                assert response.status_code == 200
                lines = response.aiter_lines()
                assert json.loads(await anext(lines)) == {"delta": "Evet."}
                assert json.loads(await anext(lines)) == {
                    "done": True, "finish_reason": "stop", "model": "fixture", "voice_terminal": 1,
                }
            assert await asyncio.wait_for(provider.closed.get(), 2) == "Açık bağlantı"
            outcome = await wait_stats(client, lambda sample: not sample["active"])
            assert outcome["outcomes"]["complete"] == 1
            assert outcome["outcomes"]["disconnected"] == 0

            for header, native in (("9", True), ("1", False), ("", True)):
                response = await client.post(STREAM, headers=dict(HEADERS, **{"X-AURA-Voice-Terminal": header}),
                                             json=request_body("Eski sözleşme", live=native))
                assert response.status_code == 200
                assert "voice_terminal" not in response.text

            for text, expected in (("Sınırda kesildi", "length"), ("Bilinmeyen bitiş", "invalid_model_stream")):
                response = await client.post(STREAM, headers=headers, json=request_body(text))
                terminal = json.loads(response.text.splitlines()[-1])
                if expected == "length":
                    assert terminal["voice_terminal"] == 1 and terminal["finish_reason"] == "length"
                else:
                    assert terminal["error"] == expected and "voice_terminal" not in terminal

    asyncio.run(verify())


def test_atomic_terminal_requires_both_negotiated_headers_and_delivers_same_two_rows(monkeypatch):
    monkeypatch.setenv("AURA_CHAT_MEMORY_ENABLED", "0")

    async def scenario():
        provider = StubProvider()
        writes = []
        async with AsyncExitStack() as stack:
            client = await fixture(stack, provider, writes=writes)
            # Actual auth+loopback broker; observe ASGI writes before TCP is
            # free to merge/split packets irrespective of these boundaries.
            for live, commit, writer, expected_count in [
                (True, True, True, 1),
                (True, True, False, 2),
                (True, False, True, 2),
                (False, True, True, 2),
            ]:
                headers = dict(HEADERS)
                if commit:
                    headers["X-AURA-Voice-Terminal"] = "1"
                if writer:
                    headers["X-AURA-Voice-Terminal-Write"] = "1"
                writes.clear()
                response = await client.post(STREAM, headers=headers, json=request_body("Atomik ad", live=live))
                assert response.status_code == 200 and len(writes) == expected_count
                terminal = {"done":True, "finish_reason":"stop", "model":"fixture"}
                if live and commit:
                    terminal["voice_terminal"] = 1
                expected = [{"delta":"Misket"}, terminal]
                assert [json.loads(row) for row in response.text.splitlines()] == expected
                assert [json.loads(row) for write in writes for row in write.splitlines()] == expected

    asyncio.run(scenario())


def test_atomic_invalid_provider_terminal_never_exposes_its_bundled_text_or_first_text_sample(monkeypatch):
    monkeypatch.setenv("AURA_CHAT_MEMORY_ENABLED", "0")

    async def scenario():
        provider = StubProvider()
        writes = []
        headers = dict(HEADERS, **{"X-AURA-Voice-Terminal":"1", "X-AURA-Voice-Terminal-Write":"1"})
        async with AsyncExitStack() as stack:
            client = await fixture(stack, provider, writes=writes)
            for mode in ("Atomik bozuk bitiş", "Atomik kapanmayan düşünce"):
                writes.clear()
                error = await client.post(STREAM, headers=headers, json=request_body(mode))
                assert error.status_code == 200 and len(writes) == 1
                reply = [json.loads(row) for row in error.text.splitlines()]
                assert len(reply) == 1 and reply[0]["error"] == "invalid_model_stream"
                assert "Misket" not in error.text and "sentetik" not in error.text and b"voice_terminal" not in writes[0]
            failed = await wait_stats(client, lambda sample: not sample["active"])
            assert failed["provider_to_visible_text"]["samples"] == 0
            assert failed["outcomes"]["provider_error"] == 2

    asyncio.run(scenario())


def test_atomic_writer_does_not_buffer_an_incremental_turn_while_provider_is_open(monkeypatch):
    monkeypatch.setenv("AURA_CHAT_MEMORY_ENABLED", "0")

    async def scenario():
        provider = StubProvider()
        writes = []
        headers = dict(HEADERS, **{"X-AURA-Voice-Terminal":"1", "X-AURA-Voice-Terminal-Write":"1"})
        async with AsyncExitStack() as stack:
            client = await fixture(stack, provider, writes=writes)
            async with client.stream("POST", STREAM, headers=headers,
                                     json=request_body("Artımlı atomik seçenek")) as stream:
                lines = stream.aiter_lines()
                try:
                    first = await asyncio.wait_for(anext(lines), .6)
                    assert json.loads(first) == {"delta": "Vaktim var."}
                    assert len(writes) == 1 and not provider.release.is_set()
                    provider.release.set()
                    assert json.loads(await anext(lines))["voice_terminal"] == 1
                    assert len(writes) == 2
                finally:
                    provider.release.set()

    asyncio.run(scenario())


@pytest.mark.parametrize("spec", ["2.0", "2.4"])
def test_failed_asgi_body_send_retires_suspended_producer_on_same_task(spec):
    """The generator owns local provider cleanup even if send, not anext, fails."""
    from starlette.requests import ClientDisconnect
    from aura_core.application.api import _RetiringVoiceResponse

    async def scenario():
        producer = None
        retired = asyncio.Event()
        frames = []

        async def chunks():
            nonlocal producer
            producer = asyncio.current_task()
            try:
                yield '{"delta":"Hazırım."}\n'
                pytest.fail("No new provider read allowed after a failed ASGI send")
            finally:
                assert asyncio.current_task() is producer
                await asyncio.sleep(0)
                retired.set()

        async def send(frame):
            frames.append(frame["type"])
            if frame["type"] == "http.response.body":
                raise OSError("downstream closed between response chunks")

        async def receive():
            await asyncio.Event().wait()

        response = _RetiringVoiceResponse(chunks(), media_type="application/x-ndjson")
        scope = {"type": "http", "asgi": {"spec_version": spec}}
        cause = ClientDisconnect if spec == "2.4" else OSError
        with pytest.raises(cause):
            await response(scope, receive, send)
        assert frames == ["http.response.start", "http.response.body"]
        assert retired.is_set()

    asyncio.run(scenario())


def test_completed_atomic_provider_cannot_occupy_turn_when_its_terminal_writer_stalls(monkeypatch):
    from aura_core.application import api

    monkeypatch.setenv("AURA_CHAT_MEMORY_ENABLED", "0")

    async def verify():
        provider = StubProvider()
        writer_entered = asyncio.Event()
        writer_release = asyncio.Event()
        original = api._RetiringVoiceResponse

        class BackpressuredResponse(original):
            async def stream_response(self, send):
                async def blocked(result):
                    if (result["type"] == "http.response.body" and b'"delta": "Misket"' in result.get("body", b"")
                          and b'"voice_terminal": 1' in result["body"]):
                        writer_entered.set()
                        await writer_release.wait()  # Before delivery: client cannot cancel after reading terminal.
                    await send(result)
                await super().stream_response(blocked)

        monkeypatch.setattr(api, "_RetiringVoiceResponse", BackpressuredResponse)
        headers = dict(HEADERS, **{"X-AURA-Voice-Terminal": "1", "X-AURA-Voice-Terminal-Write": "1"})
        async with AsyncExitStack() as stack:
            client = await fixture(stack, provider, limits=replace(DEFAULT, admission_seconds=1))
            async with client.stream("POST", STREAM, headers=headers,
                                     json=request_body("Atomik terminal, açık soket")) as old:
                try:
                    await asyncio.wait_for(writer_entered.wait(), 2)
                    assert old.status_code == 200 and not old.is_closed
                    new = await turn(client, "Yeni ses")
                    assert new[0] == {"delta": "Evet."}, "previous committed but undelivered terminal held the new turn"
                    assert await asyncio.wait_for(provider.closed.get(), 1) == "Atomik terminal, açık soket"
                    assert not writer_release.is_set()
                finally:
                    writer_release.set()
                assert [json.loads(row) async for row in old.aiter_lines()] == [
                    {"delta": "Misket"},
                    {"done": True, "finish_reason": "stop", "model": "fixture", "voice_terminal": 1},
                ]
            outcome = await wait_stats(client, lambda s: not s["active"])
            assert outcome["outcomes"]["complete"] == 2 and outcome["outcomes"]["disconnected"] == 0

    asyncio.run(verify())


@pytest.mark.parametrize(("mode", "error", "outcome"), [
    ("Atomik bozuk bitiş", "invalid_model_stream", "provider_error"),
    ("Tut", "live_voice_first_text_timeout", "first_text_timeout"),
])
@pytest.mark.parametrize("disconnect", [False, True])
def test_failed_atomic_provider_retires_before_backpressured_error_delivery(
    monkeypatch, mode, error, outcome, disconnect,
):
    from aura_core.application import api

    monkeypatch.setenv("AURA_CHAT_MEMORY_ENABLED", "0")

    async def verify():
        provider = StubProvider()
        error_waiting = asyncio.Event()
        unblock_writer = asyncio.Event()
        original = api._RetiringVoiceResponse
        marker = f'"error": "{error}"'.encode()

        class BackpressuredResponse(original):
            async def stream_response(self, send):
                async def blocked(result):
                    if (result["type"] == "http.response.body" and marker in result.get("body", b"")
                            and not error_waiting.is_set()):
                        error_waiting.set()
                        await unblock_writer.wait()
                    await send(result)
                await super().stream_response(blocked)

        monkeypatch.setattr(api, "_RetiringVoiceResponse", BackpressuredResponse)
        headers = dict(HEADERS, **{"X-AURA-Voice-Terminal": "1", "X-AURA-Voice-Terminal-Write": "1"})
        async with AsyncExitStack() as stack:
            client = await fixture(stack, provider, limits=replace(DEFAULT, admission_seconds=1))
            old = await stack.enter_async_context(client.stream(
                "POST", STREAM, headers=headers, json=request_body(mode),
            ))
            try:
                await asyncio.wait_for(error_waiting.wait(), 2)
                assert old.status_code == 200 and not old.is_closed
                # The replacement has to work while the old client is still
                # connected and has not seen the error, not after disconnect.
                new = await turn(client, "Yeni ses")
                assert new[0] == {"delta": "Evet."}
                assert await asyncio.wait_for(provider.closed.get(), 1) == mode
                assert not unblock_writer.is_set()
                if disconnect:
                    await old.aclose()
            finally:
                unblock_writer.set()
            if not disconnect:
                old_events = [json.loads(row) async for row in old.aiter_lines()]
                assert [event.get("error") for event in old_events] == [error]
            final = await wait_stats(client, lambda data: not data["active"])
            assert final["outcomes"][outcome] == 1
            assert final["outcomes"]["complete"] == 1
            assert final["outcomes"]["disconnected"] == 0
            assert provider.request_modes == [(mode, False), ("Yeni ses", False)]

    asyncio.run(verify())


@pytest.mark.parametrize("disconnect", [False, True])
def test_atomic_terminal_delivery_and_disconnect_do_not_release_the_native_cleanup_fence(monkeypatch, disconnect):
    from aura_core.application.service import InferenceService

    monkeypatch.setenv("AURA_CHAT_MEMORY_ENABLED", "0")

    async def verify():
        provider = StubProvider()
        close_entered = asyncio.Event()
        close_release = asyncio.Event()
        original = InferenceService.infer_stream_async
        first = True

        def protect_first_socket(self, *args, **kwargs):
            nonlocal first
            source = original(self, *args, **kwargs)
            if not first:
                return source
            first = False

            async def wrapped():
                try:
                    async for row in source:
                        yield row
                finally:
                    try:
                        close_entered.set()
                        await close_release.wait()
                    finally:
                        await source.aclose()

            return wrapped()

        monkeypatch.setattr(InferenceService, "infer_stream_async", protect_first_socket)
        headers = dict(HEADERS, **{"X-AURA-Voice-Terminal": "1", "X-AURA-Voice-Terminal-Write": "1"})
        async with AsyncExitStack() as stack:
            client = await fixture(stack, provider, limits=replace(DEFAULT, admission_seconds=1))
            old = await stack.enter_async_context(client.stream(
                "POST", STREAM, headers=headers, json=request_body("Atomik terminal, açık soket"),
            ))
            lines = old.aiter_lines()
            next_turn = None
            try:
                # The exact terminal is delivered even when native retirement
                # is genuinely in progress and its private socket lives on.
                assert json.loads(await asyncio.wait_for(anext(lines), .6)) == {"delta": "Misket"}
                assert json.loads(await asyncio.wait_for(anext(lines), .6))["voice_terminal"] == 1
                await asyncio.wait_for(close_entered.wait(), .6)
                if disconnect:
                    await old.aclose()
                next_turn = asyncio.create_task(turn(client, "Taze doğrulanmış ses"))
                evidence = await wait_stats(client, lambda s: s["waiting"])
                assert evidence["active"] and provider.closed.empty()
                assert provider.request_modes == [("Atomik terminal, açık soket", False)]
            finally:
                close_release.set()
                if next_turn is not None:
                    result = await next_turn
            assert result[0] == {"delta": "Evet."}
            assert await asyncio.wait_for(provider.closed.get(), 1) == "Atomik terminal, açık soket"
            evidence = await wait_stats(client, lambda s: not s["active"])
            assert evidence["outcomes"]["complete"] == 2 and evidence["outcomes"]["disconnected"] == 0

    asyncio.run(verify())


@pytest.mark.parametrize("mode",["normal","idle-deadline","total-deadline"])
def test_visible_voice_writer_owns_existing_deadline_and_retires_only_old_provider(monkeypatch,mode):
    """Actual local sockets, with the old browser body held before delivery."""
    from aura_core.application import api

    monkeypatch.setenv("AURA_CHAT_MEMORY_ENABLED","0")

    async def verify():
        provider=StubProvider()
        writer_entered=asyncio.Event()
        writer_release=asyncio.Event()
        writer_canceled=asyncio.Event()
        old_body_offers=[]
        original=api._RetiringVoiceResponse
        class HeldVisibleResponse(original):
            async def stream_response(self,send):
                async def hold(message):
                    raw=message.get("body",b"")
                    if b'"delta": "Vaktim var."' in raw:
                        assert b'"voice_terminal"' not in raw
                        old_body_offers.append(bytes(raw))
                        writer_entered.set()
                        try:
                            await writer_release.wait()
                        except asyncio.CancelledError:
                            writer_canceled.set()
                            raise
                    await send(message)
                await super().stream_response(hold)
        monkeypatch.setattr(api,"_RetiringVoiceResponse",HeldVisibleResponse)
        headers=dict(HEADERS,**{"X-AURA-Voice-Terminal":"1","X-AURA-Voice-Terminal-Write":"1"})
        if mode=="total-deadline":
            limits=replace(DEFAULT,admission_seconds=.75,first_text_seconds=.30,total_seconds=.40,text_idle_seconds=1.1)
        elif mode=="idle-deadline":
            limits=replace(DEFAULT,admission_seconds=.75,text_idle_seconds=.22)
        else:
            limits=replace(DEFAULT,admission_seconds=.75,text_idle_seconds=.65)
        async with AsyncExitStack() as stack:
            client=await fixture(stack,provider,limits=limits)
            async with client.stream("POST",STREAM,headers=headers,json=request_body("Artımlı atomik seçenek")) as old:
                try:
                    assert old.status_code==200
                    await asyncio.wait_for(writer_entered.wait(),1)
                    assert old_body_offers==[b'{"delta": "Vaktim var."}\n']
                    if mode=="normal":
                        # A real, shorter downstream hold is measured; it
                        # must not be reported as model latency or as a timeout.
                        await asyncio.sleep(.060)
                        writer_release.set()
                        provider.release.set()
                        assert [json.loads(row) async for row in old.aiter_lines()]==[
                            {"delta":"Vaktim var."},
                            {"done":True,"finish_reason":"stop","model":"fixture","voice_terminal":1},
                        ]
                        assert not writer_canceled.is_set()
                    else:
                        assert await asyncio.wait_for(provider.closed.get(),1)=="Artımlı atomik seçenek"
                        assert writer_canceled.is_set() and not writer_release.is_set()
                        # A bounded, typed status is not a new text response.
                        # Nothing from the failed partial can reach audio.
                        follow=await turn(client,"Yeni ses")
                        assert follow[0]=={"delta":"Evet."}
                        assert [json.loads(row) async for row in old.aiter_lines()]==[
                            {"error":"live_voice_delivery_timeout"},
                        ]
                finally:
                    writer_release.set()
            snapshot=await wait_stats(client,lambda s:not s["active"])
            expected={"idle-deadline":"stalled","total-deadline":"total_timeout"}.get(mode)
            assert snapshot["outcomes"]["complete"]==1
            assert snapshot["outcomes"]["disconnected"]==0
            delivery=snapshot["local_stream_delivery"]
            if expected:
                assert snapshot["outcomes"][expected]==1
                assert delivery["deadlines"][expected]==1
                # The replacement uses the ordinary live header contract,
                # so its unnegotiated delivery isn't counted here either.
                assert delivery["first_interim_write"]=={"samples":0,"median_ms":None,"p95_ms":None}
            else:
                assert sum(delivery["deadlines"].values())==0
                assert delivery["first_interim_write"]["samples"]==1
                assert delivery["first_interim_write"]["median_ms"]>=50
            assert snapshot["outcomes"]["provider_error"]==0
    asyncio.run(verify())


def test_blocked_terminal_delivery_status_cannot_pin_the_next_voice_turn(monkeypatch):
    """The actual HTTP writer can fail again: its bounded footer owns no provider."""
    from aura_core.application import api

    monkeypatch.setenv("AURA_CHAT_MEMORY_ENABLED","0")

    async def verify():
        provider=StubProvider()
        status_entered=asyncio.Event()
        status_aborted=asyncio.Event()
        owned_status=[]
        old_response=api._RetiringVoiceResponse
        class CannotSendAnyBody(old_response):
            async def stream_response(self,send):
                async def hold(message):
                    body=message.get("body",b"")
                    if b'"delta": "Vaktim var."' in body:
                        await asyncio.Event().wait()
                    if b'"error":"live_voice_delivery_timeout"' in body:
                        owned_status.append(bytes(body))
                        status_entered.set()
                        try:
                            await asyncio.Event().wait()
                        except asyncio.CancelledError:
                            status_aborted.set()
                            raise
                    await send(message)
                await super().stream_response(hold)
        monkeypatch.setattr(api,"_RetiringVoiceResponse",CannotSendAnyBody)
        headers=dict(HEADERS,**{"X-AURA-Voice-Terminal":"1","X-AURA-Voice-Terminal-Write":"1"})
        async with AsyncExitStack() as stack:
            client=await fixture(stack,provider,limits=replace(DEFAULT,admission_seconds=.75))
            async with client.stream("POST",STREAM,headers=headers,json=request_body("Artımlı atomik seçenek")) as old:
                assert old.status_code==200
                await asyncio.wait_for(status_entered.wait(),1)
                assert await asyncio.wait_for(provider.closed.get(),1)=="Artımlı atomik seçenek"
                # Footer remains unwritable; the new provider is independent.
                arriving=await asyncio.wait_for(turn(client,"Yeni ses"),1)
                assert arriving[0]=={"delta":"Evet."}
                assert await asyncio.wait_for(status_aborted.wait(),.8)
                try:
                    discarded=await old.aread()
                except httpx.RemoteProtocolError:
                    # Some ASGI/HTTP versions close an unfinished body rather
                    # than reporting a clean empty end to the disconnected peer.
                    discarded=b""
                assert discarded==b""
            final=await wait_stats(client,lambda s:not s["active"])
            assert final["local_stream_delivery"]["deadlines"]["stalled"]==1
            assert final["outcomes"]["complete"]==1
            assert owned_status==[b'{"error":"live_voice_delivery_timeout"}\n']
    asyncio.run(verify())
