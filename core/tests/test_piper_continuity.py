"""Fresh local HTTP+stdio proof without Piper, native audio or private inputs."""
import asyncio
import sys
from contextlib import asynccontextmanager
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from mcp.client.stdio import StdioServerParameters
from mcp.shared.exceptions import MCPError

from aura_core.application.full_duplex_session import FullDuplexSessionManager
from aura_core.application.speech_api import router
from aura_core.mcp.connection import MCPConnection
from fixtures.piper_fixture_gateway import fixture_gateway
from test_live_voice_warmup import _serve
from test_piper_recover_warm import FIXTURE, cancel, read_trace, reaped, stage

AUTH = {"Authorization": "Bearer " + "t" * 40}
URL = "/api/speech/sessions"
DIAG = "/api/speech/live-diagnostics"
SESSION = {"session_id": "test", "confirmed": True}


@asynccontextmanager
async def local_fixture(tmp_path, *, with_gateway=False, **options):
    events, reads = tmp_path / "events", tmp_path / "reads"
    conn = MCPConnection(read_timeout_seconds=6, cancel_active_calls=True)
    env = {"PYTHONPATH": str(Path(__file__).resolve().parents[1] / "src"), "PYTHONDONTWRITEBYTECODE": "1",
           "PIPER_STANDIN_PREPARE_LOG": str(events), "PIPER_STANDIN_RECOVER_WARM": "1",
           "PIPER_STANDIN_CONTINUITY": "1", "PIPER_STANDIN_RESOURCE_READ_MARKER": str(reads), **options}
    await conn.connect_stdio(StdioServerParameters(
        command=sys.executable, args=["-u", str(FIXTURE), "mcp", str(tmp_path / "block")], env=env,
    ))
    played = []
    class Voice:
        async def synthesize(self, text, *, session_id):
            return await conn.call_tool("synthesize", {"text": text})
    class Player:
        async def play(self, audio, *, session_id, speech_request_id):
            played.append((speech_request_id, audio["pid"]))
        async def stop(self, *, session_id):
            pass
    app = FastAPI()
    app.include_router(router)
    app.state.http_bearer_token = "t" * 40
    app.state.http_principal_id = "local_owner"
    registry, permissions, gateway_speaker = fixture_gateway(conn)
    app.state.kernel = SimpleNamespace(provider_registry=registry)
    app.state.fixture_tts_permissions = permissions
    speaker = gateway_speaker if with_gateway else Voice()
    app.state.speech_session_manager = FullDuplexSessionManager(recognizer=object(), synthesizer=speaker, player=Player())
    try:
        async with _serve(app) as base, httpx.AsyncClient(base_url=base, trust_env=False, timeout=4) as http:
            yield app, http, conn, events, reads, played
    finally:
        await asyncio.wait_for(conn.close(), 4)


async def status(http):
    response = await http.get(DIAG, headers=AUTH)
    assert response.status_code == 200 and response.headers["Cache-Control"] == "no-store"
    return response.json()["piper_continuity"]


@pytest.mark.parametrize(("delay", "deadline", "expected"), [
    (".7", "4", "ready"), ("60", ".4", "timeout"),
])
def test_actual_worker_restart_reported_after_owner_cut_before_following_request(tmp_path, delay, deadline, expected):
    async def verify():
        async with local_fixture(tmp_path, PIPER_STANDIN_DELAY_RECOVERY_SECONDS=delay,
                                 PIPER_STANDIN_READY_TIMEOUT=deadline) as (app, http, mcp, events, reads, played):
            assert [tool.name for tool in (await mcp.list_tools()).tools] == ["synthesize"]
            assert (await http.get(DIAG)).status_code == 401
            app.state.http_principal_id = "viewer"
            assert (await http.get(DIAG, headers=AUTH)).status_code == 403
            app.state.http_principal_id = "local_owner"
            with pytest.raises(MCPError):
                await mcp.read_resource_if_idle("aura://other/resource")
            assert await status(http) == {"state":"ready", "recovery_enabled":True, "read":"observed"}
            assert (await http.post(URL, headers=AUTH, json=SESSION)).status_code == 200
            started = asyncio.create_task(http.post(URL + "/speak", headers=AUTH, json={
                **SESSION, "text": "Bekle", "speech_request_id": str(uuid4()),
            }))
            try:
                await stage(events, "synthesize", 1)
                count = reads.read_text()
                assert await status(http) == {"state":"unconfirmed", "recovery_enabled":None, "read":"provider_busy"}
                assert reads.read_text() == count
                assert (await http.post(URL + "/interrupt", headers=AUTH, json=SESSION)).status_code == 200
                assert (await started).status_code == 409
                await stage(events, "spawn", 2)
                assert (await status(http))["state"] == "restarting"
                async with asyncio.timeout(3):
                    while (observed := await status(http))["state"] == "restarting":
                        await asyncio.sleep(.025)
                assert observed == {"state":expected, "recovery_enabled":True, "read":"observed"}
                assert [row["kind"] for row in read_trace(events)].count("synthesize") == 1
                assert played == []
            finally:
                if not started.done():
                    await cancel(started)
    asyncio.run(verify())


async def observe_terminal_retirement(observe, expected, *, deadline=3.0):
    """Distinguish a bounded diagnostic read miss from a worker state.

    The gate still requires two authenticated terminal observations. Busy,
    missing, and contradictory observation states cannot be made green.
    """
    terminal = {"state": expected, "recovery_enabled": True, "read": "observed"}
    restarting = {"state": "restarting", "recovery_enabled": True, "read": "observed"}
    timed_read = {"state": "unconfirmed", "read": "read_timeout", "recovery_enabled": None}
    seen_terminal = consecutive = False
    async with asyncio.timeout(deadline):
        while True:
            observed = await observe()
            if observed == terminal:
                if consecutive:
                    return observed
                consecutive = seen_terminal = True
            else:
                assert observed == timed_read or (not seen_terminal and observed == restarting), observed
                consecutive = False
            await asyncio.sleep(.005)


@pytest.mark.parametrize(("unconfirmed", "expected"), [("0", "timeout"), ("1", "unconfirmed")])
def test_owner_observes_restart_until_timed_out_child_retirement_is_known(tmp_path, unconfirmed, expected):
    async def verify():
        release = tmp_path / "reap-allowed"
        waiting = release.with_suffix(".waiting")
        async with local_fixture(
            tmp_path,
            PIPER_STANDIN_DELAY_RECOVERY_SECONDS="60",
            PIPER_STANDIN_READY_TIMEOUT=".4",
            PIPER_STANDIN_RECOVERY_REAP_GATE=str(release),
            PIPER_STANDIN_RECOVERY_REAP_UNCONFIRMED=unconfirmed,
        ) as (_, http, _, events, _, played):
            assert (await http.post(URL, headers=AUTH, json=SESSION)).status_code == 200
            started = asyncio.create_task(http.post(URL + "/speak", headers=AUTH, json={
                **SESSION, "text": "Bekle", "speech_request_id": str(uuid4()),
            }))
            try:
                (old,) = await stage(events, "synthesize", 1)
                assert (await http.post(URL + "/interrupt", headers=AUTH, json=SESSION)).status_code == 200
                assert (await started).status_code == 409
                async with asyncio.timeout(3):
                    while not waiting.exists() or not waiting.read_text():
                        await asyncio.sleep(.005)
                replacement = int(waiting.read_text())
                assert replacement != old
                reaped(old)
                reaped(replacement)
                assert await status(http) == {"state":"restarting", "recovery_enabled":True, "read":"observed"}
                assert await status(http) == {"state":"restarting", "recovery_enabled":True, "read":"observed"}
                release.touch()
                assert await observe_terminal_retirement(lambda: status(http), expected) == {
                    "state": expected, "recovery_enabled": True, "read": "observed",
                }
                assert read_trace(events) == [
                    {"kind": "spawn", "pid": old}, {"kind": "ready", "pid": old},
                    {"kind": "synthesize", "pid": old}, {"kind": "spawn", "pid": replacement},
                ]
                assert played == []
            finally:
                release.touch()
                if not started.done():
                    await cancel(started)
    asyncio.run(verify())


def test_idle_resource_read_cannot_hold_up_real_speech(tmp_path):
    async def verify():
        async with local_fixture(tmp_path, PIPER_STANDIN_RESOURCE_READ_DELAY="60") as (_, http, _, events, reads, played):
            assert (await http.post(URL, headers=AUTH, json=SESSION)).status_code == 200
            observation = asyncio.create_task(status(http))
            try:
                async with asyncio.timeout(1):
                    while not reads.exists():
                        await asyncio.sleep(.005)
                reply = await asyncio.wait_for(http.post(URL + "/speak", headers=AUTH, json={
                    **SESSION, "text": "Devam", "speech_request_id": str(uuid4()),
                }), timeout=2)
                assert reply.status_code == 200 and len(played) == 1
                assert (await observation)["read"] == "provider_busy"
                assert [row["kind"] for row in read_trace(events)] == ["spawn", "ready", "synthesize"]
                assert await status(http) == {"state":"unconfirmed", "read":"read_timeout", "recovery_enabled":None}
            finally:
                if not observation.done():
                    await cancel(observation)
    asyncio.run(verify())


def test_registered_generic_provider_cannot_be_read_as_bundled_antalia(tmp_path):
    from aura_core.mcp.mcp_provider import MCPProvider

    async def verify():
        async with local_fixture(tmp_path) as (app, http, conn, events, reads, played):
            registry = app.state.kernel.provider_registry
            (record,) = registry.records()
            assert record.definition.provider_id == "tts.piper"
            registry.unregister("tts.piper")
            registry.register(record.definition, MCPProvider(conn))
            reply = await http.get(DIAG, headers=AUTH)
            assert reply.status_code == 200 and "piper_continuity" not in reply.json()
            assert not reads.exists()
            assert [row["kind"] for row in read_trace(events)] == ["spawn", "ready"] and played == []
    asyncio.run(verify())


def test_retirement_observer_does_not_promote_a_read_timeout_to_confirmed_state():
    async def verify():
        timed_read = {"state":"unconfirmed","read":"read_timeout","recovery_enabled":None}
        terminal = {"state":"timeout","read":"observed","recovery_enabled":True}
        observations = iter([
            timed_read, {"state":"restarting","read":"observed","recovery_enabled":True},
            terminal, timed_read, terminal, terminal,
        ])
        async def sample():
            return next(observations)
        assert await observe_terminal_retirement(sample, "timeout") == terminal
        assert list(observations) == []

        async def always_uncertain():
            return timed_read
        with pytest.raises(TimeoutError):
            await observe_terminal_retirement(always_uncertain, "timeout", deadline=.03)
    asyncio.run(verify())


@pytest.mark.parametrize("bad", [
    {"state":"ready","read":"observed","recovery_enabled":True},
    {"state":"unconfirmed","read":"provider_busy","recovery_enabled":None},
    {"state":"restarting","read":"observed","recovery_enabled":True},
])
def test_retirement_observer_rejects_lifetime_or_authorization_regression(bad):
    async def verify():
        observations = iter([{"state":"timeout","read":"observed","recovery_enabled":True},bad])
        async def sample():
            return next(observations)
        with pytest.raises(AssertionError):
            await observe_terminal_retirement(sample, "timeout")
    asyncio.run(verify())
