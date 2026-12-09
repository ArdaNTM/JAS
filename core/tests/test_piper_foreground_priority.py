"""Foreground TTS must not sit behind optional diagnostics on the real transport."""
import asyncio
from pathlib import Path
from uuid import uuid4

import pytest

from aura_core.tts.piper_continuity import PIPER_CONTINUITY_URI, decode_piper_resource
from test_piper_continuity import AUTH, DIAG, SESSION, URL, local_fixture
from test_piper_recover_warm import cancel, read_trace, stage


async def wait_for_probe(marker: Path, number: int = 1) -> None:
    async with asyncio.timeout(3):
        while not marker.exists() or marker.read_text().splitlines().count("read") < number:
            await asyncio.sleep(.005)


async def speak(http, speech_id=None, text="Birlikte devam edelim.", **session):
    return await http.post(URL + "/speak", headers=AUTH, json={
        **SESSION, **session, "text": text, "speech_request_id": speech_id or str(uuid4()),
    })


def test_gateway_list_cuts_only_the_inflight_idle_probe_before_validating_and_speaking(tmp_path):
    async def verify():
        release, listing = tmp_path / "resume-probe", tmp_path / "listened"
        async with local_fixture(
            tmp_path, with_gateway=True, PIPER_STANDIN_RESOURCE_READ_GATE=str(release),
            PIPER_STANDIN_LIST_MARKER=str(listing),
        ) as (_, http, conn, events, reads, played):
            assert (await http.get(DIAG)).status_code == 401
            assert not reads.exists()
            assert (await http.post(URL, headers=AUTH, json=SESSION)).status_code == 200
            assert not listing.exists()

            # An authorized diagnostics operation is really at the server,
            # and is held independently of any timing of the valid tool.
            observation = asyncio.create_task(conn.read_resource_if_idle(PIPER_CONTINUITY_URI))
            try:
                await wait_for_probe(reads)
                assert await conn.read_resource_if_idle(PIPER_CONTINUITY_URI) is None
                assert not observation.done() and not release.exists()
                speech_id = str(uuid4())
                ack = await asyncio.wait_for(speak(http, speech_id), 2)
                assert ack.status_code == 200 and ack.json()["speech_request_id"] == speech_id
                assert ack.json()["session_id"] == "test"
                assert not release.exists(), "speech must not need the diagnostic's release or timeout"
                assert await asyncio.wait_for(observation, 1) is None
                assert listing.read_text() == "list\n", "real Gateway still discovers the schema"
                assert len(played) == 1 and played[0][0] == speech_id
                assert [item["kind"] for item in read_trace(events)] == ["spawn", "ready", "synthesize"]

                # Resume ordinary opt-in observation and synthesis on the
                # same connection/child. The retired response cannot leak
                # into later replies, reopen the child, or consume a tool id.
                release.touch()
                next_observation = await asyncio.wait_for(conn.read_resource_if_idle(PIPER_CONTINUITY_URI), 1)
                assert decode_piper_resource(next_observation)["state"] == "ready"
                next_id = str(uuid4())
                second = await asyncio.wait_for(speak(http, next_id), 2)
                assert second.json()["speech_request_id"] == next_id
                assert played == [(speech_id, played[0][1]), (next_id, played[0][1])]
                assert listing.read_text() == "list\nlist\n"
            finally:
                release.touch()
                if not observation.done():
                    await cancel(observation)
    asyncio.run(verify())


@pytest.mark.parametrize("reason", ["denied", "wrong session", "schema"])
def test_foreground_priority_cannot_grant_access_or_skip_schema(tmp_path, reason):
    async def verify():
        release, listing = tmp_path / "resume-probe", tmp_path / "listened"
        async with local_fixture(
            tmp_path, with_gateway=True, PIPER_STANDIN_RESOURCE_READ_GATE=str(release),
            PIPER_STANDIN_LIST_MARKER=str(listing),
            **({"PIPER_STANDIN_STRICT_SCHEMA": "1"} if reason == "schema" else {}),
        ) as (app, http, conn, events, reads, played):
            assert (await http.post(URL, headers=AUTH, json=SESSION)).status_code == 200
            observation = asyncio.create_task(conn.read_resource_if_idle(PIPER_CONTINUITY_URI))
            try:
                await wait_for_probe(reads)
                if reason == "denied":
                    app.state.fixture_tts_permissions.revoke_policy("fixture.speech")
                    result = await asyncio.wait_for(speak(http), 2)
                    assert result.status_code == 403
                elif reason == "wrong session":
                    result = await asyncio.wait_for(speak(http, session_id="unconfirmed"), 2)
                    assert result.status_code == 404
                else:
                    # Synthetic provider requests a narrower schema than
                    # the HTTP API. This is passed to the actual Gateway,
                    # and the worker must never receive this input.
                    result = await asyncio.wait_for(speak(http, text="Bu çok uzun."), 2)
                    assert result.status_code == 403
                assert not played and all(event["kind"] != "synthesize" for event in read_trace(events))
                if reason == "schema":
                    assert listing.read_text() == "list\n"
                    assert await asyncio.wait_for(observation, 1) is None
                else:
                    assert not listing.exists() and not observation.done()
                    release.touch()
                    assert decode_piper_resource(await asyncio.wait_for(observation, 1))["state"] == "ready"
            finally:
                release.touch()
                if not observation.done():
                    await cancel(observation)
    asyncio.run(verify())


def test_idle_observation_does_not_delay_ordered_local_transport_close(tmp_path):
    async def verify():
        release, events = tmp_path / "resume-probe", tmp_path / "listened"
        async with local_fixture(
            tmp_path, with_gateway=True, PIPER_STANDIN_RESOURCE_READ_GATE=str(release),
            PIPER_STANDIN_LIST_MARKER=str(events),
        ) as (_, _, conn, _, reads, played):
            pending = asyncio.create_task(conn.read_resource_if_idle(PIPER_CONTINUITY_URI))
            try:
                await wait_for_probe(reads)
                await asyncio.wait_for(conn.close(), 2)
                assert not conn.is_connected and not played and not events.exists()
                assert await asyncio.wait_for(pending, 1) is None
                assert not release.exists()
            finally:
                release.touch()
                if not pending.done():
                    await cancel(pending)
    asyncio.run(verify())


def test_discovery_does_not_preempt_active_synthesis(tmp_path):
    async def verify():
        listing = tmp_path / "listened"
        async with local_fixture(
            tmp_path, with_gateway=True, PIPER_STANDIN_LIST_MARKER=str(listing),
        ) as (_, http, conn, events, reads, played):
            assert (await http.post(URL, headers=AUTH, json=SESSION)).status_code == 200
            first = asyncio.create_task(speak(http, text="Bekle"))
            next_discovery = None
            try:
                await stage(events, "synthesize", 1)
                assert listing.read_text() == "list\n"
                next_discovery = asyncio.create_task(conn.list_tools())
                await asyncio.sleep(0)
                assert not next_discovery.done()
                assert await conn.read_resource_if_idle(PIPER_CONTINUITY_URI) is None
                assert not reads.exists() and not played and not first.done()
                assert (await http.post(URL + "/interrupt", headers=AUTH, json=SESSION)).status_code == 200
                assert (await asyncio.wait_for(first, 2)).status_code == 409
                assert [row.name for row in (await asyncio.wait_for(next_discovery, 2)).tools] == ["synthesize"]
                assert listing.read_text() == "list\nlist\n" and not played
            finally:
                for task in (first, next_discovery):
                    if task is not None and not task.done():
                        await cancel(task)
    asyncio.run(verify())
