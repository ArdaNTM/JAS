"""Authenticated local diagnostics use one fixed, read-only MCP resource."""
from __future__ import annotations

import asyncio
import json
from enum import StrEnum

from mcp import types
from mcp.shared.exceptions import MCPError

PIPER_CONTINUITY_URI = "aura://local-piper/continuity-v1"
CONTRACT = "aura-piper-continuity-v1"
_IDLE_READ_TIMEOUT_SECONDS = .45


class PiperContinuityState(StrEnum):
    COLD = "cold"
    READY = "ready"
    RESTARTING = "restarting"
    TIMEOUT = "timeout"
    UNCONFIRMED = "unconfirmed"


def serve_piper_resource(uri: str, *, state: PiperContinuityState, recovery_enabled: bool):
    if uri != PIPER_CONTINUITY_URI:
        raise MCPError(-32602, "Unknown resource")
    return types.ReadResourceResult(contents=[types.TextResourceContents(
        uri=PIPER_CONTINUITY_URI, mime_type="application/json",
        text=json.dumps({"contract": CONTRACT, "state": state.value, "recovery_enabled": recovery_enabled}),
    )])


def decode_piper_resource(result: object) -> dict[str, object]:
    if not isinstance(result, types.ReadResourceResult) or len(result.contents) != 1:
        raise ValueError("Invalid local Piper status shape")
    (part,) = result.contents
    if (not isinstance(part, types.TextResourceContents)
            or part.uri != PIPER_CONTINUITY_URI or part.mime_type != "application/json" or len(part.text) > 160):
        raise ValueError("Invalid local Piper status resource")
    body = json.loads(part.text)
    if (not isinstance(body, dict) or set(body) != {"contract", "state", "recovery_enabled"}
            or body["contract"] != CONTRACT or type(body["state"]) is not str
            or type(body["recovery_enabled"]) is not bool):
        raise ValueError("Invalid local Piper status contract")
    return {"state": PiperContinuityState(body["state"]).value, "recovery_enabled": body["recovery_enabled"],
            "read": "observed"}


class PiperContinuityReader:
    def __init__(self, connection) -> None:
        self._connection = connection

    async def read(self) -> dict[str, object]:
        reason = "verification_failed"
        if self._connection.is_connected:
            try:
                async with asyncio.timeout(_IDLE_READ_TIMEOUT_SECONDS):
                    result = await self._connection.read_resource_if_idle(PIPER_CONTINUITY_URI)
                if result is not None:
                    return decode_piper_resource(result)
                reason = "provider_busy"
            except TimeoutError:
                reason = "read_timeout"
            except Exception:
                # Never relay exceptions, provider metadata, paths or text.
                pass
        return {"state": "unconfirmed", "recovery_enabled": None, "read": reason}
