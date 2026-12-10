"""Exact bounded reply retirement on a real owned subprocess (no Piper/ONNX)."""
from __future__ import annotations

import asyncio
import json
import os
from pathlib import Path
import subprocess
import sys
import time

import pytest

from aura_core.tts.piper_continuity import PiperContinuityState
from aura_core.tts.piper_worker import PiperWorker
from test_piper_recover_warm import FIXTURE, reaped, stage


async def cancelled(task):
    with pytest.raises(asyncio.CancelledError):
        await task


def worker_setup(tmp_path, monkeypatch, *, enabled=True, handshake=True):
    trace = tmp_path / "events"
    marker = tmp_path / "hold"
    gate = tmp_path / "release"
    monkeypatch.setenv("PIPER_STANDIN_PREPARE_LOG", str(trace))
    monkeypatch.setenv("PIPER_STANDIN_FLUSH_GATE", str(gate))
    if handshake:
        monkeypatch.setenv("PIPER_STANDIN_BOOT", "1")
    worker = PiperWorker((sys.executable, "-u", str(FIXTURE), "worker", str(marker)),
                         recover_warm_after_cut=enabled, activate_on_handle=handshake)
    return worker, trace, gate


def test_cut_after_native_reply_has_started_does_not_reload_completed_synthesis(tmp_path, monkeypatch):
    async def verify():
        worker, trace, gate = worker_setup(tmp_path, monkeypatch)
        # Represents a separately enforced fake new-process startup cost.
        # The same bytes/processes are used for old/candidate; no ONNX model.
        monkeypatch.setenv("PIPER_STANDIN_DELAY_RECOVERY_SECONDS", ".34")
        try:
            await worker.warm()
            original = (await stage(trace, "ready", 1))[0]
            obsolete = asyncio.create_task(worker.synthesize("Kesilecek"))
            assert await stage(trace, "reply-prefix", 1) == [original]
            await asyncio.sleep(.02)  # let the parent acknowledge the actual prefix in its pipe
            started = time.perf_counter()
            obsolete.cancel()
            await asyncio.sleep(.008)
            gate.touch()
            current = asyncio.create_task(worker.synthesize("Sonraki ses"))
            await cancelled(obsolete)
            fresh = await asyncio.wait_for(current, 2)
            elapsed_ms = (time.perf_counter() - started) * 1000
            print(f"cut-to-next-synthetic-worker-reply_ms={elapsed_ms:.2f} reused={fresh['pid'] == original}")
            if os.getenv("AURA_EXPECT_OLD_WORKER_CUT") != "1":
                assert fresh["pid"] == original
                assert "voice_profile" not in fresh, "cancelled frame must never become the next frame"
                assert "native_reply_ticket" not in fresh, "no native wire identifiers escape"
                assert worker.continuity_snapshot() == (PiperContinuityState.READY, True)
                assert await stage(trace, "spawn", 1) == [original]
            else:
                assert fresh["pid"] != original
                reaped(original)
                assert await stage(trace, "spawn", 2) == [original, fresh["pid"]]
        finally:
            await worker.close()

    asyncio.run(verify())


@pytest.mark.parametrize("old_mode", ["stalled", "error", "broken", "wrong-profile", "wrong-ticket", "before-output"])
def test_failed_or_unproven_old_framing_keeps_hard_retirement(tmp_path, monkeypatch, old_mode):
    async def verify():
        worker, trace, gate = worker_setup(tmp_path, monkeypatch)
        try:
            await worker.warm()
            original = (await stage(trace, "ready", 1))[0]
            obsolete = asyncio.create_task(worker.synthesize("Bekle" if old_mode == "before-output" else "Kesilecek"))
            if old_mode == "before-output":
                await stage(trace, "synthesize", 1)
            else:
                await stage(trace, "reply-prefix", 1)
            await asyncio.sleep(.018)
            obsolete.cancel()
            if old_mode not in {"stalled", "before-output"}:
                await asyncio.sleep(.006)
                gate.write_text(old_mode)
            await cancelled(obsolete)
            fresh = await asyncio.wait_for(worker.synthesize("Bir sonraki"), 3)
            assert fresh["pid"] != original
            assert fresh.get("voice_profile") is None
            reaped(original)
            assert await stage(trace, "spawn", 2) == [original, fresh["pid"]]
        finally:
            await worker.close()

    asyncio.run(verify())


@pytest.mark.parametrize("setting", ["opt-out", "unactivated"])
def test_existing_opt_out_and_non_pinned_process_never_take_flush_path(tmp_path, monkeypatch, setting):
    async def verify():
        worker, trace, gate = worker_setup(tmp_path, monkeypatch, enabled=setting != "opt-out",
                                           handshake=setting != "unactivated")
        try:
            await worker.warm()
            original = (await stage(trace, "ready", 1))[0]
            old = asyncio.create_task(worker.synthesize("Kesilecek"))
            assert await stage(trace, "reply-prefix", 1) == [original]
            await asyncio.sleep(.018)
            old.cancel()
            await asyncio.sleep(.008)
            gate.touch()
            await cancelled(old)
            fresh = await asyncio.wait_for(worker.synthesize("Sonraki ses"), 3)
            assert fresh["pid"] != original
            reaped(original)
        finally:
            await worker.close()

    asyncio.run(verify())


def test_shutdown_while_discarding_old_reply_cannot_retain_an_active_child(tmp_path, monkeypatch):
    async def verify():
        worker, trace, gate = worker_setup(tmp_path, monkeypatch)
        await worker.warm()
        original = (await stage(trace, "ready", 1))[0]
        old = asyncio.create_task(worker.synthesize("Kesilecek"))
        await stage(trace, "reply-prefix", 1)
        await asyncio.sleep(.018)
        old.cancel()
        closing = asyncio.create_task(worker.close())
        await asyncio.sleep(.006)
        gate.touch()
        await cancelled(old)
        await asyncio.wait_for(closing, 3)
        reaped(original)
        assert not worker._process and not worker._recovery
        assert await stage(trace, "spawn", 1) == [original]
        with pytest.raises(RuntimeError, match="closed"):
            await worker.synthesize("Sonraki ses")

    asyncio.run(verify())


@pytest.mark.parametrize("mode", ["cut", "disconnect"])
def test_real_local_http_and_mcp_cut_does_not_publish_retired_waveform(tmp_path, mode):
    import httpx
    from fastapi import FastAPI
    from mcp.client.stdio import StdioServerParameters
    from uuid import uuid4

    from aura_core.application import speech_api
    from aura_core.application.full_duplex_session import FullDuplexSessionManager
    from aura_core.mcp.connection import MCPConnection
    from test_live_voice_warmup import _serve

    async def verify():
        trace, gate = tmp_path / "events", tmp_path / "gate"
        connection = MCPConnection(read_timeout_seconds=6, cancel_active_calls=True)
        await connection.connect_stdio(StdioServerParameters(
            command=sys.executable, args=["-u", str(FIXTURE), "mcp", str(tmp_path / "stalled")],
            env={"PYTHONPATH": str(Path(__file__).resolve().parents[1] / "src"), "PYTHONDONTWRITEBYTECODE": "1",
                 "PIPER_STANDIN_BOOT": "1", "PIPER_STANDIN_RECOVER_WARM": "1",
                 "PIPER_STANDIN_PREPARE_LOG": str(trace), "PIPER_STANDIN_FLUSH_GATE": str(gate),
                 "PIPER_STANDIN_RELEASE_ON_FLUSH_CANCEL": str(gate),
                 "PIPER_STANDIN_DELAY_RECOVERY_SECONDS": ".34"},
        ))
        spoken, stops = [], []

        class Voice:
            async def synthesize(self, text, *, session_id):
                reply = await connection.call_tool("synthesize", {"text": text})
                assert "native_reply_ticket" not in reply
                return reply

        class Player:
            async def play(self, audio, *, session_id, speech_request_id):
                spoken.append((session_id, speech_request_id, audio["pid"], audio.get("voice_profile")))

            async def stop(self, *, session_id):
                stops.append(session_id)

        app = FastAPI()
        app.include_router(speech_api.router)
        app.state.speech_session_manager = FullDuplexSessionManager(recognizer=object(), synthesizer=Voice(), player=Player())
        app.state.http_bearer_token = token = "t" * 40   # synthetic loopback fixture only
        app.state.http_principal_id = "local_owner"
        body = {"session_id": "test", "confirmed": True}
        path = "/api/speech/sessions"
        try:
            async with _serve(app) as base, httpx.AsyncClient(base_url=base, trust_env=False, timeout=4,
                                                              headers={"Authorization": "Bearer " + token}) as http:
                assert (await http.post(path, json=body)).status_code == 200
                def say(text, ticket):
                    return http.post(path + "/speak", json={**body, "text": text, "speech_request_id": ticket})
                retiring = str(uuid4())
                active = asyncio.create_task(say("Kesilecek", retiring))
                try:
                    (original,) = await stage(trace, "reply-prefix", 1)
                    await asyncio.sleep(.02)
                    started = time.perf_counter()
                    if mode == "cut":
                        ack = await http.post(path + "/interrupt", json=body)
                        assert ack.status_code == 200 and ack.json()["state"] == "listening"
                        assert stops == ["test"]
                        assert (await active).status_code == 409
                    else:
                        active.cancel()
                        await cancelled(active)
                    replacement = str(uuid4())
                    response = await say("Yeni ses", replacement)
                    assert response.status_code == 200
                    assert response.json()["speech_request_id"] == replacement
                    assert len(spoken) == 1 and spoken[0][:2] == ("test", replacement)
                    print(f"{mode}-to-next-synthetic-http-reply_ms={(time.perf_counter()-started)*1000:.2f}"
                          f" reused={spoken[0][2] == original}")
                    if os.getenv("AURA_EXPECT_OLD_WORKER_CUT") != "1":
                        assert spoken == [("test", replacement, original, None)]
                        assert await stage(trace, "spawn", 1) == [original]
                        assert await stage(trace, "reply-finished", 1) == [original]
                    else:
                        assert spoken[0][2] != original
                        reaped(original)
                finally:
                    if not active.done():
                        active.cancel()
                        await cancelled(active)
        finally:
            await asyncio.wait_for(connection.close(), 4)

    asyncio.run(verify())


def test_unsolicited_duplicate_retired_frame_cannot_become_new_result(tmp_path, monkeypatch):
    async def verify():
        worker, trace, gate = worker_setup(tmp_path, monkeypatch)
        try:
            await worker.warm()
            original = (await stage(trace, "ready", 1))[0]
            obsolete = asyncio.create_task(worker.synthesize("Kesilecek"))
            await stage(trace, "reply-prefix", 1)
            await asyncio.sleep(.018)
            obsolete.cancel()
            await asyncio.sleep(.006)
            gate.write_text("duplicate")
            await cancelled(obsolete)
            with pytest.raises(RuntimeError, match="reply ticket"):
                await worker.synthesize("Benzersiz yeni yanıt")
            reaped(original)
            assert worker._process is None
            assert worker.continuity_snapshot()[0] is PiperContinuityState.UNCONFIRMED
            fresh = await asyncio.wait_for(worker.synthesize("Sonraki ses"), 3)
            assert fresh["pid"] != original
            assert "native_reply_ticket" not in fresh
        finally:
            await worker.close()

    asyncio.run(verify())


def test_packaged_child_frames_legacy_and_exact_opt_in_without_exposing_ticket_to_synthesizer():
    from aura_core.tts.piper_worker import PIPER_BOOT_SIGNAL

    entry = Path(__file__).resolve().parents[1] / "scripts/piper_tts_mcp.py"
    # This executes the actual packaged script's stdio worker entry and output
    # framing, replacing only asset loading and native waveform generation.
    run_entry = """
import runpy
import sys
worker = runpy.run_path(sys.argv[1])["_synthesis_worker_main"]
def synthesize(text):
    if text == "Çalışmaz":
        raise RuntimeError("no synthetic output")
    assert text in {"Eski akış", "İlk yeni akış", "Son yeni akış"}
    return {"provider": "piper", "mime_type": "audio/wav"}
worker.__globals__["validate_configuration"] = lambda: None
worker.__globals__["synthesize"] = synthesize
worker()
"""
    first, failure, second = "a" * 24, "b" * 24, "c" * 24
    messages = [
        {"text": "Eski akış"},
        {"text": "İlk yeni akış", "native_reply_ticket": first},
        {"text": "İzin verilmeyen giriş", "native_reply_ticket": "bogus"},
        {"text": "Çalışmaz", "native_reply_ticket": failure},
        {"text": "Son yeni akış", "native_reply_ticket": second},
    ]
    reply = subprocess.run([sys.executable, "-B", "-c", run_entry, str(entry)],
                           input=PIPER_BOOT_SIGNAL + b"".join(json.dumps(message).encode() + b"\n" for message in messages),
                           capture_output=True, timeout=7, check=True)
    assert reply.stderr == b""
    assert [json.loads(row) for row in reply.stdout.splitlines()] == [
        {"ready": True},
        {"provider": "piper", "mime_type": "audio/wav"},
        {"provider": "piper", "mime_type": "audio/wav", "native_reply_ticket": first},
        {"error": "ValueError"},
        {"error": "RuntimeError", "native_reply_ticket": failure},
        {"provider": "piper", "mime_type": "audio/wav", "native_reply_ticket": second},
    ]
