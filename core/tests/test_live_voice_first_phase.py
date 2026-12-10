"""Exact visible Core response phase, not hosted inference or speaker timings."""
from __future__ import annotations

import asyncio
from contextlib import AsyncExitStack
import json

import pytest

from aura_core.application.live_voice_first_phase import first_voice_core_phase
from test_installed_voice_model import LocalStockProtocol, core_client, env_profile, model_row

_STREAM = "/api/assistant/respond/stream"
_MESSAGE = {"message": "Yerel süre denemesi.", "conversation_only": True, "live_voice": True}
_OBS_HDR = "X-AURA-Voice-Observation"
_TERMINAL_HDR = "X-AURA-Voice-Terminal"
_WRITE_HDR = "X-AURA-Voice-Terminal-Write"
_NEGOTIATED = {_OBS_HDR: "1", _TERMINAL_HDR: "1", _WRITE_HDR: "1"}


def test_only_ordered_bounded_monotonic_durations_are_exportable():
    assert first_voice_core_phase(5, 5.2, 5.6, 12.4) == {
        "v": 1, "admission_ms": 200, "model_check_ms": 12, "provider_to_first_text_ms": 400,
    }
    assert first_voice_core_phase(1, 1, 1, 0) == {
        "v": 1, "admission_ms": 0, "model_check_ms": 0, "provider_to_first_text_ms": 0,
    }


@pytest.mark.parametrize("offer,start,text", [
    (5, None, 6), (5, 5.1, None), (6, 5.1, 6.1), (5, 5.3, 5.2),
    (-1, 0, 0), (float("nan"), 1, 2), (1, float("inf"), 2), (1, 2, float("inf")),
    (1, 61.001, 62), (1, 2, 62.001),
])
def test_unqualified_evidence_is_missing_not_zero(offer, start, text):
    assert first_voice_core_phase(offer, start, text, 2) is None


@pytest.mark.parametrize("catalog", [None, -1, 125, float("nan"), float("inf"), 60001])
def test_invalid_or_outside_admission_catalog_measurement_does_not_inflate_core_phase(catalog):
    assert first_voice_core_phase(1, 1.1, 1.3, catalog) == {
        "v": 1, "admission_ms": 100, "provider_to_first_text_ms": 200,
    }


def test_real_reviewed_core_attaches_observation_in_first_write_before_model_terminates(monkeypatch):
    env_profile(monkeypatch)

    async def scenario():
        service = LocalStockProtocol()
        release = service.finish_reply = asyncio.Event()
        async with AsyncExitStack() as stack:
            client = await core_client(stack, service)
            async with client.stream("POST", _STREAM, headers=_NEGOTIATED, json=_MESSAGE) as response:
                assert response.status_code == 200
                lines = response.aiter_lines()
                first = json.loads(await asyncio.wait_for(anext(lines), 2))
                assert not release.is_set(), "do not wait on provider EOF for phase observation"
                assert set(first) == {"delta", "voice_phase"}
                assert first["delta"] == "Hazirim."
                phase = first["voice_phase"]
                assert set(phase) == {"v", "admission_ms", "model_check_ms", "provider_to_first_text_ms"}
                assert phase["v"] == 1
                assert all(type(item) is int and 0 <= item <= 60_000 for item in phase.values())
                assert phase["model_check_ms"] <= phase["admission_ms"]
                assert all(marker not in json.dumps(phase) for marker in ["Hazirim", "localhost", "Bearer", "Gizli"])
                release.set()
                remaining = [json.loads(row) async for row in lines]
            assert len(remaining) == 1
            assert remaining[0]["done"] is True
            assert remaining[0]["voice_terminal"] == 1
            assert "voice_phase" not in remaining[0]
            assert [entry[0] for entry in service.hit] == ["catalog", "chat"], "no extra model query for diagnostics"

    asyncio.run(scenario())


@pytest.mark.parametrize("headers,live", [
    ({}, True),
    ({_OBS_HDR: "1"}, True),
    ({_OBS_HDR: "1", _TERMINAL_HDR: "1"}, True),
    ({_OBS_HDR: "2", _TERMINAL_HDR: "1", _WRITE_HDR: "1"}, True),
    ({_TERMINAL_HDR: "1", _WRITE_HDR: "1"}, True),
    (_NEGOTIATED, False),
])
def test_old_and_non_acoustic_streams_do_not_change_shape(monkeypatch, headers, live):
    env_profile(monkeypatch)

    async def scenario():
        service = LocalStockProtocol()
        async with AsyncExitStack() as stack:
            client = await core_client(stack, service)
            reply = await client.post(_STREAM, headers=headers, json={**_MESSAGE, "live_voice": live})
            assert reply.status_code == 200
            rows = [json.loads(line) for line in reply.text.splitlines()]
            assert rows[0] == {"delta": "Hazirim."}
            assert all("voice_phase" not in row for row in rows)
            assert rows[-1]["done"] is True

    asyncio.run(scenario())


def test_changed_model_catalog_is_still_refused_without_fabricating_first_text(monkeypatch):
    env_profile(monkeypatch)

    async def scenario():
        service = LocalStockProtocol()
        service.rows = [model_row(digest="aa" * 32)]
        async with AsyncExitStack() as stack:
            client = await core_client(stack, service)
            reply = await client.post(_STREAM, headers=_NEGOTIATED, json=_MESSAGE)
            assert reply.status_code == 200
            assert [json.loads(line) for line in reply.text.splitlines()] == [{"error": "live_voice_model_unverified"}]
            assert [entry[0] for entry in service.hit] == ["catalog"]

    asyncio.run(scenario())
