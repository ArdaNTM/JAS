"""Private fictional fixture: real loopback Core and Blender, no asset HTTP route."""
from __future__ import annotations

import asyncio
import os
from pathlib import Path
import sys

from fastapi import Depends, HTTPException, Request

from aura_core.security.http_auth import authenticated_principal
from test_live_voice_warmup import _serve
from test_local_portrait_production_mcp import ApprovalStatus, AuthorizationDecision, _http_system

sys.path.insert(0, str(Path(__file__).resolve().parents[4] / "core" / "scripts"))
from story_portrait_roster_plan import compile_draft, encode, sha, write_draft
from test_story_portrait_roster_review import sources, ROLES


async def run():
    token = os.environ["AURA_API_BEARER_TOKEN"]
    assert token.startswith("synthetic-browser-") and len(token) >= 32
    root = Path(os.environ["AURA_PORTRE_ROSTER_CORE_ROOT"])
    assert root.is_absolute() and not list(root.iterdir()), "Only an explicit fresh fixture directory is intended."
    blender = Path(os.environ["AURA_TEST_BLENDER"]).resolve(strict=True)
    workspace, app, store = _http_system(root, decision=AuthorizationDecision.REQUIRE_APPROVAL, binary=blender)
    app.state.http_bearer_token = token
    app.state.kernel.state = "running"
    source, authored, work = sources(ROLES[:2])
    (root / "original-portreler.json").write_bytes(authored)
    raw = encode(work)
    draft = compile_draft(source, authored, raw, sha(raw))
    write_draft(draft, root / "draft")
    fixture_jobs = {item["cikti_adi"] for item in draft.rows().values()}
    spawns = []

    def observe(event, args):
        if event != "subprocess.Popen" or not isinstance(args[1], (tuple, list)):
            return
        names = tuple(os.fsdecode(value) for value in args[1])
        if "--blender" not in names:
            return
        argument = names.index("--blender")
        if argument + 1 < len(names) and Path(names[argument + 1]).resolve() == blender:
            spawns.append("local-worker")

    sys.addaudithook(observe)

    @app.get("/api/browser-test/portrait-roster-state")
    async def evidence(principal=Depends(authenticated_principal)):
        assert principal == "local-session"
        return {"outputs": sorted(leaf.name for leaf in workspace.iterdir() if leaf.name in fixture_jobs),
                "worker_starts": len(spawns)}

    @app.post("/api/browser-test/portrait-roster-review")
    async def approve(request: Request, principal=Depends(authenticated_principal)):
        assert principal == "local-session"
        selected = await request.json()
        if type(selected) is not dict or set(selected) != {"approval"} or type(selected["approval"]) is not str:
            raise HTTPException(422)
        pending = store.get(selected["approval"])
        if pending is None or pending.status is not ApprovalStatus.PENDING:
            raise HTTPException(409)
        store.decide(pending.approval_id, approver_id="independent-fixture-reviewer",
                     expected_version=pending.version, decision=ApprovalStatus.APPROVED)
        return {"reviewed": True}

    async with _serve(app) as base:
        print(base, flush=True)
        await asyncio.Event().wait()


if __name__ == "__main__":
    asyncio.run(run())
