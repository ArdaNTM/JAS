"""Existing Gateway, SQLite approvals, reviewed inputs, and native Blender proof."""
from __future__ import annotations

import asyncio
from dataclasses import replace
import hashlib
import json
import os
from pathlib import Path
import shutil
import sys

import pytest

from aura_core.enterprise.approval_store import ApprovalStatus, SQLiteApprovalStore
from aura_core.kernel.capabilities import CapabilityRegistry
from aura_core.kernel.permissions import (
    AuthorizationDecision, AuthorizationLevel, PermissionEngine, PermissionPolicy,
)
from aura_core.kernel.services import ServiceRegistry
from aura_core.mcp.gateway import MCPGateway
from aura_core.mcp.provider import ProviderRegistry
from aura_core.providers import portrait_production_mcp as production
from aura_core.providers.portrait_production_mcp import (
    CAPABILITY, OPERATION, PROVIDER, SCOPE, TOOL, GovernedPortraitProduction,
    LocalPortraitProductionMCP, PortraitRejected, PortraitSelection, PortraitUnavailable,
    register_local_portrait_production,
)

pytestmark = pytest.mark.skipif(sys.platform != "linux", reason="POSIX Blender worker pilot")
FIXTURES = Path(__file__).with_name("fixtures")
STORY = FIXTURES / "son-seferin-isigi.json"
PORTRAIT = FIXTURES / "son-seferin-portreleri.json"
NATIVE = shutil.which("blender")
ENGINE = shutil.which("godot")
def _test_executable(tmp: Path) -> Path:
    # Hosted Python in CI can be installed with group-write permission. That
    # interpreter must not masquerade as an owner-approved Blender binary.
    fixture = tmp / "local-blender-test"
    fixture.write_text("#!/bin/sh\nexit 99\n", encoding="ascii")
    fixture.chmod(0o700)
    return fixture


def _sha(data):
    return hashlib.sha256(data).hexdigest()


def _json(obj):
    return json.dumps(obj, ensure_ascii=False).encode("utf-8")


def _source(*, job="jale-portre", actor="jale", story=None, portrait=None):
    if story is None:
        story = STORY.read_bytes()
    if portrait is None:
        base = next(row for row in json.loads(PORTRAIT.read_bytes())["portreler"] if row["karakter"] == actor)
        row = dict(base, sac_dokusu="dalgali", sac_ayrimi="sol", sac_hacmi=105)
        portrait = _json({"surum": 2, "portreler": [row]})
    return PortraitSelection(story, portrait, _sha(story), _sha(portrait), actor, job)


def _expanded_story(*, extra_actors=32, extra_rooms=8):
    raw = json.loads(STORY.read_bytes())
    # Keep the chosen actor in the final row and their room in the final
    # location, so a hidden truncation to the former limits also fails.
    actor = next(row for row in raw["characters"] if row["id"] == "jale")
    room = next(row for row in raw["locations"] if row["id"] == actor["location"])
    raw["locations"] = [
        dict(room, id=f"durak-{i}", label=f"Durak {i}") for i in range(extra_rooms)
    ] + [room]
    raw["characters"] = [
        dict(actor, id=f"oyuncu-{i}", name=f"Yolcu {i}", goal=f"Durak kaydını incele: {i}.",
             location=f"durak-{i % extra_rooms}")
        for i in range(extra_actors)
    ] + [actor]
    return raw


def _policy(kind, *, policy_id="portrait-test", principal="local-session", scope=SCOPE):
    return PermissionPolicy(
        policy_id=policy_id, policy_version="1.0.0", principal_id=principal,
        capability_id=CAPABILITY, operation_id=OPERATION, resource_scope=scope,
        authorization_level=AuthorizationLevel.EXECUTE, decision=kind,
    )


def _setup(tmp, decision=None, *, binary=None, timeout=180, store=True):
    output = tmp / "owners-destination"
    output.mkdir(mode=0o700)
    services = ServiceRegistry()
    capabilities = CapabilityRegistry(services)
    providers = ProviderRegistry(services)
    provider = register_local_portrait_production(
        services=services, providers=providers, capabilities=capabilities,
        workspace=output, blender=binary or _test_executable(tmp), timeout=timeout,
    )
    permission = PermissionEngine(capabilities)
    if decision is not None:
        permission.add_policy(_policy(decision))
    approvals = SQLiteApprovalStore(str(tmp/"approved.sqlite")) if store else None
    gateway = MCPGateway(capabilities, providers, permission, approval_store=approvals,
                         approval_fingerprint_key=b"X"*32 if store else None)
    worker = GovernedPortraitProduction(gateway, authenticated_principal="local-session",
                                        destination=provider.destination())
    assert providers.resolve(PROVIDER) is provider
    assert capabilities.resolve(CAPABILITY).definition.tool_name == TOOL
    return output, worker, provider, approvals


async def _approve(worker, approvals, selected, status=ApprovalStatus.APPROVED):
    requested = await worker.run(selected)
    assert requested.state == "onay_bekliyor"
    assert requested.approval_id and requested.receipt is None
    assert str(requested).find("owners-destination") == -1
    pending = approvals.get(requested.approval_id)
    assert pending.status is ApprovalStatus.PENDING
    assert pending.principal_id == "local-session"
    assert pending.resource_scope == SCOPE
    approved = approvals.decide(pending.approval_id, expected_version=pending.version,
                                 approver_id="real-owner-reviewer", decision=status)
    return approved.approval_id


@pytest.mark.parametrize("decision,store", [(None, True), (AuthorizationDecision.ALLOW, True),
                                            (AuthorizationDecision.REQUIRE_APPROVAL, False)])
def test_no_default_or_broad_allow_can_dispatch(tmp_path, monkeypatch, decision, store):
    output, worker, provider, _ = _setup(tmp_path, decision, store=store)

    async def forbidden(*args):
        pytest.fail("Native worker must not be started")

    monkeypatch.setattr(provider, "_execute", forbidden)
    assert asyncio.run(worker.run(_source())).state == "reddedildi"
    assert list(output.iterdir()) == []


def test_direct_tool_call_uses_neither_local_path_nor_permission(tmp_path):
    output, _, provider, _ = _setup(tmp_path)
    assert list((asyncio.run(provider.list_tools()))[0].input_schema["properties"]).count("destination") == 1
    with pytest.raises(PermissionError, match="tek kullanımlık AURA onayı"):
        asyncio.run(provider.call_tool(TOOL, _source()._arguments(provider.destination())))
    assert list(output.iterdir()) == []


@pytest.mark.parametrize("job", ["", "../jale", "jale/once", "jale\\once", "jale.", "Jale",
                                  "a"*49, "con", "com1", "nul", "x\ny", "a\0b"])
def test_leaf_ids_only(job):
    with pytest.raises(PortraitRejected, match="çıktı adı"):
        _source(job=job)


def test_same_request_owner_denial_remains_denied(tmp_path):
    out, worker, _, approvals = _setup(tmp_path, AuthorizationDecision.REQUIRE_APPROVAL)

    async def run():
        selected = _source()
        token = await _approve(worker, approvals, selected, ApprovalStatus.DENIED)
        assert (await worker.run(selected, approval_id=token)).state == "reddedildi"
        assert approvals.get(token).status is ApprovalStatus.DENIED

    asyncio.run(run())
    assert list(out.iterdir()) == []


@pytest.mark.parametrize("changed", ["story", "portrait", "actor", "job", "destination"])
def test_approval_is_specific_to_bytes_actor_leaf_and_config(tmp_path, changed):
    output, worker, provider, approvals = _setup(tmp_path, AuthorizationDecision.REQUIRE_APPROVAL)
    selected = _source()

    async def run():
        token = await _approve(worker, approvals, selected)
        if changed == "story":
            other = replace(selected, story=selected.story+b" ", story_sha256=_sha(selected.story+b" "))
        elif changed == "portrait":
            other = replace(selected, portrait=selected.portrait+b" ", portrait_sha256=_sha(selected.portrait+b" "))
        elif changed == "actor":
            other = replace(selected, actor="ipek")
        elif changed == "job":
            other = replace(selected, job="farkli-cikti")
        else:
            other = selected
            worker._destination = "0"*64
        assert (await worker.run(other, approval_id=token)).state == "reddedildi"
        assert approvals.get(token).status is ApprovalStatus.APPROVED

    asyncio.run(run())
    assert list(output.iterdir()) == []


@pytest.mark.parametrize("wrong", ["portrait-bytes", "story-bytes"])
def test_in_memory_selection_cannot_keep_stale_hash(wrong):
    valid = _source()
    with pytest.raises(PortraitRejected, match="artık incelenen"):
        if wrong == "story-bytes":
            replace(valid, story=valid.story+b" ")
        else:
            replace(valid, portrait=valid.portrait+b" ")


@pytest.mark.parametrize("form", ["duplicates", "absent", "duplicated-cast", "unbound-room", "top-level"])
def test_projection_rejects_ambiguous_author_input(form):
    selected = _source()
    raw = json.loads(selected.story)
    if form == "duplicates":
        source = selected.story[:-2] + b', "title":"farkli"}'
    elif form == "absent":
        source = _json(dict(raw, characters=[row for row in raw["characters"] if row["id"] != "jale"]))
    elif form == "duplicated-cast":
        row = next(row for row in raw["characters"] if row["id"] == "jale")
        source = _json(dict(raw, characters=[*raw["characters"], row]))
    elif form == "unbound-room":
        source = _json(dict(raw, locations=[object_ for object_ in raw["locations"] if object_["id"] !=
                                           next(row["location"] for row in raw["characters"] if row["id"] == "jale")]))
    else:
        source = _json({**raw, "uri": "https://example.invalid"})
    selection = replace(selected, story=source, story_sha256=_sha(source))
    with pytest.raises(PortraitRejected, match="öyküde doğrulanamadı"):
        production._preview_source(selection)


def test_private_destination_and_executable_are_fixed(tmp_path):
    executable = _test_executable(tmp_path)
    real = tmp_path / "private"
    real.mkdir(mode=0o700)
    linked = tmp_path / "alias"
    linked.symlink_to(real, target_is_directory=True)
    with pytest.raises(PortraitRejected, match="doğrudan"):
        LocalPortraitProductionMCP(workspace=linked, blender=executable)
    real.chmod(0o755)
    with pytest.raises(PortraitRejected, match="sahibine açık"):
        LocalPortraitProductionMCP(workspace=real, blender=executable)
    real.chmod(0o700)
    with pytest.raises(PortraitRejected, match="mutlak"):
        LocalPortraitProductionMCP(workspace=real, blender=Path("blender"))
    executable.chmod(0o770)
    with pytest.raises(PortraitRejected, match="çalıştırıcı güvenli değil"):
        LocalPortraitProductionMCP(workspace=real, blender=executable)


def test_output_directory_replacement_cannot_reuse_old_configuration(tmp_path):
    dest, worker, _, approvals = _setup(tmp_path, AuthorizationDecision.REQUIRE_APPROVAL)

    async def run():
        selected = _source()
        token = await _approve(worker, approvals, selected)
        dest.rename(tmp_path/"original")
        dest.mkdir(mode=0o700)
        response = await worker.run(selected, approval_id=token)
        assert response.state == "reddedildi"
        assert "çalıştırıcı değişti" in response.message
        assert approvals.get(token).status is ApprovalStatus.CONSUMED
    asyncio.run(run())
    assert not list(dest.iterdir())
    assert not list((tmp_path/"original").iterdir())


def _fake_result(stage, selection, preview):
    stage.mkdir()
    raw = json.loads(preview)
    row = raw["characters"][0]
    room = raw["locations"][0]
    for option in selection.effective_options():
        key, value = production._OPTION_PROFILES[option]
        row[key] = value
    row["local_portrait_plan"] = {
        "sha256": selection.portrait_sha256,
        "plan": json.loads(selection.portrait)["portreler"][0],
    }
    for prefix, item in (("karakter", row), ("mekan", room)):
        item["files"] = {}
        for ext in ("blend", "glb"):
            filename = f"{prefix}-{item['id']}.{ext}"
            content = filename.encode("ascii")
            (stage/filename).write_bytes(content)
            item["files"][ext] = {"file": filename, "bytes": len(content), "sha256": _sha(content)}
    (stage/"manifest.json").write_bytes(_json({
        "external_upload": False, "brief_sha256": _sha(preview),
        "characters": [row], "locations": [room],
    }))


def test_long_cast_mcp_keeps_one_actor_and_pins_even_unselected_source_bytes(tmp_path, monkeypatch):
    out, worker, provider, approvals = _setup(tmp_path, AuthorizationDecision.REQUIRE_APPROVAL)
    raw = _expanded_story()
    selected = _source(story=_json(raw))
    raw["characters"][0]["name"] = "Düzenlenen Yolcu"
    other = _source(story=_json(raw))
    staged = []

    async def renderer(scratch, stage, plan, preview):
        staged.append(json.loads(preview))
        _fake_result(stage, plan, preview)

    monkeypatch.setattr(provider, "_execute", renderer)

    async def run():
        token = await _approve(worker, approvals, selected)
        assert not staged and not list(out.iterdir())
        assert (await worker.run(other, approval_id=token)).state == "reddedildi"
        assert approvals.get(token).status is ApprovalStatus.APPROVED
        assert not staged and not list(out.iterdir())
        actual = await worker.run(selected, approval_id=token)
        assert actual.state == "hazir", actual
        assert actual.receipt["story_sha256"] == selected.story_sha256
        assert actual.receipt["preview_sha256"] != selected.story_sha256
        assert approvals.get(token).status is ApprovalStatus.CONSUMED
        assert (await worker.run(selected, approval_id=token)).state == "reddedildi"

    asyncio.run(run())
    assert len(staged) == 1
    assert staged[0]["characters"] == raw["characters"][-1:]
    assert staged[0]["locations"] == raw["locations"][-1:]
    assert [entry.name for entry in out.iterdir()] == [selected.job]


@pytest.mark.parametrize("duplicate_key", ["characters", "locations"])
def test_long_cast_rejects_ambiguous_selected_actor_or_room_before_approval(tmp_path, duplicate_key):
    out, worker, _, _ = _setup(tmp_path, AuthorizationDecision.REQUIRE_APPROVAL)
    raw = _expanded_story()
    raw[duplicate_key].insert(0, raw[duplicate_key][-1])
    with pytest.raises(PortraitRejected, match="öyküde doğrulanamadı"):
        asyncio.run(worker.run(_source(story=_json(raw))))
    assert not list(out.iterdir())


def test_large_cast_is_still_governed_by_story_byte_budget():
    valid = _json(_expanded_story())
    at_limit = valid + b" " * (production.STORY_LIMIT - len(valid))
    assert _source(story=at_limit).story == at_limit
    with pytest.raises(PortraitRejected, match="boyutu aşıyor"):
        _source(story=at_limit + b" ")




@pytest.mark.parametrize("fault", ["unaudited", "symlink", "old-byte", "changed-plan",
                                  "missing", "disclosure", "hardlink"])
def test_bad_production_never_becomes_visible(tmp_path, monkeypatch, fault):
    out, worker, provider, approvals = _setup(tmp_path, AuthorizationDecision.REQUIRE_APPROVAL)
    outside = tmp_path/"not-selected"
    outside.write_bytes(b"untouched")

    async def renderer(scratch, stage, plan, preview):
        _fake_result(stage, plan, preview)
        glb = stage/f"karakter-{plan.actor}.glb"
        if fault == "unaudited":
            (stage/"dis-kaynak.txt").write_bytes(b"not included")
        elif fault == "symlink":
            glb.unlink()
            glb.symlink_to(outside)
        elif fault == "old-byte":
            glb.write_bytes(b"stale")
        elif fault == "missing":
            glb.unlink()
        elif fault == "hardlink":
            glb.unlink()
            os.link(outside, glb)
        else:
            file = stage/"manifest.json"
            meta = json.loads(file.read_bytes())
            if fault == "changed-plan":
                meta["characters"][0]["local_portrait_plan"]["sha256"] = "0"*64
            else:
                meta["external_upload"] = True
            file.write_bytes(_json(meta))

    monkeypatch.setattr(provider, "_execute", renderer)

    async def run():
        s = _source()
        token = await _approve(worker, approvals, s)
        assert (await worker.run(s, approval_id=token)).state == "tamamlanmadi"
        assert approvals.get(token).status is ApprovalStatus.CONSUMED

    asyncio.run(run())
    assert not list(out.iterdir())
    assert outside.read_bytes() == b"untouched"


def test_atomic_no_replace_if_another_process_claims_name(tmp_path, monkeypatch):
    out, worker, provider, approvals = _setup(tmp_path, AuthorizationDecision.REQUIRE_APPROVAL)

    async def renderer(scratch, stage, plan, preview):
        _fake_result(stage, plan, preview)
        (out / plan.job).mkdir()  # Race after the early collision check.

    monkeypatch.setattr(provider, "_execute", renderer)

    async def run():
        s = _source()
        token = await _approve(worker, approvals, s)
        assert (await worker.run(s, approval_id=token)).state == "reddedildi"
        assert list((out/s.job).iterdir()) == []

    asyncio.run(run())
    assert [p.name for p in out.iterdir()] == ["jale-portre"]


def test_two_simultaneous_selective_requests_never_get_two_worker_slots(tmp_path, monkeypatch):
    out, worker, provider, approvals = _setup(tmp_path, AuthorizationDecision.REQUIRE_APPROVAL)

    async def driver():
        entered, release = asyncio.Event(), asyncio.Event()

        async def renderer(scratch, stage, plan, preview):
            assert plan.job == "jale-portre"
            entered.set()
            await release.wait()
            _fake_result(stage, plan, preview)

        monkeypatch.setattr(provider, "_execute", renderer)
        a = _source()
        b = replace(a, job="baska-yeni-is")
        a_token = await _approve(worker, approvals, a)
        b_token = await _approve(worker, approvals, b)
        first = asyncio.create_task(worker.run(a, approval_id=a_token))
        await asyncio.wait_for(entered.wait(), 2)
        assert (await worker.run(b, approval_id=b_token)).state == "tamamlanmadi"
        assert not (out/b.job).exists()
        release.set()
        assert (await first).state == "hazir"

    asyncio.run(driver())
    assert [p.name for p in out.iterdir()] == ["jale-portre"]


@pytest.mark.skipif(not NATIVE, reason="Actual authorized local Blender binary not installed")
@pytest.mark.parametrize("expanded", [False, True], ids=["ordinary", "long-cast"])
def test_approved_mcp_call_produces_native_only_selected_portrait(tmp_path, expanded):
    out, worker, _, approvals = _setup(
        tmp_path, AuthorizationDecision.REQUIRE_APPROVAL, binary=Path(NATIVE).resolve())

    async def run():
        selected = _source(story=_json(_expanded_story()) if expanded else None)
        first = await worker.run(selected)
        assert first.state == "onay_bekliyor"
        assert not list(out.iterdir())
        assert (await worker.run(selected, approval_id=first.approval_id)).state == "reddedildi"
        approval = approvals.get(first.approval_id)
        approvals.decide(approval.approval_id, expected_version=approval.version,
                         approver_id="real-owner-reviewer", decision=ApprovalStatus.APPROVED)
        actual = await worker.run(selected, approval_id=first.approval_id)
        assert actual.state == "hazir", actual
        assert approvals.get(first.approval_id).status is ApprovalStatus.CONSUMED
        assert (await worker.run(selected, approval_id=first.approval_id)).state == "reddedildi"
        folder = out/selected.job
        receipt = json.loads((folder/"uretim-makbuzu.json").read_bytes())
        assert receipt == actual.receipt
        assert receipt["story_sha256"] == selected.story_sha256
        assert receipt["preview_sha256"] != receipt["story_sha256"]
        assert receipt["portrait_sha256"] == selected.portrait_sha256
        assert set(receipt["portrait_files"]) == {"karakter-jale.blend", "karakter-jale.glb"}
        manifest = json.loads((folder/"manifest.json").read_bytes())
        assert [row["id"] for row in manifest["characters"]] == ["jale"]
        original_actor = next(row for row in json.loads(selected.story)["characters"]
                              if row["id"] == "jale")
        assert [row["id"] for row in manifest["locations"]] == [original_actor["location"]]
        assert manifest["characters"][0]["local_face_craft"] == "ten-mimik-1"
        assert manifest["brief_sha256"] == receipt["preview_sha256"]
        assert all(_sha((folder/path).read_bytes()) == digest for path, digest in receipt["files"].items())
        assert (folder/"karakter-jale.glb").read_bytes().startswith(b"glTF")
        return folder

    package = asyncio.run(run())
    assert [x.name for x in out.iterdir()] == ["jale-portre"]
    if ENGINE:
        from story_godot_export import export
        standalone = export(package, tmp_path/"godot-project", ENGINE)
        assert not (standalone/"incoming").exists()
        imported = json.loads((standalone/"aura-story.json").read_bytes())
        assert [x["id"] for x in imported["characters"]] == ["jale"]
        assert imported["manifest_sha256"] == _sha((package/"manifest.json").read_bytes())
        assert (standalone/"project.godot").is_file()
        import subprocess
        test_viewer = Path(__file__).with_name("verify_story_face_craft_godot.gd")
        runtime = subprocess.run(
            [ENGINE, "--headless", "--path", str(standalone), "--script", str(test_viewer), "--", "jale"],
            capture_output=True, text=True, timeout=30,
        )
        assert runtime.returncode == 0 and "AURA_GODOT_FACE_CRAFT_OK" in runtime.stdout, (
            runtime.stdout + runtime.stderr)


def _native_blocker(tmp_path, provider):
    # Test-only fixed local stand-in; actually forks a descendant in the same
    # process group, writes its PID to the staging directory and waits.
    fixture = tmp_path / "test_renderer.py"
    fixture.write_text(
        "from pathlib import Path\n"
        "import os, subprocess, sys, time\n"
        "worker = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(120)'])\n"
        "Path('worker-pids').write_text(f'{os.getpid()} {worker.pid}')\n"
        "time.sleep(120)\n", encoding="utf-8")
    provider._script = fixture
    provider._script_sha = _sha(fixture.read_bytes())


async def _running_pids(output):
    for _ in range(250):
        for state in output.glob(".aura-portre-*/worker-pids"):
            try:
                pair = tuple(map(int, state.read_text().split()))
                if len(pair) == 2:
                    return pair
            except FileNotFoundError:
                pass
        await asyncio.sleep(.01)
    pytest.fail("Test native worker process group never started")


def _executing(pid):
    path = Path("/proc")/str(pid)/"stat"
    try:
        # A dead descendant can be momentarily orphaned in a container whose
        # PID 1 has not reaped it yet; that zombie cannot execute or touch files.
        return path.read_text().rsplit(")", 1)[1].split()[0] != "Z"
    except (FileNotFoundError, ProcessLookupError):
        # Linux can reap the exited task after open but before read(/proc/stat).
        # ENOENT and ESRCH both mean that original task no longer executes.
        return False


@pytest.mark.parametrize("stop", ["timeout", "double-cancel"])
def test_real_local_process_tree_is_stopped_and_never_commits(tmp_path, stop):
    out, worker, provider, approvals = _setup(
        tmp_path, AuthorizationDecision.REQUIRE_APPROVAL, timeout=3)
    _native_blocker(tmp_path, provider)
    worker._destination = provider.destination()

    async def run():
        s = _source()
        token = await _approve(worker, approvals, s)
        pending = asyncio.create_task(worker.run(s, approval_id=token))
        pids = await _running_pids(out)
        assert all(_executing(pid) for pid in pids)
        if stop == "double-cancel":
            pending.cancel()
            await asyncio.sleep(0)
            pending.cancel()
            with pytest.raises(asyncio.CancelledError):
                await asyncio.wait_for(pending, 4)
        else:
            result = await asyncio.wait_for(pending, 5)
            assert result.state == "tamamlanmadi"
            assert "zaman sınırında durduruldu" in result.message
        for _ in range(100):
            if not any(_executing(pid) for pid in pids):
                break
            await asyncio.sleep(.01)
        assert not any(_executing(pid) for pid in pids)
        assert approvals.get(token).status is ApprovalStatus.CONSUMED
        assert list(out.iterdir()) == []
        assert provider._slot.locked() is False

    asyncio.run(run())


def _http_system(tmp, *, configured=True, decision=None, binary=None):
    from types import SimpleNamespace
    from aura_core.application.composition import create_composed_app
    from aura_core.config.runtime import RuntimeConfig
    from aura_core.config.backend import BackendConfig

    services = ServiceRegistry()
    capabilities = CapabilityRegistry(services)
    providers = ProviderRegistry(services)
    kernel = SimpleNamespace(service_registry=services, provider_registry=providers,
                             capability_registry=capabilities)
    permissions = PermissionEngine(capabilities)
    store = SQLiteApprovalStore(str(tmp/"owner.sqlite"))
    gate = MCPGateway(capabilities, providers, permissions, approval_store=store,
                      approval_fingerprint_key=b"Y"*32)
    output = tmp/"explicit-private-workspace"
    args = {}
    if configured:
        output.mkdir(mode=0o700)
        args.update(local_portrait_workspace=output, local_portrait_blender=binary or _test_executable(tmp))
    app = create_composed_app(
        config=RuntimeConfig(model="test"), backend_config=BackendConfig(endpoint="http://127.0.0.1:1", timeout=1),
        kernel=kernel, gateway=gate, approval_store=store, permission_engine=permissions, **args,
    )
    if decision is not None:
        permissions.add_policy(_policy(decision))
    app.state.http_bearer_token = "A-valid-test-secret-not-a-real-token"
    app.state.http_principal_id = "local-session"
    return output, app, store


def _wire(plan=None, **extra):
    if plan is None:
        plan = _source()
    req = plan._arguments("0"*64)
    return {
        "oyku": req["story_base64"], "oyku_izi": plan.story_sha256,
        "portre": req["portrait_base64"], "portre_izi": plan.portrait_sha256,
        "karakter": plan.actor, "cikti_adi": plan.job, **extra,
    }


_API = "/api/creative/local-portrait"
_HEADERS = {"Authorization": "Bearer A-valid-test-secret-not-a-real-token"}


@pytest.mark.parametrize("case", ["not-mounted", "no-auth", "non-local", "foreign-host",
                                   "foreign-origin", "no-policy", "override-principal", "oversize",
                                   "duplicate", "wrong-approval-endpoint", "path", "content-type"])
def test_opt_in_loopback_ingress_does_not_issue_approval_on_rejected_input(tmp_path, case):
    import httpx

    configured = case != "not-mounted"
    decision = None if case == "no-policy" else AuthorizationDecision.REQUIRE_APPROVAL
    output, app, approvals = _http_system(tmp_path, configured=configured, decision=decision)
    transport = httpx.ASGITransport(
        app=app, client=("192.0.2.1" if case == "non-local" else "127.0.0.1", 49210))
    headers = {} if case == "no-auth" else dict(_HEADERS)
    wire = _wire()
    body = {"json": wire}
    if case == "foreign-host":
        headers["Host"] = "example.invalid"
    elif case == "foreign-origin":
        headers["Origin"] = "https://example.invalid"
    elif case == "override-principal":
        wire["principal"] = "local_owner"
    elif case == "oversize":
        body = {"content": b" " * 70_000}
        headers["Content-Type"] = "application/json"
    elif case == "duplicate":
        body = {"content": _json(wire)[:-1] + b', "karakter":"farkli"}'}
        headers["Content-Type"] = "application/json"
    elif case == "wrong-approval-endpoint":
        wire["onay_kimligi"] = "unsolicited-proof"
    elif case == "path":
        wire["cikti_adi"] = "/not-selected"
    elif case == "content-type":
        body = {"content": _json(wire)}
        headers["Content-Type"] = "text/plain"

    expected = {
        "not-mounted": 404, "no-auth": 401, "non-local": 403, "foreign-host": 400, "foreign-origin": 403,
        "no-policy": 403, "override-principal": 422, "oversize": 413, "duplicate": 422,
        "wrong-approval-endpoint": 422, "path": 422, "content-type": 415,
    }[case]

    async def run():
        async with httpx.AsyncClient(base_url="http://127.0.0.1:8000", transport=transport) as client:
            response = await client.post(_API+"/incele", headers=headers, **body)
            assert response.status_code == expected, response.text
            assert "onay_kimligi" not in response.text
    asyncio.run(run())
    assert len(approvals.list_pending()) == 0
    if configured:
        assert not list(output.iterdir())
    else:
        assert not output.exists()


@pytest.mark.skipif(not NATIVE, reason="Native local Blender verification requires installed Blender")
def test_existing_composed_http_gateway_native_delivery_and_explicit_reviewer(tmp_path):
    import httpx

    output, app, store = _http_system(tmp_path, decision=AuthorizationDecision.REQUIRE_APPROVAL,
                                      binary=Path(NATIVE).resolve())

    async def run():
        async with httpx.AsyncClient(
            base_url="http://127.0.0.1:8000",
            transport=httpx.ASGITransport(app=app, client=("127.0.0.1", 49152)),
            headers=_HEADERS,
        ) as client:
            inputs = _wire()
            prepared = await client.post(_API+"/incele", json=inputs)
            assert prepared.status_code == 202, prepared.text
            assert prepared.headers["cache-control"] == "no-store"
            expected = prepared.json()["inceleme"]
            assert expected == {"karakter": "jale", "cikti_adi": "jale-portre",
                                "oyku_izi": inputs["oyku_izi"], "portre_izi": inputs["portre_izi"]}
            assert not list(output.iterdir())
            token = prepared.json()["onay_kimligi"]
            version = store.get(token).version
            same_principal = await client.post(f"/api/approvals/{token}/decision",
                                               json={"decision":"approved","expected_version":version})
            assert same_principal.status_code == 403
            assert store.get(token).status is ApprovalStatus.PENDING
            awaiting = await client.post(_API+"/uret", json=dict(inputs,onay_kimligi=token))
            assert awaiting.status_code == 403
            assert not list(output.iterdir())
            # Trusted recorded reviewer stand-in. The worker/API creates no
            # reviewer rule, and requester HTTP self-approval was denied.
            store.decide(token, approver_id="authorized-reviewer-test", expected_version=version,
                         decision=ApprovalStatus.APPROVED)
            mismatch = await client.post(_API+"/uret", json=dict(inputs,onay_kimligi=token,cikti_adi="farkli"))
            assert mismatch.status_code == 403
            assert store.get(token).status is ApprovalStatus.APPROVED
            completed = await client.post(_API+"/uret", json=dict(inputs,onay_kimligi=token))
            assert completed.status_code == 200, completed.text
            assert completed.headers["cache-control"] == "no-store"
            assert str(tmp_path) not in completed.text
            assert completed.json()["durum"] == "hazir"
            assert (output/"jale-portre"/"karakter-jale.blend").is_file()
            assert (output/"jale-portre"/"karakter-jale.glb").is_file()
            assert store.get(token).status is ApprovalStatus.CONSUMED
            previous = store.get(token)
            recorded = await client.post(_API+"/makbuz", json=dict(inputs,onay_kimligi=token))
            assert recorded.status_code == 200 and recorded.json()["makbuz"] == completed.json()["makbuz"]
            assert recorded.headers["cache-control"] == "no-store" and str(tmp_path) not in recorded.text
            assert store.get(token) == previous
            replay = await client.post(_API+"/uret", json=dict(inputs,onay_kimligi=token))
            assert replay.status_code == 403
            unserved = await client.get(_API+"/jale-portre/karakter-jale.glb")
            assert unserved.status_code == 404

    asyncio.run(run())


def test_http_reads_only_exact_local_request_and_never_uses_a_grant(tmp_path, monkeypatch):
    import httpx

    output, app, store = _http_system(tmp_path, decision=AuthorizationDecision.REQUIRE_APPROVAL)
    configured = app.state.local_portrait_production

    async def forbidden(*args):
        pytest.fail("Checking the exact approval must never start the producer")

    monkeypatch.setattr(configured, "_execute", forbidden)

    async def probe():
        transport=httpx.ASGITransport(app=app,client=("127.0.0.1",49152))
        async with httpx.AsyncClient(base_url="http://127.0.0.1:8000",transport=transport,headers=_HEADERS) as client:
            pristine=_wire()
            request=await client.post(_API+"/incele",json=pristine)
            token=request.json()["onay_kimligi"]
            version=store.get(token).version
            exact={**pristine,"onay_kimligi":token}
            state=await client.post(_API+"/durum",json=exact)
            assert state.status_code==200 and state.json()=={"durum":"bekliyor"}
            assert state.headers["cache-control"]=="no-store" and store.get(token).version==version
            assert len(store.list_pending())==1
            for mismatch in ({**exact,"onay_kimligi":"unknown"}, {**exact,"cikti_adi":"baska"},
                             {**exact,"karakter":"mert"}):
                result=await client.post(_API+"/durum",json=mismatch)
                assert result.status_code in {404,422} and "bekliyor" not in result.text
            app.state.http_principal_id="different-local"
            assert (await client.post(_API+"/durum",json=exact)).status_code==404
            app.state.http_principal_id="local-session"
            record=store.decide(token,expected_version=version,approver_id="independent-test-check",
                                decision=ApprovalStatus.APPROVED)
            assert (await client.post(_API+"/durum",json=exact)).json()=={"durum":"onayli"}
            assert (await client.post(_API+"/durum",json=exact)).json()=={"durum":"onayli"}
            assert store.get(token).status is ApprovalStatus.APPROVED and store.get(token).version==record.version
            assert not list(output.iterdir())
            assert (await client.post(_API+"/durum",json=exact,headers={"Origin":"http://example.invalid"})).status_code==403

    asyncio.run(probe())


def test_exact_status_expiration_is_read_only_without_a_native_job(tmp_path):
    import httpx
    from datetime import datetime, timedelta, timezone

    output, app, store = _http_system(tmp_path, decision=AuthorizationDecision.REQUIRE_APPROVAL)
    store._clock=lambda: datetime.now(timezone.utc)-timedelta(days=31)

    async def probe():
        transport=httpx.ASGITransport(app=app,client=("127.0.0.1",49152))
        async with httpx.AsyncClient(base_url="http://127.0.0.1:8000",transport=transport,headers=_HEADERS) as client:
            selected=_wire()
            original=await client.post(_API+"/incele",json=selected)
            assert original.status_code==202
            token=original.json()["onay_kimligi"]
            stored=store.get(token)
            result=await client.post(_API+"/durum",json={**selected,"onay_kimligi":token})
            assert result.status_code==200 and result.json()=={"durum":"suresi_doldu"}
            assert store.get(token)==stored and not list(output.iterdir())

    asyncio.run(probe())


@pytest.mark.parametrize("damage", ["none", "asset", "manifest", "receipt", "seal", "missing-seal",
                                    "link", "extra", "package-link", "different-name"])
def test_consumed_approval_recovers_only_exact_published_unchanged_output(tmp_path, monkeypatch, damage):
    import httpx

    output, app, store = _http_system(tmp_path, decision=AuthorizationDecision.REQUIRE_APPROVAL)
    configured = app.state.local_portrait_production
    invoked = 0

    async def fixed_renderer(scratch, stage, plan, preview):
        nonlocal invoked
        invoked += 1
        _fake_result(stage, plan, preview)

    monkeypatch.setattr(configured, "_execute", fixed_renderer)

    async def probe():
        transport=httpx.ASGITransport(app=app,client=("127.0.0.1",49152))
        async with httpx.AsyncClient(base_url="http://127.0.0.1:8000",transport=transport,headers=_HEADERS) as client:
            pristine=_wire()
            async def begin():
                result = await client.post(_API+"/incele",json=pristine)
                assert result.status_code==202
                token=result.json()["onay_kimligi"]
                return token, {**pristine,"onay_kimligi":token}
            def approve(token):
                return store.decide(token,expected_version=store.get(token).version,
                                    approver_id="independent-test-check",decision=ApprovalStatus.APPROVED)

            token, exact = await begin()
            assert (await client.post(_API+"/makbuz",json=exact)).status_code==404
            approve(token)
            assert (await client.post(_API+"/makbuz",json=exact)).status_code==404
            assert invoked==0 and not list(output.iterdir())
            result=await client.post(_API+"/uret",json=exact)
            assert result.status_code==200, result.text
            # The POST result can be lost when a tab closes. Readback must
            # work with a newly constructed Core worker, not a memory cache.
            if damage=="none":
                replacement=LocalPortraitProductionMCP(workspace=output,blender=configured._blender)
                app.state.local_portrait_production=replacement
            saved=store.get(token)
            package=output/pristine["cikti_adi"]
            asset=package/"karakter-jale.glb"
            seal=package/".aura-uretim-onay-izi"
            if damage=="asset":
                asset.write_bytes(b"old")
            elif damage=="manifest":
                manifest=package/"manifest.json"
                manifest.write_bytes(manifest.read_bytes()+b" ")
            elif damage=="receipt":
                receipt=package/"uretim-makbuzu.json"
                receipt.write_bytes(b'{"new":true}')
            elif damage=="seal":
                seal.write_bytes(b"9"*64)
            elif damage=="missing-seal":
                seal.unlink()
            elif damage=="link":
                asset.unlink()
                asset.symlink_to(STORY.resolve())
            elif damage=="extra":
                (package/"unexpected.glb").write_bytes(b"extra")
            elif damage=="package-link":
                moved=output/"moved"
                package.rename(moved)
                package.symlink_to(moved, target_is_directory=True)
            elif damage=="different-name":
                package.rename(output/"other-name")

            first=await client.post(_API+"/makbuz",json=exact)
            if damage=="none":
                assert first.status_code==200, first.text
                assert first.json()["makbuz"]==result.json()["makbuz"]
                assert first.headers["cache-control"]=="no-store" and str(tmp_path) not in first.text
                assert "aura-uretim-onay-izi" not in first.text and token not in first.text
                app.state.local_portrait_production=configured
                token2, candidate=await begin()
                approve(token2)
                duplicate=await client.post(_API+"/uret",json=candidate)
                assert duplicate.status_code==403 and store.get(token2).status is ApprovalStatus.CONSUMED
                assert (await client.post(_API+"/makbuz",json=candidate)).status_code==404
                assert (await client.post(_API+"/makbuz",json=exact)).status_code==200
                assert (await client.post(_API+"/makbuz",json={**exact,"cikti_adi":"other-name"})).status_code==404
                assert (await client.post(_API+"/makbuz",json=exact,headers={"Origin":"http://else.invalid"})).status_code==403
                app.state.http_principal_id="different-local"
                assert (await client.post(_API+"/makbuz",json=exact)).status_code==404
            else:
                assert first.status_code in {404,409}, first.text
                assert "makbuz" not in first.json() and str(tmp_path) not in first.text
            assert invoked==1 and store.get(token)==saved

    asyncio.run(probe())


def test_receipt_io_does_not_block_status_or_dispatch_and_stops_admitting_reads_on_disconnect(tmp_path, monkeypatch):
    import threading
    import httpx

    output, app, store = _http_system(tmp_path, decision=AuthorizationDecision.REQUIRE_APPROVAL)
    configured = app.state.local_portrait_production
    entered=threading.Event()
    release=threading.Event()
    observed=[]
    original=configured._read_completed_receipt
    async def fixed_renderer(scratch, stage, plan, preview):
        _fake_result(stage, plan, preview)

    def hold(*args):
        observed.append("read")
        entered.set()
        if not release.wait(5):
            raise RuntimeError("local verification test did not release disk fixture")
        return original(*args)

    monkeypatch.setattr(configured, "_execute", fixed_renderer)
    monkeypatch.setattr(configured, "_read_completed_receipt", hold)

    async def probe():
        transport=httpx.ASGITransport(app=app,client=("127.0.0.1",49152))
        async with httpx.AsyncClient(base_url="http://127.0.0.1:8000",transport=transport,headers=_HEADERS) as client:
            pristine=_wire()
            approval=await client.post(_API+"/incele",json=pristine)
            token=approval.json()["onay_kimligi"]
            exact={**pristine,"onay_kimligi":token}
            store.decide(token,expected_version=store.get(token).version,
                         approver_id="independent-test-check",decision=ApprovalStatus.APPROVED)
            assert (await client.post(_API+"/uret",json=exact)).status_code==200
            attempt=asyncio.create_task(client.post(_API+"/makbuz",json=exact))
            try:
                assert await asyncio.to_thread(entered.wait, 2)
                attempt.cancel()
                await asyncio.sleep(.02)
                assert not attempt.done(), "verify the on-disk read is still the sole admitted read"
                immediate=await asyncio.wait_for(client.post(_API+"/makbuz",json=exact),1)
                assert immediate.status_code==409 and immediate.headers["cache-control"]=="no-store"
                observed_status=await asyncio.wait_for(client.post(_API+"/durum",json=exact),1)
                assert observed_status.status_code==200 and observed_status.json()=={"durum":"kullanildi"}
                assert observed==["read"]
            finally:
                release.set()
                with pytest.raises(asyncio.CancelledError):
                    await attempt
            again=await client.post(_API+"/makbuz",json=exact)
            assert again.status_code==200 and observed==["read","read"]
            assert len(list(output.iterdir()))==1
    asyncio.run(probe())


def _recipe_tree(root):
    root.mkdir()
    (root/"portrait_production_worker.py").write_text("import stage_renderer\n")
    (root/"stage_renderer.py").write_text("def stage():\n    from native_detail import map_face\n")
    (root/"native_detail.py").write_text("import stage_renderer\ndef map_face(): return 1\n")
    return root


def test_recipe_identity_follows_nested_imports_without_running_them(tmp_path):
    from aura_core.providers.portrait_recipe_source import portrait_recipe_source_identity

    a=_recipe_tree(tmp_path/"a")
    b=_recipe_tree(tmp_path/"b")
    first=portrait_recipe_source_identity(a,production._read_regular)
    assert first==portrait_recipe_source_identity(b,production._read_regular)
    (b/"unused_camera.py").write_text("raise RuntimeError('not part of this recipe')\n")
    assert first==portrait_recipe_source_identity(b,production._read_regular)
    (b/"native_detail.py").write_text("import stage_renderer\nraise RuntimeError('never execute on check')\n")
    assert first!=portrait_recipe_source_identity(b,production._read_regular)


@pytest.mark.parametrize("damage", ["link","syntax","relative","unsupported-local-package","too-large"])
def test_recipe_source_rejects_bad_dependency_without_importing(tmp_path, damage):
    from aura_core.providers.portrait_recipe_source import RecipeSourceChanged, portrait_recipe_source_identity

    files=_recipe_tree(tmp_path/"files")
    local=files/"native_detail.py"
    if damage=="link":
        outside=tmp_path/"unselected.py"
        outside.write_text("raise RuntimeError('not part of this recipe')")
        local.unlink()
        local.symlink_to(outside)
    elif damage=="syntax":
        local.write_text("if:\n")
    elif damage=="relative":
        local.write_text("from . import unused\n")
    elif damage=="unsupported-local-package":
        pkg=files/"native_detail"
        pkg.mkdir()
        (pkg/"__init__.py").write_text("raise RuntimeError('never read this package')")
    else:
        local.write_bytes(b"#"*512_001)
    with pytest.raises((RecipeSourceChanged,PortraitUnavailable,OSError)):
        portrait_recipe_source_identity(files,production._read_regular)


@pytest.mark.parametrize("when",["before","during"])
def test_review_does_not_authorize_an_edited_native_recipe_helper(tmp_path,monkeypatch,when):
    out,worker,provider,store=_setup(tmp_path,AuthorizationDecision.REQUIRE_APPROVAL)
    configured=_recipe_tree(tmp_path/"source-recipe")
    monkeypatch.setattr(provider,"_trusted_code_root",configured)
    monkeypatch.setattr(provider,"_trusted_code_sha",provider._checked_recipe_source())
    worker=GovernedPortraitProduction(worker._gateway,authenticated_principal="local-session",
                                      destination=provider.destination())
    helper=configured/"native_detail.py"
    worker_bytes=provider._script.read_bytes()
    bakes=[]
    async def bake(scratch,stage,plan,preview):
        bakes.append(plan.actor)
        _fake_result(stage,plan,preview)
        if when=="during":
            helper.write_text("def map_face(): return 3\n")
    monkeypatch.setattr(provider,"_execute",bake)
    async def scenario():
        selected=_source()
        token=await _approve(worker,store,selected)
        if when=="before":
            helper.write_text("def map_face(): return 2\n")
        result=await worker.run(selected,approval_id=token)
        assert result.state=="reddedildi" and "tarifinin kaynakları değişti" in result.message
        assert provider._script.read_bytes()==worker_bytes
        assert not list(out.iterdir())
        assert bakes==(["jale"] if when=="during" else [])
        assert store.get(token).status is ApprovalStatus.CONSUMED
    asyncio.run(scenario())


@pytest.mark.parametrize("submitted",[
    None, False, 2, {"kas":True}, "kas", ["yuz","kas"], ["kas","kas"],
    ["iri"], ["iris",[]], [" iris"], ["Bakis"], ["iris","bakis","kas","goz-acikligi","yuz","x"],
])
def test_bad_production_option_payload_does_not_create_grants(tmp_path, submitted):
    import httpx

    output, app, store = _http_system(tmp_path, decision=AuthorizationDecision.REQUIRE_APPROVAL)
    async def verify():
        transport=httpx.ASGITransport(app=app,client=("127.0.0.1",49152))
        async with httpx.AsyncClient(base_url="http://127.0.0.1:8000",transport=transport,headers=_HEADERS) as client:
            response=await client.post(_API+"/incele",json=_wire(secenekler=submitted))
            assert response.status_code==422
            assert "seçenekleri" in response.json()["detail"]
            assert not store.list_pending() and not list(output.iterdir())
    asyncio.run(verify())


@pytest.mark.parametrize("chosen",[[],["kas"],["bakis","goz-acikligi"],list(production.PRODUCTION_OPTIONS)])
def test_exact_choices_belong_to_only_the_consumed_selected_portrait_http(tmp_path,monkeypatch,chosen):
    import httpx

    output, app, store = _http_system(tmp_path, decision=AuthorizationDecision.REQUIRE_APPROVAL)
    provider=app.state.local_portrait_production
    invoked=[]
    async def virtual_recipe(scratch,stage,plan,preview):
        invoked.append((plan.actor,plan.options))
        _fake_result(stage,plan,preview)
    monkeypatch.setattr(provider,"_execute",virtual_recipe)

    async def verify():
        transport=httpx.ASGITransport(app=app,client=("127.0.0.1",49152))
        async with httpx.AsyncClient(base_url="http://127.0.0.1:8000",transport=transport,headers=_HEADERS) as client:
            exact_shape=_wire(secenekler=chosen)
            initial=await client.post(_API+"/incele",json=exact_shape)
            assert initial.status_code==202 and initial.json()["inceleme"]["secenekler"]==chosen
            token=initial.json()["onay_kimligi"]
            exact={**exact_shape,"onay_kimligi":token}
            assert (await client.post(_API+"/durum",json=exact)).json()=={"durum":"bekliyor"}
            store.decide(token,expected_version=store.get(token).version,
                         approver_id="independent-test-check",decision=ApprovalStatus.APPROVED)
            altered={**exact,"secenekler":([] if chosen else ["kas"])}
            legacy={k:v for k,v in exact.items() if k!="secenekler"}
            for invalid in [altered,legacy]:
                assert (await client.post(_API+"/durum",json=invalid)).status_code==404
                assert (await client.post(_API+"/uret",json=invalid)).status_code==403
            assert store.get(token).status is ApprovalStatus.APPROVED
            assert not list(output.iterdir()) and invoked==[]
            assert (await client.post(_API+"/durum",json=exact)).json()=={"durum":"onayli"}
            result=await client.post(_API+"/uret",json=exact)
            assert result.status_code==200, result.text
            proof=result.json()["makbuz"]
            assert proof["actor"]=="jale" and proof["options"]==chosen
            root=output/exact["cikti_adi"]
            manifest=json.loads((root/"manifest.json").read_bytes())
            assert [row["id"] for row in manifest["characters"]]==["jale"]
            assert [row["id"] for row in manifest["locations"]]==["avlu"]
            flags={k for k,(field,value) in production._OPTION_PROFILES.items()
                   if manifest["characters"][0].get(field)==value}
            assert flags==set(chosen)
            before={file.name:_sha(file.read_bytes()) for file in root.iterdir()}
            saved=await client.post(_API+"/makbuz",json=exact)
            assert saved.status_code==200 and saved.json()["makbuz"]==proof
            for invalid in [altered,legacy]:
                assert (await client.post(_API+"/makbuz",json=invalid)).status_code==404
            assert invoked==[("jale",tuple(chosen))]
            assert store.get(token).status is ApprovalStatus.CONSUMED
            assert before=={file.name:_sha(file.read_bytes()) for file in root.iterdir()}
    asyncio.run(verify())


@pytest.mark.parametrize("rewritten",["add","omit","wrong-version"])
def test_worker_claim_cannot_add_drop_or_substitute_the_approved_option(tmp_path,monkeypatch,rewritten):
    output,worker,provider,store=_setup(tmp_path,AuthorizationDecision.REQUIRE_APPROVAL)

    async def disagree(scratch,stage,plan,preview):
        _fake_result(stage,plan,preview)
        file=stage/"manifest.json"
        value=json.loads(file.read_bytes())
        row=value["characters"][0]
        if rewritten=="add":
            row["local_face_craft"]="ten-mimik-1"
        elif rewritten=="omit":
            del row["local_brow_expression"]
        else:
            row["local_brow_expression"]="kas-yanlis-1"
        file.write_bytes(_json(value))
    monkeypatch.setattr(provider,"_execute",disagree)

    async def verify():
        selected=replace(_source(),options=("kas",))
        token=await _approve(worker,store,selected)
        result=await worker.run(selected,approval_id=token)
        assert result.state=="tamamlanmadi" and result.receipt is None
        assert not list(output.iterdir())
        assert store.get(token).status is ApprovalStatus.CONSUMED
    asyncio.run(verify())


def _native_raw_target_names(path):
    import struct

    raw=path.read_bytes()
    assert raw[:4]==b"glTF"
    _, _, total=struct.unpack_from("<4sII",raw)
    assert total==len(raw)
    size, tag=struct.unpack_from("<II",raw,12)
    assert tag==0x4E4F534A
    doc=json.loads(raw[20:20+size])
    return {name for mesh in doc["meshes"] for name in mesh.get("extras",{}).get("targetNames",[])}


@pytest.mark.skipif(not NATIVE, reason="Actual authorized local Blender binary not installed")
@pytest.mark.parametrize("chosen",[(),("kas","goz-acikligi"),("iris","bakis","yuz")])
def test_native_blender_mesh_contains_exactly_the_reviewed_production_choices(tmp_path,chosen):
    output,worker,provider,store=_setup(tmp_path,AuthorizationDecision.REQUIRE_APPROVAL,binary=Path(NATIVE).resolve())

    async def verify():
        selected=replace(_source(),options=chosen)
        token=await _approve(worker,store,selected)
        proof=(await worker.run(selected,approval_id=token)).receipt
        assert proof is not None and proof["options"]==list(chosen)
        assert proof["portrait_files"]==["karakter-jale.blend","karakter-jale.glb"]
        baked=output/selected.job
        glb=baked/"karakter-jale.glb"
        names=_native_raw_target_names(glb)
        marker_by_option={"bakis":"Bakış sol","kas":"Kaş çatma","goz-acikligi":"Göz kısma","yuz":"Yanak kaldırma"}
        assert "Göz kapama" in names  # independent legacy basic control
        for key, name in marker_by_option.items():
            assert (name in names)==(key in chosen), (key, chosen, sorted(names))
        manifest=json.loads((baked/"manifest.json").read_bytes())
        actor=manifest["characters"][0]
        assert [x["id"] for x in manifest["characters"]]==["jale"]
        assert [x["id"] for x in manifest["locations"]]==["avlu"]
        for key,(field,name) in production._OPTION_PROFILES.items():
            assert (field in actor)==(key in chosen)
            if key in chosen:
                assert actor[field]==name
        assert _sha(glb.read_bytes())==proof["files"][glb.name]
        recovered=await provider.read_completed_receipt(selected,"local-session",token)
        assert recovered==proof
    asyncio.run(verify())
