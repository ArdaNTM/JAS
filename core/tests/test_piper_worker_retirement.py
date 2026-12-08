"""Production HTTP speech session -> actual MCP stdio -> owned fake voice child."""
from __future__ import annotations

import asyncio
import os
import socket
import sys
from contextlib import suppress
from pathlib import Path
from uuid import uuid4

import httpx
import uvicorn
from fastapi import FastAPI
from mcp.client.stdio import StdioServerParameters

from aura_core.application.full_duplex_session import FullDuplexSessionManager
from aura_core.application.speech_api import router
from aura_core.mcp.connection import MCPConnection
from aura_core.tts.piper_worker import PiperWorker


_FIXTURE = Path(__file__).parent / "fixtures" / "piper_worker_substitute.py"


def test_correlated_http_disconnect_retires_mcp_worker_and_preserves_warm_next_turn(tmp_path):
    async def verify():
        marker = tmp_path / "fake-pid.txt"
        connection = MCPConnection(read_timeout_seconds=6, cancel_active_calls=True)
        await connection.connect_stdio(StdioServerParameters(
            command=sys.executable, args=["-u", str(_FIXTURE), "mcp", str(marker)],
            env={"PYTHONPATH": str(Path(__file__).resolve().parents[1] / "src"), "PYTHONDONTWRITEBYTECODE": "1"},
        ))
        played = []

        class FakeVoiceThroughMCP:
            async def synthesize(self, text, *, session_id):
                return await connection.call_tool("synthesize", {"text": text})

        class FakePlayer:
            async def play(self, audio, *, session_id, speech_request_id=None):
                played.append((speech_request_id, audio["pid"]))

            async def stop(self, *, session_id):
                pass

        app = FastAPI()
        app.include_router(router)
        app.state.speech_session_manager = FullDuplexSessionManager(
            recognizer=object(), synthesizer=FakeVoiceThroughMCP(), player=FakePlayer(),
        )
        token = app.state.http_bearer_token = "t" * 40
        app.state.http_principal_id = "local_owner"
        server = uvicorn.Server(uvicorn.Config(app, lifespan="off", log_level="error", timeout_graceful_shutdown=1))
        try:
            with socket.socket() as sock:
                sock.bind(("127.0.0.1", 0))
                task = asyncio.create_task(server.serve(sockets=[sock]))
                try:
                    async with asyncio.timeout(4):
                        while not server.started and not task.done():
                            await asyncio.sleep(.01)
                    assert server.started
                    async with httpx.AsyncClient(
                        base_url=f"http://127.0.0.1:{sock.getsockname()[1]}",
                        headers={"Authorization": f"Bearer {token}"}, trust_env=False, timeout=4,
                    ) as client:
                        path = "/api/speech/sessions"
                        body = {"session_id": "test", "confirmed": True}
                        assert (await client.post(path, json=body)).status_code == 200

                        def submit(text, request_id):
                            return client.post(f"{path}/speak", json={
                                **body, "text": text, "speech_request_id": request_id,
                            })

                        assert (await submit("İlk sıcak yanıt", str(uuid4()))).status_code == 200
                        pid = played[-1][1]
                        assert (await submit("İkinci sıcak yanıt", str(uuid4()))).status_code == 200
                        assert played[-1][1] == pid
                        retired_id = str(uuid4())
                        stalled = asyncio.create_task(submit("Bekle", retired_id))
                        async with asyncio.timeout(2):
                            while not marker.is_file() or not marker.stat().st_size:
                                await asyncio.sleep(.01)
                        assert int(marker.read_text()) == pid
                        stalled.cancel()
                        with suppress(asyncio.CancelledError):
                            await stalled
                        fresh_id = str(uuid4())
                        async with asyncio.timeout(3):
                            assert (await submit("Devam", fresh_id)).status_code == 200
                        assert played[-1][0] == fresh_id and played[-1][1] != pid
                        assert retired_id not in {request_id for request_id, _ in played}
                        if os.name == "posix":
                            try:
                                os.kill(pid, 0)
                            except ProcessLookupError:
                                pass
                            else:
                                raise AssertionError("Cancelled local worker was not reaped")
                        new_pid = played[-1][1]
                        assert (await submit("Yine devam", str(uuid4()))).status_code == 200
                        assert played[-1][1] == new_pid
                finally:
                    server.should_exit = True
                    await asyncio.wait_for(task, 4)
        finally:
            await asyncio.wait_for(connection.close(), 4)

    asyncio.run(verify())


def test_cancelled_queued_waiter_does_not_stop_active_worker(tmp_path):
    async def verify():
        marker = tmp_path / "worker.txt"
        worker = PiperWorker((sys.executable, "-u", str(_FIXTURE), "worker", str(marker)))
        await worker.warm()
        try:
            original = (await worker.synthesize("Hazır"))["pid"]
            running = asyncio.create_task(worker.synthesize("Bekle"))
            async with asyncio.timeout(2):
                while not marker.is_file() or not marker.stat().st_size:
                    await asyncio.sleep(.01)
            queued = asyncio.create_task(worker.synthesize("Beni gönderme"))
            await asyncio.sleep(0)
            queued.cancel()
            with suppress(asyncio.CancelledError):
                await queued
            assert not running.done()
            assert worker._process.pid == original
            running.cancel()
            with suppress(asyncio.CancelledError):
                await running
            assert worker._process is None
            assert (await worker.synthesize("Yeni"))["pid"] != original
        finally:
            await worker.close()

    asyncio.run(verify())


def test_cancel_before_spawn_handle_is_assigned_reaps_late_child(tmp_path, monkeypatch):
    async def verify():
        started = asyncio.Event()
        give_handle = asyncio.Event()
        reaped = asyncio.Event()
        real_spawn = asyncio.create_subprocess_exec
        owned = None
        worker = PiperWorker((sys.executable, "-u", str(_FIXTURE), "worker", str(tmp_path / "unused")))
        real_dispose = worker._dispose

        async def late_spawn(*argv, **kwargs):
            nonlocal owned
            owned = await real_spawn(*argv, **kwargs)
            started.set()
            await give_handle.wait()
            return owned

        async def observe_dispose(child):
            assert child is owned
            await real_dispose(child)
            reaped.set()

        monkeypatch.setattr(asyncio, "create_subprocess_exec", late_spawn)
        monkeypatch.setattr(worker, "_dispose", observe_dispose)
        pending = asyncio.create_task(worker.warm())
        async with asyncio.timeout(2):
            await started.wait()
            pending.cancel()
            with suppress(asyncio.CancelledError):
                await pending
            assert worker._process is None
            give_handle.set()
            await reaped.wait()
            assert owned.returncode is not None

    asyncio.run(verify())
