"""Inactive, manually driven orchestration for a fixed read-only release feed.

Future trusted composition must inject the same registries/policy authority
as the Gateway, register exactly the reviewed provider, and install a
separate principal/capability/scope-specific READ grant. No wiring here.
"""
from __future__ import annotations

import asyncio
from dataclasses import dataclass

from aura_core.evolution.public_release_metadata import RELEASE_CAPABILITY, RELEASE_TOOL
from aura_core.evolution.public_research_queue import PublicResearchQueue, ReleaseFeedEntry
from aura_core.kernel.capabilities import CapabilityRegistry, ProviderType
from aura_core.kernel.permissions import (
    AuthorizationDecision, AuthorizationRequest, PermissionEngine, RiskLevel,
)
from aura_core.mcp.gateway import MCPGateway, MCPGatewayRequest

RESEARCH_SCOPE = "public-release-metadata"
RESEARCH_PROVIDER = "aura.public-release-metadata"


@dataclass(frozen=True, slots=True)
class ResearchRun:
    status: str
    job_id: str | None = None


class PublicResearchService:
    def __init__(
        self, *, queue: PublicResearchQueue, gateway: MCPGateway,
        capabilities: CapabilityRegistry, permissions: PermissionEngine, enabled: bool = False,
    ) -> None:
        if type(enabled) is not bool:
            raise ValueError("Research service requires an explicit Boolean opt-in")
        self._queue = queue
        self._gateway = gateway
        self._capabilities = capabilities
        self._permissions = permissions
        self._enabled = enabled

    async def run_once(self, principal_id: str) -> ResearchRun:
        """Attempt one already-queued job; do not generate jobs or start a loop."""
        if type(principal_id) is not str or principal_id != "local_owner":
            raise PermissionError("Public release research requires the authenticated Local Owner")
        if not self._enabled:
            return ResearchRun("disabled")

        try:
            definition = self._capabilities.resolve(RELEASE_CAPABILITY).definition
        except LookupError:
            return ResearchRun("unprovisioned")
        if (definition.provider_id != RESEARCH_PROVIDER or definition.provider_type is not ProviderType.MCP
                or definition.tool_name != RELEASE_TOOL or definition.risk_level != "low"):
            return ResearchRun("unprovisioned")

        # Fail closed without soliciting a pending approval from a passive job.
        # The real Gateway still authorizes each dispatch with the same scope.
        request = AuthorizationRequest(
            request_id="public-release-preflight", principal_id=principal_id,
            capability_id=RELEASE_CAPABILITY, operation_id=RELEASE_CAPABILITY,
            resource_scope=RESEARCH_SCOPE, risk_level=RiskLevel.LOW, tool_name=RELEASE_TOOL,
        )
        if self._permissions.authorize(request).decision is not AuthorizationDecision.ALLOW:
            return ResearchRun("blocked")

        claim = await asyncio.to_thread(self._queue.claim, principal_id)
        if claim is None:
            return ResearchRun("idle")
        job = claim.job
        fallback = "unavailable"
        try:
            response = await self._gateway.invoke(MCPGatewayRequest(
                request_id=f"public-release:{job.job_id}", task_id=job.job_id,
                principal_id=principal_id, capability_id=RELEASE_CAPABILITY,
                operation_id=RELEASE_CAPABILITY, resource_scope=RESEARCH_SCOPE,
                risk_level=RiskLevel.LOW, tool_name=RELEASE_TOOL, arguments={"topic": job.topic},
            ))
            if response.decision is not AuthorizationDecision.ALLOW:
                fallback = "blocked"
            elif response.provider_id == RESEARCH_PROVIDER and response.tool_name == RELEASE_TOOL:
                row = response.result
                fields = {"topic", "repository", "tag", "published_at", "source_url"}
                if (type(row) is dict and set(row) == fields | {"untrusted"}
                        and all(type(row.get(field)) is str for field in fields)
                        and row["untrusted"] is True):
                    entry = ReleaseFeedEntry(**row)
                    observation = await asyncio.to_thread(
                        self._queue.finish_with_release, principal_id, claim, entry,
                    )
                    return ResearchRun(observation or "no_longer_claimed", job.job_id)
        except Exception:
            # Never include transport errors or upstream content in public status.
            pass
        finished = await asyncio.to_thread(self._queue.finish, principal_id, claim, succeeded=False)
        return ResearchRun(fallback if finished else "no_longer_claimed", job.job_id)
