"""Immutable local portrait source identity seals the actual authored geometry helpers."""
import hashlib
import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

from aura_core.enterprise.approval_store import ApprovalStatus,SQLiteApprovalStore
from aura_core.kernel.capabilities import CapabilityRegistry
from aura_core.kernel.permissions import AuthorizationDecision,AuthorizationLevel,PermissionEngine,PermissionPolicy
from aura_core.kernel.services import ServiceRegistry
from aura_core.mcp.gateway import MCPGateway
from aura_core.mcp.provider import ProviderRegistry
from aura_core.providers import portrait_production_mcp as production
from aura_core.providers.portrait_recipe_source import portrait_recipe_source_identity

from generate_final_lock import REQUIRED_LOCAL_STORY_SOURCES,required_entry_points

CORE=Path(__file__).resolve().parents[1]
MODULES=("character_smile_attachment.py","story_smile_attachment.py","character_gaze_craft.py",
         "character_lid_attachment.py","character_lid_canthus.py",
         "character_pupil_craft.py","story_pupil_craft.py")
GAZE="character_gaze_craft.py"
LID="character_lid_attachment.py"
CANTHUS="character_lid_canthus.py"
PUPIL="character_pupil_craft.py"
PUPIL_PORTABLE="story_pupil_craft.py"
EXISTING=("character_brow_craft.py","character_blink_craft.py")
SCRIPTS=CORE/"scripts"


def selection():
    story=(CORE/"tests/fixtures/son-seferin-isigi.json").read_bytes()
    archived=json.loads((CORE/"tests/fixtures/son-seferin-portreleri.json").read_bytes())
    original=next(r for r in archived["portreler"] if r["karakter"]=="jale")
    edited={**original,"sac_dokusu":"dalgali","sac_ayrimi":"sol","sac_hacmi":105}
    portrait=json.dumps({"surum":2,"portreler":[edited]},ensure_ascii=False).encode()
    return production.PortraitSelection(story,portrait,
            hashlib.sha256(story).hexdigest(),hashlib.sha256(portrait).hexdigest(),"jale","smile-onay",("yuz",))


@unittest.skipUnless(sys.platform=="linux","Local governed native worker recipe is Linux-only")
class TestActualSmileRecipePins(unittest.IsolatedAsyncioTestCase):
    def test_exact_transitive_sources_are_bounded_and_required_release_files(self):
        reads=[]
        def checked_reader(path,limit):
            reads.append(path.name)
            return production._read_regular(path,limit)
        observed=portrait_recipe_source_identity(SCRIPTS,checked_reader)
        self.assertRegex(observed,r"^[a-f0-9]{64}$")
        required={str((SCRIPTS/name).relative_to(CORE.parent)) for name in (*MODULES,*EXISTING)}
        self.assertTrue(required<=set(REQUIRED_LOCAL_STORY_SOURCES))
        self.assertTrue(set((*MODULES,*EXISTING))<=set(reads))
        packaging={SCRIPTS/name for name in (*MODULES,*EXISTING)}
        self.assertEqual(set(required_entry_points(packaging,tuple(sorted(required)),"story")),packaging)
        for missing in MODULES:
            with self.subTest(missing=missing),self.assertRaisesRegex(ValueError,missing.replace(".","\\.")):
                required_entry_points(packaging-{SCRIPTS/missing},tuple(sorted(required)),"story")

    async def test_real_gateway_refuses_previous_approval_when_any_exact_helper_changes(self):
        for changed in MODULES:
            with self.subTest(changed=changed),tempfile.TemporaryDirectory() as work:
                tmp=Path(work)
                output=tmp/"owner-approved-out"
                output.mkdir(mode=0o700)
                copied=tmp/"inspected-sources"
                shutil.copytree(SCRIPTS,copied,ignore=shutil.ignore_patterns("__pycache__",".git"))
                executable=tmp/"uninvoked-blender-fixture"
                executable.write_text("#!/bin/sh\nexit 99\n",encoding="ascii")
                executable.chmod(0o700)
                services=ServiceRegistry()
                capabilities=CapabilityRegistry(services)
                providers=ProviderRegistry(services)
                provider=production.register_local_portrait_production(services=services,providers=providers,
                    capabilities=capabilities,workspace=output,blender=executable,timeout=12)
                original_identity=provider._trusted_code_sha
                provider._trusted_code_root=copied
                self.assertEqual(original_identity,provider._checked_recipe_source())
                initial_dest=provider.destination()
                engine=PermissionEngine(capabilities)
                engine.add_policy(PermissionPolicy(policy_id="smile-source-integration",policy_version="1.0.0",
                    principal_id="local-session",capability_id=production.CAPABILITY,operation_id=production.OPERATION,
                    resource_scope=production.SCOPE,authorization_level=AuthorizationLevel.EXECUTE,
                    decision=AuthorizationDecision.REQUIRE_APPROVAL))
                store=SQLiteApprovalStore(str(tmp/"owner.sqlite"))
                gateway=MCPGateway(capabilities,providers,engine,approval_store=store,
                                    approval_fingerprint_key=b"S"*32)
                worker=production.GovernedPortraitProduction(gateway,authenticated_principal="local-session",
                                                             destination=initial_dest)
                approved_selection=selection()
                waiting=await worker.run(approved_selection)
                self.assertEqual(waiting.state,"onay_bekliyor")
                approval=waiting.approval_id
                self.assertIsNotNone(approval)
                status=store.get(approval)
                store.decide(approval,expected_version=status.version,approver_id="exact-fixture-owner",
                             decision=ApprovalStatus.APPROVED)
                native_calls=[]
                async def must_not_execute(*_args):
                    native_calls.append(True)
                provider._execute=must_not_execute
                helper=copied/changed
                helper.write_bytes(helper.read_bytes()+b"\n# Changed after owner review.\n")
                altered_sha=provider._checked_recipe_source()
                self.assertNotEqual(altered_sha,original_identity)
                rejected=await worker.run(approved_selection,approval_id=approval)
                self.assertEqual(rejected.state,"reddedildi")
                self.assertIn("tarifinin kaynakları değişti",rejected.message)
                self.assertEqual(native_calls,[])
                self.assertEqual(list(output.iterdir()),[])
                self.assertIs(store.get(approval).status,ApprovalStatus.CONSUMED)
                provider._trusted_code_sha=altered_sha
                self.assertNotEqual(initial_dest,provider.destination())


    @unittest.skipUnless(shutil.which("blender"),"Native Blender artifact receipt requires Blender")
    async def test_real_native_receipt_rejects_changed_eyes_recipe_even_after_rebind(self):
        for changed,recipe in ((GAZE,("bakis","yuz")),(LID,("goz-acikligi","yuz")),(CANTHUS,("goz-acikligi","yuz")),
                               (PUPIL,("iris","yuz")),(PUPIL_PORTABLE,("iris","yuz"))):
            with self.subTest(changed=changed):
                await self._receipt_source_proof(changed,recipe)

    async def _receipt_source_proof(self,changed,recipe):
        with tempfile.TemporaryDirectory() as work:
            tmp=Path(work)
            output=tmp/"native-receipt"
            output.mkdir(mode=0o700)
            copied=tmp/"inspected-sources"
            shutil.copytree(SCRIPTS,copied,ignore=shutil.ignore_patterns("__pycache__",".git"))
            services=ServiceRegistry()
            capabilities=CapabilityRegistry(services)
            providers=ProviderRegistry(services)
            provider=production.register_local_portrait_production(services=services,providers=providers,
                capabilities=capabilities,workspace=output,blender=Path(shutil.which("blender")).resolve(),timeout=90)
            original=provider._trusted_code_sha
            provider._trusted_code_root=copied
            self.assertEqual(original,provider._checked_recipe_source())
            original_destination=provider.destination()
            engine=PermissionEngine(capabilities)
            engine.add_policy(PermissionPolicy(policy_id="curved-gaze-receipt",policy_version="1.0.0",
                principal_id="local-session",capability_id=production.CAPABILITY,operation_id=production.OPERATION,
                resource_scope=production.SCOPE,authorization_level=AuthorizationLevel.EXECUTE,
                decision=AuthorizationDecision.REQUIRE_APPROVAL))
            store=SQLiteApprovalStore(str(tmp/"owner.sqlite"))
            gateway=MCPGateway(capabilities,providers,engine,approval_store=store,
                                approval_fingerprint_key=b"G"*32)
            worker=production.GovernedPortraitProduction(gateway,authenticated_principal="local-session",
                                                         destination=original_destination)
            plan=selection()
            plan=production.PortraitSelection(plan.story,plan.portrait,plan.story_sha256,plan.portrait_sha256,
                                              plan.actor,"eyes-old-receipt",recipe)
            request=await worker.run(plan)
            self.assertEqual(request.state,"onay_bekliyor")
            self.assertIsNotNone(request.approval_id)
            record=store.get(request.approval_id)
            store.decide(request.approval_id,expected_version=record.version,approver_id="exact-fixture-owner",
                         decision=ApprovalStatus.APPROVED)
            completed=await worker.run(plan,approval_id=request.approval_id)
            self.assertIsNotNone(completed.receipt,completed)
            first=await provider.read_completed_receipt(plan,"local-session",request.approval_id)
            self.assertEqual(first,completed.receipt)
            watched=output/plan.job/"uretim-makbuzu.json"
            original_bytes=watched.read_bytes()
            target=copied/changed
            target.write_bytes(target.read_bytes()+b"\n# Changed after the closed native receipt.\n")
            with self.assertRaisesRegex(production.PortraitRejected,"tarifinin kaynakları değişti"):
                await provider.read_completed_receipt(plan,"local-session",request.approval_id)
            provider._trusted_code_sha=provider._checked_recipe_source()
            self.assertNotEqual(original_destination,provider.destination())
            self.assertIsNone(await provider.read_completed_receipt(plan,"local-session",request.approval_id))
            self.assertEqual(watched.read_bytes(),original_bytes)
