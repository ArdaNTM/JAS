"""Inactive, fixed-origin public release metadata adapter (no registration)."""
from __future__ import annotations

import asyncio
import json
import re
from datetime import datetime
from types import MappingProxyType

import httpx

from aura_core.mcp.dispatch_context import current_dispatch
from aura_core.mcp.mcp_provider import MCPTool

RELEASE_CAPABILITY = "public.release.metadata.read"
RELEASE_TOOL = "read_latest_release_metadata"
_RELEASE_REPOS = MappingProxyType({
    "local-ai": "ollama/ollama",
    "local-voice": "ggml-org/whisper.cpp",
    "local-graphics": "godotengine/godot",
})
_MAX_BYTES = 192 * 1024
_TAG = re.compile(r"[A-Za-z0-9][A-Za-z0-9._+-]{0,79}", re.ASCII)
_UTC = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z", re.ASCII)


class ReleaseMetadataUnavailable(RuntimeError):
    """Fixed-origin release metadata is not available or fails validation."""


def parse_release_metadata(topic: str, payload: bytes) -> dict[str, object]:
    """Keep scalar provenance only; ignore upstream links, notes, and assets."""
    if type(topic) is not str or topic not in _RELEASE_REPOS:
        raise ValueError("Unknown public release topic")
    if type(payload) is not bytes or not 1 <= len(payload) <= _MAX_BYTES:
        raise ReleaseMetadataUnavailable("Release metadata size is out of bounds")
    try:
        row = json.loads(payload)
    except (ValueError, RecursionError):
        raise ReleaseMetadataUnavailable("Invalid release metadata") from None
    if type(row) is not dict or row.get("draft") is not False or row.get("prerelease") is not False:
        raise ReleaseMetadataUnavailable("Expected a published stable release")
    tag, date = row.get("tag_name"), row.get("published_at")
    if (type(tag) is not str or not _TAG.fullmatch(tag) or ".." in tag
            or type(date) is not str or not _UTC.fullmatch(date)):
        raise ReleaseMetadataUnavailable("Invalid public release identity")
    try:
        datetime.fromisoformat(date)
    except ValueError:
        raise ReleaseMetadataUnavailable("Invalid public release date") from None
    repo = _RELEASE_REPOS[topic]
    return {
        "topic": topic, "repository": repo, "tag": tag, "published_at": date,
        "source_url": f"https://github.com/{repo}/releases/tag/{tag}",
        "untrusted": True,
    }


class PublicReleaseMetadataProvider:
    """A future composition must separately opt in and obtain a Gateway grant."""

    def __init__(self, *, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self._transport = transport

    async def list_tools(self) -> tuple[MCPTool, ...]:
        return (MCPTool(RELEASE_TOOL, "Read fixed public release metadata only", {
            "type": "object",
            "properties": {"topic": {"type": "string", "enum": list(_RELEASE_REPOS)}},
            "required": ["topic"],
            "additionalProperties": False,
        }),)

    async def call_tool(self, name: str, arguments: dict[str, object] | None = None) -> dict[str, object]:
        grant = current_dispatch()
        if (grant is None or grant.principal_id != "local_owner" or grant.risk_level != "low"
                or grant.capability_id != RELEASE_CAPABILITY or grant.tool_name != RELEASE_TOOL
                or name != RELEASE_TOOL):
            raise PermissionError("Scoped public release Gateway dispatch required")
        if type(arguments) is not dict or set(arguments) != {"topic"}:
            raise ValueError("Expected one fixed release topic")
        topic = arguments["topic"]
        if type(topic) is not str or topic not in _RELEASE_REPOS:
            raise ValueError("Unknown public release topic")

        url = f"https://api.github.com/repos/{_RELEASE_REPOS[topic]}/releases/latest"
        payload = bytearray()
        try:
            async with asyncio.timeout(12), httpx.AsyncClient(
                transport=self._transport, trust_env=False, follow_redirects=False, timeout=5,
            ) as client:
                async with client.stream("GET", url, headers={
                    "Accept": "application/vnd.github+json",
                    "Accept-Encoding": "identity",
                    "User-Agent": "AURA-Public-Release-Metadata",
                }) as response:
                    if response.status_code != 200:
                        raise ReleaseMetadataUnavailable("Public release metadata unavailable")
                    media = response.headers.get("content-type", "").split(";", 1)[0].strip().lower()
                    encoding = response.headers.get("content-encoding", "identity").lower()
                    if media != "application/json" or encoding != "identity":
                        raise ReleaseMetadataUnavailable("Unexpected release metadata format")
                    async for chunk in response.aiter_raw():
                        if len(payload) + len(chunk) > _MAX_BYTES:
                            raise ReleaseMetadataUnavailable("Release metadata size is out of bounds")
                        payload.extend(chunk)
        except (httpx.HTTPError, TimeoutError):
            raise ReleaseMetadataUnavailable("Public release metadata unavailable") from None
        return parse_release_metadata(topic, bytes(payload))
