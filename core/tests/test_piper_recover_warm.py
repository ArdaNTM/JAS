"""Actual local HTTP/MCP to an owned no-audio process; never starts Piper/ONNX."""
from __future__ import annotations

import asyncio
import json
import os
import sys
from contextlib import suppress
from pathlib import Path
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from mcp.client.stdio import StdioServerParameters

from aura_core.application.full_duplex_session import FullDuplexSessionManager
from aura_core.application.speech_api import router
from aura_core.mcp.connection import MCPConnection
from aura_core.tts import piper_worker
from aura_core.tts.piper_worker import PiperWorker
from test_live_voice_warmup import _serve


FIXTURE = Path(__file__).parent / "fixtures" / "piper_worker_substitute.py"


def read_trace(path):
    if not path.exists():
        return []
    return [json.loads(row) for row in path.read_text().splitlines(keepends=True)
            if row.endswith(chr(10))]


async def stage(path, kind, count):
    async with asyncio.timeout(3):
        while True:
            result = [row["pid"] for row in read_trace(path) if row["kind"] == kind]
            if len(result) >= count:
                return result
            await asyncio.sleep(.01)


def reaped(pid):
    if os.name == "posix":
        with pytest.raises(ProcessLookupError):
            os.kill(pid, 0)


async def cancel(task):
    task.cancel()
    with suppress(asyncio.CancelledError):
        await task


@pytest.mark.parametrize("cut", ["explicit_interrupt", "transport_disconnect"])
def test_idle_child_actually_ready_before_next_real_request_and_prior_child_reaped(tmp_path, cut):
    async def verify():
        trace, marker = tmp_path / "trace", tmp_path / "blocked"
        connection = MCPConnection(read_timeout_seconds=6, cancel_active_calls=True)
        await connection.connect_stdio(StdioServerParameters(
            command=sys.executable, args=["-u", str(FIXTURE), "mcp", str(marker)],
            env={"PYTHONPATH": str(Path(__file__).resolve().parents[1] / "src"), "PYTHONDONTWRITEBYTECODE": "1",
                 "PIPER_STANDIN_PREPARE_LOG": str(trace), "PIPER_STANDIN_RECOVER_WARM": "1"},
        ))
        spoken = []
        class Voice:
            async def synthesize(self, text, *, session_id):
                return await connection.call_tool("synthesize", {"text": text})
        class Player:
            async def play(self, audio, *, session_id, speech_request_id):
                spoken.append((speech_request_id, audio["pid"]))
            async def stop(self, *, session_id):
                pass
        app = FastAPI()
        app.include_router(router)
        app.state.speech_session_manager = FullDuplexSessionManager(
            recognizer=object(), synthesizer=Voice(), player=Player(),
        )
        app.state.http_bearer_token = token = "t" * 40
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
                active = asyncio.create_task(say("Bekle", retiring))
                try:
                    (old,) = await stage(trace, "synthesize", 1)
                    if cut == "explicit_interrupt":
                        ack = await http.post(path + "/interrupt", json=body)
                        assert ack.status_code == 200 and ack.json()["state"] == "listening"
                        assert (await active).status_code == 409
                    else:
                        await cancel(active)
                    original, replacement = await stage(trace, "ready", 2)
                    assert old == original and replacement != old
                    reaped(old)
                    assert spoken == []
                    assert read_trace(trace) == [
                        {"kind": "spawn", "pid": old}, {"kind": "ready", "pid": old},
                        {"kind": "synthesize", "pid": old}, {"kind": "spawn", "pid": replacement},
                        {"kind": "ready", "pid": replacement},
                    ], "No synthesized phrase or audio during background readiness."
                    first, second = str(uuid4()), str(uuid4())
                    assert (await say("Devam", first)).status_code == 200
                    assert (await say("Daha sonra", second)).status_code == 200
                    assert spoken == [(first, replacement), (second, replacement)]
                    assert await stage(trace, "spawn", 2) == [old, replacement]
                finally:
                    if not active.done():
                        await cancel(active)
        finally:
            await asyncio.wait_for(connection.close(), 4)

    asyncio.run(verify())


@pytest.mark.parametrize("shutdown", [False, True])
def test_unready_idle_child_is_reaped_on_deadline_or_shutdown_and_does_not_repeat(tmp_path, monkeypatch, shutdown):
    async def verify():
        trace = tmp_path / "idle.trace"
        marker = tmp_path / "blocked"
        monkeypatch.setenv("PIPER_STANDIN_PREPARE_LOG", str(trace))
        monkeypatch.setenv("PIPER_STANDIN_DELAY_RECOVERY_SECONDS", "60")
        if not shutdown:
            monkeypatch.setattr(piper_worker, "_RECOVERY_TIMEOUT_SECONDS", .4)
        worker = PiperWorker((sys.executable, "-u", str(FIXTURE), "worker", str(marker)), recover_warm_after_cut=True)
        try:
            await worker.warm()
            pending = asyncio.create_task(worker.synthesize("Bekle"))
            await stage(trace, "synthesize", 1)
            await cancel(pending)
            old, stalled = await stage(trace, "spawn", 2)
            if shutdown:
                await asyncio.wait_for(worker.close(), 2)
            else:
                async with asyncio.timeout(2):
                    while worker._recovery is not None:
                        await asyncio.sleep(.01)
            assert worker._process is None and worker._recovery is None
            reaped(old)
            reaped(stalled)
            assert await stage(trace, "ready", 1) == [old]
            assert await stage(trace, "spawn", 2) == [old, stalled]
            if shutdown:
                with pytest.raises(RuntimeError, match="Local voice worker is closed"):
                    await worker.warm()
            else:
                monkeypatch.delenv("PIPER_STANDIN_DELAY_RECOVERY_SECONDS")
                assert (await worker.synthesize("Tekrar dene"))["pid"] not in {stalled, old}
        finally:
            await worker.close()

    asyncio.run(verify())


@pytest.mark.parametrize("policy", ["off", "cooldown", "unconfirmed-reap", "queued-real-request"])
def test_only_expected_branch_may_prepare_a_replacement(tmp_path, monkeypatch, policy):
    async def verify():
        trace, marker = tmp_path / "guard.trace", tmp_path / "blocked"
        monkeypatch.setenv("PIPER_STANDIN_PREPARE_LOG", str(trace))
        monkeypatch.setattr(piper_worker, "_RECOVERY_COOLDOWN_SECONDS", 60)
        worker = PiperWorker((sys.executable, "-u", str(FIXTURE), "worker", str(marker)),
                             recover_warm_after_cut=policy != "off")
        if policy == "unconfirmed-reap":
            real = worker._dispose
            async def not_confirmed(child):
                await real(child)  # Owned test child still genuinely killed.
                return False
            monkeypatch.setattr(worker, "_dispose", not_confirmed)
        pending = queued = None
        try:
            await worker.warm()
            pending = asyncio.create_task(worker.synthesize("Bekle"))
            await stage(trace, "synthesize", 1)
            if policy == "queued-real-request":
                queued = asyncio.create_task(worker.synthesize("Sonraki gerçek yanıt"))
                await asyncio.sleep(0)
                assert not queued.done()
            await cancel(pending)
            if policy == "queued-real-request":
                response = await asyncio.wait_for(queued, 3)
                original, replacement = await stage(trace, "ready", 2)
                assert response["pid"] == replacement != original
                async with asyncio.timeout(1):
                    while worker._recovery is not None:
                        await asyncio.sleep(.01)
                assert await stage(trace, "spawn", 2) == [original, replacement]
            elif policy == "cooldown":
                await stage(trace, "ready", 2)
                pending = asyncio.create_task(worker.synthesize("Bekle"))
                await stage(trace, "synthesize", 2)
                await cancel(pending)
                assert worker._recovery is None
                assert len(await stage(trace, "spawn", 2)) == 2
            else:
                assert worker._recovery is None
                assert len(await stage(trace, "spawn", 1)) == 1
        finally:
            for task in (pending, queued):
                if task is not None and not task.done():
                    await cancel(task)
            await worker.close()

    asyncio.run(verify())


@pytest.mark.parametrize(("flag", "profile", "enabled"), [
    (None, "antalia", False), ("0", "antalia", False), ("true", "antalia", False),
    ("1", "", False), ("1", " ANTALIA ", True),
])
def test_bundled_entry_requires_explicit_flag_and_pinned_profile(monkeypatch, flag, profile, enabled):
    from test_piper_turkish_tts import load_script
    class StopBeforeNative(RuntimeError):
        pass
    seen = []
    module = load_script()
    class StopAtReadiness:
        def __init__(self, argv, *, recover_warm_after_cut=False, activate_on_handle=False):
            assert activate_on_handle is True
            seen.append((argv, recover_warm_after_cut))
        async def warm(self):
            raise StopBeforeNative
        async def close(self):
            pass
    monkeypatch.setattr(module, "PiperWorker", StopAtReadiness)
    monkeypatch.setenv("AURA_PIPER_VOICE_PROFILE", profile)
    if flag is None:
        monkeypatch.delenv("AURA_PIPER_WARM_RECOVERY", raising=False)
    else:
        monkeypatch.setenv("AURA_PIPER_WARM_RECOVERY", flag)
    with pytest.raises(StopBeforeNative):
        asyncio.run(module.main())
    [(argv, selected)] = seen
    assert selected is enabled
    assert argv == (sys.executable, "-u", str(Path(module.__file__).resolve()), "--synthesis-worker")
