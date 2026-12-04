"""Opt-in hook for trusted local bootstrap; not called by standard AURA startup.

An independent Owner-reviewed provisioner must install and supply the exact
legacy policy. An explicitly configured enterprise bundle must also allow the
route. This hook cannot write policies, launch a worker, or dispatch a request.
It is intentionally not an environment switch; standard startup has no loader
for an independently approved legacy READ rule for this capability.
"""
from pathlib import Path

import httpx

from aura_core.config.storage import StorageMode
from aura_core.enterprise.policy_bundle import PolicyEffect, PolicyRequest
from aura_core.evolution.public_release_metadata import (
    PublicReleaseMetadataProvider, RELEASE_CAPABILITY, RELEASE_TOOL,
)
from aura_core.evolution.public_research_queue import PublicResearchQueue
from aura_core.evolution.public_research_service import (
    PublicResearchService, RESEARCH_PROVIDER, RESEARCH_SCOPE,
)
from aura_core.kernel.capabilities import CapabilityCategory, CapabilityDefinition, ProviderType
from aura_core.kernel.permissions import (
    AuthorizationDecision, AuthorizationLevel, AuthorizationRequest, PermissionPolicy, RiskLevel,
)
from aura_core.kernel.services import ServiceCategory, ServiceDefinition
from aura_core.mcp.gateway import MCPGateway
from aura_core.mcp.provider import ProviderDefinition


def compose_reviewed_public_research(
    *, kernel, gateway: MCPGateway, storage_mode: StorageMode, principal_id: str,
    database_path: Path, reviewed_grant: PermissionPolicy | None = None, enabled: bool = False,
    transport: httpx.AsyncBaseTransport | None = None,
) -> PublicResearchService | None:
    """Register one reviewed provider, only at explicit local bootstrap."""
    if type(enabled) is not bool:
        raise ValueError("An explicit Boolean startup opt-in is required")
    if not enabled or storage_mode is not StorageMode.LOCAL or principal_id != "local_owner":
        return None

    # The Gateway has no public registry identity APIs. Fail closed if its
    # actual in-process authorities are not the ones this hook will configure.
    capabilities = kernel.capability_registry
    providers = kernel.provider_registry
    permissions = kernel.permission_engine
    if (getattr(gateway, "_capability_registry", None) is not capabilities
            or getattr(gateway, "_provider_registry", None) is not providers
            or getattr(gateway, "_permission_engine", None) is not permissions):
        return None
    if (type(reviewed_grant) is not PermissionPolicy
            or reviewed_grant.principal_id != principal_id
            or reviewed_grant.capability_id != RELEASE_CAPABILITY
            or reviewed_grant.operation_id != RELEASE_CAPABILITY
            or reviewed_grant.resource_scope != RESEARCH_SCOPE
            or reviewed_grant.authorization_level is not AuthorizationLevel.READ
            or reviewed_grant.decision is not AuthorizationDecision.ALLOW
            or reviewed_grant.revoked or reviewed_grant.conditions):
        return None

    request = AuthorizationRequest(
        request_id="public-release-bootstrap", principal_id=principal_id,
        capability_id=RELEASE_CAPABILITY, operation_id=RELEASE_CAPABILITY,
        resource_scope=RESEARCH_SCOPE, risk_level=RiskLevel.LOW, tool_name=RELEASE_TOOL,
    )
    # authorize() first requires registration; use its actual installed
    # policy matcher to verify the precise legacy grant before registering.
    if permissions._matching_policies(request) != (reviewed_grant,):
        return None
    bundle = permissions._policy_bundle
    if (bundle is None or bundle.evaluate(PolicyRequest(
        principal_id=principal_id, capability_id=RELEASE_CAPABILITY,
        operation_id=RELEASE_CAPABILITY, resource_scope=RESEARCH_SCOPE,
    )).effect is not PolicyEffect.ALLOW):
        return None
    if capabilities.providers(RELEASE_CAPABILITY):
        return None

    provider = PublicReleaseMetadataProvider(transport=transport)
    queue = PublicResearchQueue(database_path)
    service = kernel.service_registry.register(ServiceDefinition(
        name="public_release_metadata", version="1.0.0", provider="aura",
        category=ServiceCategory.MCP, capabilities=frozenset({RELEASE_CAPABILITY}),
        tags={"public", "read-only", "fixed-origin"},
    ), provider)
    providers.register(ProviderDefinition(
        provider_id=RESEARCH_PROVIDER, name="Public Release Metadata",
        version="1.0.0", service_id=service.service_id,
    ), provider)
    capabilities.register(CapabilityDefinition(
        capability_id=RELEASE_CAPABILITY, name="Public Release Metadata", version="1.0.0",
        description="Read official release metadata for a fixed public topic",
        provider_id=RESEARCH_PROVIDER, provider_type=ProviderType.MCP,
        category=CapabilityCategory.RESEARCH, tool_name=RELEASE_TOOL, risk_level="low",
        required_permissions=frozenset({RELEASE_CAPABILITY}),
    ))
    if permissions.authorize(request).decision is not AuthorizationDecision.ALLOW:
        return None
    return PublicResearchService(
        queue=queue, gateway=gateway, capabilities=capabilities, permissions=permissions, enabled=True,
    )
