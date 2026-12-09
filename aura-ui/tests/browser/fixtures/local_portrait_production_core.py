"""Private loopback fixture for a real permissioned Blender job, never user data."""
from __future__ import annotations

import asyncio
import base64
import os
from pathlib import Path
import tempfile

from fastapi import Depends, HTTPException, Request

from aura_core.security.http_auth import authenticated_principal
from test_live_voice_warmup import _serve
from test_local_portrait_production_mcp import ApprovalStatus, AuthorizationDecision, _http_system, _source


async def run():
    token=os.environ["AURA_API_BEARER_TOKEN"]
    assert token.startswith("synthetic-browser-") and len(token)>=32
    blender=Path(os.environ["AURA_TEST_BLENDER"]).resolve(strict=True)
    with tempfile.TemporaryDirectory(prefix="yalniz-kurgusal-mcp-") as directory:
        temp=Path(directory)
        output,app,store=_http_system(temp,decision=AuthorizationDecision.REQUIRE_APPROVAL,binary=blender)
        app.state.http_bearer_token=token
        app.state.kernel.state="running"
        sample=_source()

        @app.get("/api/browser-test/portrait-proof")
        async def proof(principal=Depends(authenticated_principal)):
            assert principal=="local-session"
            return {"story":base64.b64encode(sample.story).decode("ascii"),
                    "portrait":base64.b64encode(sample.portrait).decode("ascii"),
                    "outputs":sorted(path.name for path in output.iterdir()),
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

        async with _serve(app) as base:
            print(base,flush=True)
            await asyncio.Event().wait()


if __name__=="__main__":
    asyncio.run(run())
