"""Private fictional fixture: real loopback Core and Blender, no asset HTTP route."""
from __future__ import annotations

import asyncio
import json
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


def large_packages(root):
    """Two genuine native portable drafts, not 30 simulated Blender calls."""
    original, portraits, _ = sources()
    model, plans = json.loads(original), json.loads(portraits)
    jobs = set()
    for package, size, base in (("ilk-halka", 25, 0), ("son-halka", 5, 25)):
        cast = []
        chosen = []
        for off in range(size):
            rank = base + off + 1
            template = model["characters"][off % len(model["characters"])]
            person = {**template, "id": f"oyuncu-{rank:02d}", "name": f"Öykü Oyuncusu {rank:02d}",
                      "location": model["locations"][off % len(model["locations"])]["id"],
                      "goal": f"{rank:02d}. bağımsız öykü düğümünü doğru yerde çöz."}
            cast.append(person)
            chosen.append({"karakter": person["id"], "cikti_adi": f"proje-portre-{rank:02d}",
                           "secenekler": ["iris", "kas"] if rank == 1 else ["bakis"] if rank == 30 else []})
        story = encode({**model, "title": f"Son Seferin Işığı · Cilt {base + 1}", "characters": cast})
        authored = encode({"surum": 2, "portreler": [
            {**plans["portreler"][off % len(plans["portreler"])], "karakter": person["id"]}
            for off, person in enumerate(cast)
        ]})
        selection = encode({"surum": 1, "oyku_sha256": sha(story), "portreler_sha256": sha(authored), "isler": chosen})
        draft = compile_draft(story, authored, selection, sha(selection))
        write_draft(draft, root / package)
        (root / f"{package}-secim.json").write_bytes(selection)
        (root / f"{package}-portreler.json").write_bytes(authored)
        jobs.update(item["cikti_adi"] for item in draft.rows().values())
    return jobs

async def run():
    token = os.environ["AURA_API_BEARER_TOKEN"]
    assert token.startswith("synthetic-browser-") and len(token) >= 32
    root = Path(os.environ["AURA_PORTRE_ROSTER_CORE_ROOT"])
    assert root.is_absolute() and not list(root.iterdir()), "Only an explicit fresh fixture directory is intended."
    blender = Path(os.environ["AURA_TEST_BLENDER"]).resolve(strict=True)
    workspace, app, store = _http_system(root, decision=AuthorizationDecision.REQUIRE_APPROVAL, binary=blender)
    app.state.http_bearer_token = token
    app.state.kernel.state = "running"
    if os.environ.get("AURA_PORTRE_PROJECT_FIXTURE") == "1":
        fixture_jobs = large_packages(root)
    else:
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
