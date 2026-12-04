import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

import httpx

from aura_core.config.storage import StorageMode
from aura_core.enterprise.policy_bundle import PolicyBundle, PolicyEffect, PolicyRule
from aura_core.evolution.public_release_metadata import RELEASE_CAPABILITY
from aura_core.evolution.public_research_composition import compose_reviewed_public_research
from aura_core.evolution.public_research_queue import PublicResearchQueue
from aura_core.evolution.public_research_service import RESEARCH_SCOPE
from aura_core.kernel.capabilities import CapabilityRegistry
from aura_core.kernel.permissions import AuthorizationDecision, AuthorizationLevel, PermissionEngine, PermissionPolicy
from aura_core.kernel.services import ServiceRegistry
from aura_core.mcp.gateway import MCPGateway
from aura_core.mcp.provider import ProviderRegistry

OWNER = "local_owner"


class Stream(httpx.AsyncByteStream):
    async def __aiter__(self):
        yield json.dumps({"draft": False, "prerelease": False, "tag_name": "v1.0",
                          "published_at": "2026-12-03T10:00:00Z"}).encode("utf-8")


class PublicResearchCompositionTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        temp = self.enterContext(tempfile.TemporaryDirectory())
        self.db = Path(temp) / "research.sqlite"
        self.calls = []
        self.grant = PermissionPolicy(
            policy_id="reviewed-local-release", policy_version="1.0.0",
            principal_id=OWNER, capability_id=RELEASE_CAPABILITY, operation_id=RELEASE_CAPABILITY,
            resource_scope=RESEARCH_SCOPE, authorization_level=AuthorizationLevel.READ,
            decision=AuthorizationDecision.ALLOW,
        )

    def scope(self, *, effect=PolicyEffect.ALLOW, installed=True):
        bundle = None if effect is None else PolicyBundle("1.0.0", (PolicyRule(
            rule_id="release", principal_id=OWNER, capability_id=RELEASE_CAPABILITY,
            operation_id=RELEASE_CAPABILITY, resource_scope=RESEARCH_SCOPE, effect=effect,
        ),))
        services = ServiceRegistry()
        caps, providers = CapabilityRegistry(services), ProviderRegistry(services)
        permissions = PermissionEngine(caps, policy_bundle=bundle)
        if installed:
            permissions.add_policy(self.grant)
        kernel = SimpleNamespace(service_registry=services, capability_registry=caps,
                                 provider_registry=providers, permission_engine=permissions)
        return kernel, MCPGateway(caps, providers, permissions)

    def compose(self, kernel, gateway, **overrides):
        def handle(request):
            self.calls.append(str(request.url))
            return httpx.Response(200, headers={"content-type": "application/json"}, stream=Stream())

        kwargs = dict(kernel=kernel, gateway=gateway, storage_mode=StorageMode.LOCAL,
                      principal_id=OWNER, database_path=self.db, reviewed_grant=self.grant,
                      transport=httpx.MockTransport(handle))
        return compose_reviewed_public_research(**(kwargs | overrides))

    def test_default_remote_non_owner_and_missing_grant_never_register(self):
        for options in ({}, {"enabled": True, "storage_mode": StorageMode.REMOTE},
                        {"enabled": True, "principal_id": "other"},
                        {"enabled": True, "reviewed_grant": None}):
            with self.subTest(options=options):
                kernel, gateway = self.scope()
                before = kernel.permission_engine.integrity_digest()
                self.assertIsNone(self.compose(kernel, gateway, **options))
                self.assertFalse(kernel.capability_registry.providers(RELEASE_CAPABILITY))
                self.assertEqual(before, kernel.permission_engine.integrity_digest())
        self.assertFalse(self.db.exists())
        self.assertEqual(self.calls, [])

    def test_legacy_and_enterprise_layers_independently_block_registration(self):
        for effect, installed in ((PolicyEffect.ALLOW, False), (None, True),
                                  (PolicyEffect.DENY, True), (PolicyEffect.REQUIRE_APPROVAL, True)):
            with self.subTest(effect=effect, installed=installed):
                kernel, gateway = self.scope(effect=effect, installed=installed)
                self.assertIsNone(self.compose(kernel, gateway, enabled=True))
                self.assertFalse(kernel.capability_registry.providers(RELEASE_CAPABILITY))
        self.assertFalse(self.db.exists())
        self.assertEqual(self.calls, [])

    async def test_reviewed_registration_is_inert_and_uses_existing_gateway_on_explicit_run(self):
        kernel, gateway = self.scope()
        before = kernel.permission_engine.integrity_digest()
        runtime = self.compose(kernel, gateway, enabled=True)
        self.assertIsNotNone(runtime)
        self.assertEqual(self.calls, [])
        self.assertEqual(before, kernel.permission_engine.integrity_digest())
        self.assertIsNone(self.compose(kernel, gateway, enabled=True))

        queue = PublicResearchQueue(self.db)
        job = queue.enqueue(OWNER, "local-ai")
        result = await runtime.run_once(OWNER)
        self.assertEqual((result.status, result.job_id), ("new", job.job_id))
        self.assertEqual(self.calls, ["https://api.github.com/repos/ollama/ollama/releases/latest"])

        kernel.permission_engine.revoke_policy(self.grant.policy_id)
        queue.enqueue(OWNER, "local-ai")
        self.assertEqual((await runtime.run_once(OWNER)).status, "blocked")
        self.assertEqual(len(self.calls), 1)
