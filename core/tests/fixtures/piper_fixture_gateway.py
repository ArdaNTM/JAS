"""Exact authorized Gateway setup for the project-owned local speech substitute."""
from aura_core.application.full_duplex_session import GatewaySpeechSynthesizer
from aura_core.kernel.capabilities import CapabilityCategory, CapabilityDefinition, CapabilityRegistry, ProviderType
from aura_core.kernel.permissions import AuthorizationDecision, AuthorizationLevel, PermissionEngine, PermissionPolicy
from aura_core.kernel.services import ServiceCategory, ServiceDefinition, ServiceRegistry
from aura_core.mcp.gateway import MCPGateway
from aura_core.mcp.provider import ProviderDefinition, ProviderRegistry
from aura_core.tts.provider_bootstrap import BundledAntaliaProvider


def fixture_gateway(connection):
    services = ServiceRegistry()
    registry = ProviderRegistry(services)
    service = services.register(ServiceDefinition(name="fixture-antalia", version="1", provider="mcp",
                                                 category=ServiceCategory.MCP), object())
    registry.register(ProviderDefinition(provider_id="tts.piper", name="fixture-antalia", version="1",
                                         service_id=service.service_id), BundledAntaliaProvider(connection))
    capabilities = CapabilityRegistry(services)
    capabilities.register(CapabilityDefinition(
        capability_id="speech.synthesize", name="Local test speech", version="1.0.0",
        description="Project-owned fixture speech", category=CapabilityCategory.VOICE,
        provider_id="tts.piper", provider_type=ProviderType.MCP, tool_name="synthesize",
    ))
    permissions = PermissionEngine(capabilities)
    permissions.add_policy(PermissionPolicy(
        policy_id="fixture.speech", policy_version="1.0.0", principal_id="local_owner",
        capability_id="speech.synthesize", operation_id="speech.synthesize",
        resource_scope="local_default", authorization_level=AuthorizationLevel.EXECUTE,
        decision=AuthorizationDecision.ALLOW,
    ))
    gateway = MCPGateway(capability_registry=capabilities, provider_registry=registry,
                         permission_engine=permissions)
    return registry, permissions, GatewaySpeechSynthesizer(gateway=gateway, principal_id="local_owner")
