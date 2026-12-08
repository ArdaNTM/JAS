"""Owner-selected voice model already installed in the stock local Ollama.

A local catalog check is not independent proof of daemon behavior. The owner
must run and trust a local, cloud-disabled Ollama and independently approve its
model manifest. This code never pulls models, follows redirects, adds model
credentials, or chooses a substitute when the configured artifact is gone.
"""
from __future__ import annotations

import asyncio
from collections.abc import Mapping
from dataclasses import dataclass
import json
import re

import httpx
from anyio import move_on_after

from aura_core.application.semantic_intent_review import numeric_loopback_base

_MODEL = re.compile(r"[a-z0-9][a-z0-9._-]{0,62}:[a-z0-9][a-z0-9._-]{0,62}")
_DIGEST = re.compile(r"(?:sha256:)?([a-f0-9]{64})")
_CATALOG_LIMIT = 256 * 1024
_MAX_INSTALLED = 256
_CHECK_SECONDS = .55


def _unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate model catalog field")
        result[key] = value
    return result


@dataclass(frozen=True, slots=True)
class InstalledVoiceModel:
    """Invalid explicit configuration remains explicit; no fallback is allowed."""

    base: str | None
    model: str | None = None
    digest: str | None = None

    @classmethod
    def from_environment(cls, env: Mapping[str, str], base: str | None) -> InstalledVoiceModel | None:
        name = env.get("AURA_LIVE_VOICE_LOCAL_MODEL")
        raw_digest = env.get("AURA_LIVE_VOICE_LOCAL_MODEL_SHA256")
        if name is None and raw_digest is None:
            return None
        trusted_base = numeric_loopback_base(base) if base is not None else None
        matched_digest = _DIGEST.fullmatch(raw_digest or "")
        if (trusted_base is None or name is None or not _MODEL.fullmatch(name)
                or "cloud" in re.split(r"[:._-]", name) or not matched_digest):
            return cls(base=None)
        return cls(base=trusted_base, model=name, digest=matched_digest[1])

    @property
    def configured(self) -> bool:
        return self.base is not None and self.model is not None and self.digest is not None

    def _matches(self, catalog: object) -> bool:
        if not isinstance(catalog, dict) or not isinstance(rows := catalog.get("models"), list):
            return False
        if not 0 < len(rows) <= _MAX_INSTALLED or not all(isinstance(row, dict) for row in rows):
            return False
        # Reject ambiguity, including entries whose two name fields disagree.
        known = [row for row in rows if self.model in (row.get("name"), row.get("model"))]
        if len(known) != 1:
            return False
        row = known[0]
        if row.get("name") != self.model or ("model" in row and row["model"] != self.model):
            return False
        if any(field in row and row[field] != "" for field in ("remote_model", "remote_host")):
            return False
        digest = _DIGEST.fullmatch(row["digest"]) if isinstance(row.get("digest"), str) else None
        details = row.get("details")
        return (digest is not None and digest[1] == self.digest
                and type(row.get("size")) is int and row["size"] > 0
                and isinstance(details, dict) and details.get("format") == "gguf")

    async def verify_installed(self, *, client: httpx.AsyncClient | None = None) -> bool:
        if not self.configured:
            return False
        if client is None:
            async with reviewed_voice_http_client() as owned:
                return await self.verify_installed(client=owned)
        try:
            async with asyncio.timeout(_CHECK_SECONDS):
                request = httpx.Request("GET", f"{self.base}/api/tags",
                                        headers={"Accept-Encoding": "identity"},
                                        extensions={"timeout": httpx.Timeout(_CHECK_SECONDS).as_dict()})
                response = await client.send(request, stream=True, follow_redirects=False)
                try:
                    response.raise_for_status()
                    if response.headers.get("content-encoding", "identity").lower() != "identity":
                        return False
                    collected = bytearray()
                    async for chunk in response.aiter_raw():
                        if len(collected) + len(chunk) > _CATALOG_LIMIT:
                            return False
                        collected.extend(chunk)
                    catalog = json.loads(collected.decode("utf-8"), object_pairs_hook=_unique_object)
                    return self._matches(catalog)
                finally:
                    with move_on_after(.1, shield=True):
                        await response.aclose()
        except (httpx.HTTPError, TimeoutError, ValueError, RecursionError):
            return False


def reviewed_voice_http_client() -> httpx.AsyncClient:
    """One local operation: catalog read then chat, not a proof cache.

    Use explicit requests (no cross-stage cookies), no proxy/redirects and no
    retries. HTTP keep-alive may reuse a connection if the trusted daemon
    supports it. A later turn gets its own client and verifies from scratch.
    """
    return httpx.AsyncClient(
        timeout=_CHECK_SECONDS, trust_env=False, follow_redirects=False,
        limits=httpx.Limits(max_connections=1, max_keepalive_connections=1, keepalive_expiry=2),
    )
