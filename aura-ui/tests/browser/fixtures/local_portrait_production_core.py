"""Private loopback fixture for a real permissioned Blender job, never user data."""
from __future__ import annotations

import asyncio
import base64
import hashlib
import os
from pathlib import Path
import sys
import tempfile

from fastapi import Depends, HTTPException, Request

from aura_core.security.http_auth import authenticated_principal
from test_live_voice_warmup import _serve
from test_local_portrait_production_mcp import ApprovalStatus, AuthorizationDecision, _http_system, _source


async def run():
    token=os.environ["AURA_API_BEARER_TOKEN"]
    assert token.startswith("synthetic-browser-") and len(token)>=32
    blender=Path(os.environ["AURA_TEST_BLENDER"]).resolve(strict=True)
    fixture_parent=os.environ.get("AURA_TEST_ARTIFACTS_ROOT")
    with tempfile.TemporaryDirectory(prefix="yalniz-kurgusal-mcp-",dir=fixture_parent) as directory:
        temp=Path(directory)
        output,app,store=_http_system(temp,decision=AuthorizationDecision.REQUIRE_APPROVAL,binary=blender)
        app.state.http_bearer_token=token
        app.state.kernel.state="running"
        if os.environ.get("AURA_TEST_EXPIRE_FIRST_PORTRAIT_REVIEW") == "1":
            create = store.create
            first = True

            def create_short_first_review(**kwargs):
                nonlocal first
                if first:
                    first = False
                    kwargs["ttl_seconds"] = 0.01
                return create(**kwargs)

            store.create = create_short_first_review

        sample=_source()
        alternate=_source(actor="ipek")
        spawns=[]
        damaged={}
        allowed_jobs={"jale-portre-390", "jale-portre-1280"}

        def audit(event, args):
            if event!="subprocess.Popen" or not isinstance(args[1],(tuple,list)):
                return
            # Core launches its audited Python worker, not Blender directly.
            # The worker then invokes the actual separately configured binary.
            argv=tuple(os.fsdecode(value) for value in args[1])
            if "--blender" not in argv:
                return
            index=argv.index("--blender")
            if index+1<len(argv) and Path(argv[index+1]).resolve()==blender:
                spawns.append("blender-worker")
        sys.addaudithook(audit)

        def inventory():
            packages={}
            for folder in sorted(output.iterdir()):
                if folder.name not in allowed_jobs:
                    continue
                entries={}
                for file in sorted(folder.iterdir()):
                    state=file.stat()
                    entries[file.name]={"bytes":state.st_size, "inode":state.st_ino,
                                        "mtime_ns":str(state.st_mtime_ns), "sha256":hashlib.sha256(file.read_bytes()).hexdigest()}
                packages[folder.name]=entries
            return packages

        @app.get("/api/browser-test/portrait-proof")
        async def proof(principal=Depends(authenticated_principal)):
            assert principal=="local-session"
            return {"story":base64.b64encode(sample.story).decode("ascii"),
                    "portrait":base64.b64encode(sample.portrait).decode("ascii"),
                    "alternate":base64.b64encode(alternate.portrait).decode("ascii"),
                    "outputs":sorted(path.name for path in output.iterdir()), "packages":inventory(),
                    "blender_starts":len(spawns),
                    "pending":[row.approval_id for row in store.list_pending()]}

        @app.post("/api/browser-test/portrait-review-decision")
        async def authorize_fixture(request:Request,principal=Depends(authenticated_principal)):
            # Transport test only: an isolated reviewer is not the requester
            # and this route is never mounted by the shipping application.
            assert principal=="local-session"
            row=await request.json()
            if type(row) is not dict or set(row)!={"approval"} or type(row["approval"]) is not str:
                raise HTTPException(422)
            pending=store.get(row["approval"])
            if pending is None or pending.status is not ApprovalStatus.PENDING:
                raise HTTPException(409)
            store.decide(pending.approval_id,approver_id="independent-fixture-reviewer",
                         expected_version=pending.version,decision=ApprovalStatus.APPROVED)
            return {"approved":True}

        @app.post("/api/browser-test/portrait-package-damage")
        async def tamper_fixture(request:Request,principal=Depends(authenticated_principal)):
            # An explicitly allowlisted fictional file, inside this temporary test run only.
            assert principal=="local-session"
            payload=await request.json()
            if type(payload) is not dict or set(payload)!={"job","damage"} or payload["job"] not in allowed_jobs \
                or type(payload["damage"]) is not bool:
                raise HTTPException(422)
            file=output/payload["job"]/"karakter-jale.glb"
            if not file.is_file() or file.is_symlink() or payload["damage"]==(file in damaged):
                raise HTTPException(409)
            if payload["damage"]:
                stat=file.stat()
                data=file.read_bytes()
                damaged[file]=(data,stat)
                with file.open("ab") as stream:
                    stream.write(b"FICTIONAL-DRIFT")
            else:
                data,stat=damaged.pop(file)
                file.write_bytes(data)
                os.utime(file,ns=(stat.st_atime_ns,stat.st_mtime_ns))
            return {"changed":payload["damage"]}

        async with _serve(app) as base:
            print(base,flush=True)
            await asyncio.Event().wait()


if __name__=="__main__":
    asyncio.run(run())
