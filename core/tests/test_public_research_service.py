import asyncio
import json

import httpx
import pytest

from aura_core.evolution.public_release_metadata import (
    PublicReleaseMetadataProvider, RELEASE_CAPABILITY, RELEASE_TOOL,
)
from aura_core.evolution.public_research_queue import PublicResearchQueue
from aura_core.evolution.public_research_service import (
    PublicResearchService, RESEARCH_PROVIDER, RESEARCH_SCOPE,
)
from aura_core.kernel.capabilities import (
    CapabilityCategory, CapabilityDefinition, CapabilityRegistry, ProviderType,
)
from aura_core.kernel.permissions import (
    AuthorizationDecision, AuthorizationLevel, PermissionEngine, PermissionPolicy,
)
from aura_core.kernel.services import ServiceCategory, ServiceDefinition, ServiceRegistry
from aura_core.mcp.gateway import MCPGateway
from aura_core.mcp.provider import ProviderDefinition, ProviderRegistry

OWNER = "local_owner"


class Stream(httpx.AsyncByteStream):
    def __init__(self, value):
        self.body = json.dumps(value).encode("utf-8")

    async def __aiter__(self):
        yield self.body


def provision(tmp_path, *, enabled=True, registered=True, risk="low", decision=None, handler=None):
    services = ServiceRegistry()
    capabilities = CapabilityRegistry(services)
    providers = ProviderRegistry(services)
    permissions = PermissionEngine(capabilities)
    queue = PublicResearchQueue(tmp_path / "jobs.sqlite3")

    if registered:
        record = services.register(ServiceDefinition(
            name="test-release", version="1", provider="aura", category=ServiceCategory.MCP,
        ), object())
        providers.register(ProviderDefinition(
            provider_id=RESEARCH_PROVIDER, name="test release", version="1",
            service_id=record.service_id,
        ), PublicReleaseMetadataProvider(transport=httpx.MockTransport(handler or (
            lambda _: pytest.fail("No network dispatch expected")
        ))))
        capabilities.register(CapabilityDefinition(
            capability_id=RELEASE_CAPABILITY, name="test release", version="1", description="test release",
            provider_id=RESEARCH_PROVIDER, provider_type=ProviderType.MCP,
            category=CapabilityCategory.RESEARCH, tool_name=RELEASE_TOOL, risk_level=risk,
        ))
    if decision is not None:
        permissions.add_policy(PermissionPolicy(
            policy_id="test-only", policy_version="1",
            principal_id=OWNER, capability_id=RELEASE_CAPABILITY, operation_id=RELEASE_CAPABILITY,
            resource_scope=RESEARCH_SCOPE, authorization_level=AuthorizationLevel.READ, decision=decision,
        ))
    gateway = MCPGateway(capabilities, providers, permissions)
    kwargs = {"enabled": enabled} if enabled is not None else {}
    return queue, PublicResearchService(
        queue=queue, gateway=gateway, capabilities=capabilities, permissions=permissions, **kwargs,
    )


@pytest.mark.parametrize("settings,expected", [
    ({"enabled": None}, "disabled"),
    ({"registered": False}, "unprovisioned"),
    ({"risk": "medium"}, "unprovisioned"),
    ({}, "blocked"),
    ({"decision": AuthorizationDecision.REQUIRE_APPROVAL}, "blocked"),
])
def test_unprovisioned_or_blocked_does_not_claim_or_dispatch(tmp_path, settings, expected):
    queue, service = provision(tmp_path, **settings)
    job = queue.enqueue(OWNER, "local-ai")
    assert asyncio.run(service.run_once(OWNER)).status == expected
    assert queue.get(OWNER, job.job_id).state == "queued"
    assert queue.latest_release(OWNER, "local-ai") is None
    with pytest.raises(PermissionError):
        asyncio.run(service.run_once("other"))


def test_real_gateway_mock_transport_records_duplicate_new_and_stale_feed(tmp_path):
    releases = iter([
        ("v1.0", "2026-12-01T10:00:00Z"),
        ("v1.0", "2026-12-01T10:00:00Z"),
        ("v2.0", "2026-12-03T10:00:00Z"),
        ("v1.0", "2026-12-01T10:00:00Z"),
        ("v3.0", "2026-12-03T10:00:00Z"),
    ])
    calls = []

    def handler(request):
        calls.append(str(request.url))
        tag, date = next(releases)
        return httpx.Response(200, headers={"content-type": "application/json"}, stream=Stream({
            "draft": False, "prerelease": False, "tag_name": tag, "published_at": date,
            "body": "Untrusted text stays out of the feed",
        }))

    queue, service = provision(tmp_path, decision=AuthorizationDecision.ALLOW, handler=handler)
    assert asyncio.run(service.run_once(OWNER)).status == "idle"
    for status in ("new", "unchanged", "new", "stale", "stale"):
        job = queue.enqueue(OWNER, "local-ai")
        result = asyncio.run(service.run_once(OWNER))
        assert (result.status, result.job_id) == (status, job.job_id)
        assert queue.get(OWNER, job.job_id).state == "succeeded"
    assert calls == ["https://api.github.com/repos/ollama/ollama/releases/latest"] * 5
    reopened = PublicResearchQueue(tmp_path / "jobs.sqlite3")
    record = reopened.latest_release(OWNER, "local-ai")
    assert (record.tag, record.untrusted) == ("v2.0", True)
    assert record.source_url == "https://github.com/ollama/ollama/releases/tag/v2.0"
    assert reopened.latest_release(OWNER, "local-voice") is None
    with pytest.raises(PermissionError):
        reopened.latest_release("other", "local-ai")


def test_failed_fetch_does_not_advance_source_feed(tmp_path):
    queue, service = provision(
        tmp_path, decision=AuthorizationDecision.ALLOW,
        handler=lambda _: httpx.Response(429),
    )
    job = queue.enqueue(OWNER, "local-ai")
    assert asyncio.run(service.run_once(OWNER)).status == "unavailable"
    assert queue.get(OWNER, job.job_id).state == "failed"
    assert queue.latest_release(OWNER, "local-ai") is None
