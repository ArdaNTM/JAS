"""Separate, explicitly provisioned Local Owner approval application.

NO dynamic plugin import, permission execution, tool registration, token-based
approval shortcut or AURA Core router. Run as a separate owner OS principal
with private pre-provisioned state and a pinned WebAuthn credential.
"""
from __future__ import annotations

import ipaddress
import json
import os
import re
import sqlite3
import tempfile
import time
from pathlib import Path
from typing import Literal
from uuid import UUID

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse, PlainTextResponse, JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from aura_core.enterprise.approval_store import ApprovalStatus, SQLiteApprovalStore
from aura_core.evolution.owner_challenge import MEMORY_EXAMPLE_CAPABILITY, TrustedOwnerPasskeyDecider
from aura_core.evolution.owner_passkey import WebAuthnOwnerAssertion
from aura_core.evolution.owner_receipt import OwnerReceiptIssuer

OWNER_ORIGIN = "http://localhost:8766"


class QuarantineBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    repository: str = Field(min_length=3, max_length=181)


class ChallengeBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    approval_id: str = Field(min_length=1, max_length=128)


class MemoryExampleBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    operation: Literal["save_example", "remove_example"]
    binding: str = Field(pattern=r"^[a-f0-9]{64}$")


class DecisionBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    challenge_id: str = Field(min_length=36, max_length=36)
    credential_id: str = Field(min_length=1, max_length=512)
    client_data_json: str = Field(min_length=1, max_length=8192)
    authenticator_data: str = Field(min_length=1, max_length=4096)
    signature: str = Field(min_length=1, max_length=1024)
    decision: Literal["approved", "denied"]


def create_owner_control_plane(
    *, approvals: SQLiteApprovalStore, decider: TrustedOwnerPasskeyDecider,
    receipt_issuer: OwnerReceiptIssuer | None = None,
    origin: str = OWNER_ORIGIN,
    catalog_db: Path | None = None,
    read_only: bool = False,
) -> FastAPI:
    if origin != OWNER_ORIGIN:
        raise ValueError("Owner service requires pinned localhost:8766 origin")
    if not isinstance(approvals, SQLiteApprovalStore):
        raise TypeError("An explicit approval store is required")
    if read_only:
        if decider is not None or receipt_issuer is not None:
            raise TypeError("Read-only discovery UI cannot accept approval authority")
    elif not isinstance(decider, TrustedOwnerPasskeyDecider):
        raise TypeError("A WebAuthn decider is mandatory for owner decisions")

    app = FastAPI(title="AURA Trusted Owner", docs_url=None, redoc_url=None, openapi_url=None)
    package_root = Path(__file__).resolve().parent

    @app.middleware("http")
    async def boundary(request: Request, call_next):
        # Prevent browser DNS rebinding, cross-site form posts and accidental
        # requests to the owner control plane via the 127.0.0.1 UI origin.
        host = request.headers.get("host", "").lower()
        if host != "localhost:8766":
            # Only the credential-free readiness probe may use an explicit
            # numeric IPv4 Host. Browser/passkey routes remain pinned to the
            # exact "localhost:8766" relying-party origin.
            probe = (request.method in {"GET", "HEAD"}
                     and request.url.path == "/health"
                     and host == "127.0.0.1:8766")
            if not probe:
                return JSONResponse({"detail": "Owner Host mismatch"}, status_code=403)
        # All state-changing operations require exact browser Origin + JSON,
        # not just a bearer token or the ability to reach loopback.
        if request.method not in {"GET", "HEAD"}:
            if request.headers.get("origin") != origin:
                return JSONResponse({"detail": "Owner Origin mismatch"}, status_code=403)
            if request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
                return JSONResponse({"detail": "JSON-only owner request"}, status_code=415)
            if request.headers.get("sec-fetch-site", "same-origin") != "same-origin":
                return JSONResponse({"detail": "Cross-site owner request"}, status_code=403)
        response = await call_next(request)
        response.headers.update({
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "X-Frame-Options": "DENY",
            "Referrer-Policy": "no-referrer",
            "Cross-Origin-Resource-Policy": "same-origin",
            "Content-Security-Policy": (
                "default-src 'none'; script-src 'self'; style-src 'self';"
                " connect-src 'self'; img-src 'none'; form-action 'none';"
                " base-uri 'none'; frame-ancestors 'none'"
            ),
        })
        return response

    @app.get("/", response_class=HTMLResponse)
    def review_page():
        return (package_root / "owner_review.html").read_text(encoding="utf-8")

    @app.get("/app.js")
    def review_script():
        return PlainTextResponse(
            (package_root / "owner_review.js").read_text(encoding="utf-8"),
            media_type="text/javascript",
        )

    @app.get("/app.css")
    def review_style():
        return PlainTextResponse(
            (package_root / "owner_review.css").read_text(encoding="utf-8"),
            media_type="text/css",
        )

    @app.get("/health")
    def loopback_health():
        # No passkeys, pending approvals, or other owner state returned.
        return {"status": "ok", "activation_allowed": False}

    @app.get("/api/owner/health")
    def health():
        return {"status": "review_only", "approval_auth": (
            "not_provisioned" if read_only else "webauthn-es256-uv"),
                "activation_allowed": False, "origin": origin}

    @app.get("/api/owner/pending")
    def pending():
        return {"items": [
            {
                "approval_id": r.approval_id,
                "capability_id": r.capability_id,
                "operation_id": r.operation_id,
                "resource_scope": r.resource_scope,
                "request_fingerprint": r.request_fingerprint,
                "expires_at": r.expires_at,
                "version": r.version,
                "status": r.status.value,
            }
            for r in approvals.list_pending(limit=100)
            if r.principal_id == "local_owner"
            and (
                (r.capability_id == "GovernedSkillActivation"
                 and r.operation_id in {"activate", "rollback", "revoke"})
                or (r.capability_id == "OSWorldVM"
                    and r.operation_id == "GuestAction"
                    and r.resource_scope == "osworld:v2.1:disposable_vm")
            )
        ], "mode": "read_only_until_owner_auth"}

    @app.get("/api/owner/discoveries")
    def discoveries():
        # The Core discovery catalog is untrusted, display-only data.
        # Read in SQLite read-only mode; never use it as an approval store.
        if catalog_db is None:
            return {"items": [], "mode": "untrusted_discovery_review"}
        path = Path(catalog_db)
        if path.is_symlink() or (path.exists() and not path.is_file()):
            raise HTTPException(503, "Discovery catalog path rejected")
        if not path.is_file():
            return {"items": [], "mode": "untrusted_discovery_review"}
        uri = path.resolve().as_uri() + "?mode=ro"
        try:
            with sqlite3.connect(uri, uri=True, timeout=2) as db:
                rows = db.execute(
                    "SELECT repository,url,description,license,capability_hint,"
                    "package_status,package_error,stage_attempts,source_sha256 "
                    "FROM evolution_proposals WHERE status='pending_owner_review' "
                    "ORDER BY created_at DESC LIMIT 50"
                ).fetchall()
        except sqlite3.Error as exc:
            raise HTTPException(503, "Discovery catalog unavailable") from exc
        keys = ("repository", "url", "description", "license", "capability_hint",
                "package_status", "package_error", "stage_attempts", "source_sha256")
        items = []
        for row in rows:
            item = dict(zip(keys, row))
            item["static_verified"] = False
            item["detected_capabilities"] = []
            repository = item["repository"]
            digest = item["source_sha256"]
            parts = repository.split("/") if isinstance(repository, str) else []
            if (item["package_status"] == "READY_FOR_OWNER_REVIEW"
                    and len(parts) == 2
                    and all(re.fullmatch(r"[A-Za-z0-9_.-]{1,100}", part)
                            and part not in (".", "..") and not part.endswith(".")
                            for part in parts)
                    and isinstance(digest, str) and re.fullmatch(r"[0-9a-f]{64}", digest)):
                # Manifest is independent, untrusted, read-only static evidence.
                # This never upgrades a proposal into a passkey approval.
                folder = path.parent.parent / "verified" / repository.replace("/", "__")
                manifest = folder / "aura-capability-manifest.json"
                try:
                    if (not folder.is_symlink() and not manifest.is_symlink()
                            and manifest.is_file() and manifest.stat().st_size <= 16_000):
                        evidence = json.loads(manifest.read_text("utf-8"))
                        if (isinstance(evidence, dict)
                                and evidence.get("repository") == repository
                                and evidence.get("source_sha256") == digest
                                and evidence.get("status") == "READY_FOR_OWNER_REVIEW"
                                and evidence.get("sandbox_attested") is False
                                and evidence.get("owner_approved") is False
                                and evidence.get("activation_performed") is False
                                and evidence.get("execution_allowed") is False):
                            item["static_verified"] = True
                            detected = evidence.get("detected_capabilities", [])
                            if isinstance(detected, list):
                                item["detected_capabilities"] = [
                                    value for value in detected[:25]
                                    if isinstance(value, str)
                                    and re.fullmatch(r"[A-Za-z0-9_. /-]{1,40}", value)
                                ]
                except (OSError, ValueError, TypeError):
                    pass
            items.append(item)
        return {
            "items": items, "mode": "untrusted_discovery_review",
            "owner_approved": False, "execution_allowed": False,
        }

    @app.get("/api/owner/activations")
    def autonomous_activations():
        """Read-only externally stored runtime status, never an authority."""
        if catalog_db is None:
            return {"items": [], "mode": "untrusted_runtime_status"}
        inventory = Path(catalog_db).parent.parent / "active_capabilities.json"
        if (inventory.is_symlink() or (inventory.exists() and not inventory.is_file())):
            raise HTTPException(503, "Runtime inventory path unsafe")
        if not inventory.is_file():
            return {"items": [], "mode": "untrusted_runtime_status"}
        try:
            if inventory.stat().st_size > 200_000:
                raise HTTPException(503, "Runtime inventory exceeds read budget")
            data = json.loads(inventory.read_text("utf-8"))
            if not isinstance(data, dict) or not isinstance(data.get("active"), list):
                raise HTTPException(503, "Runtime inventory invalid")
            rows = []
            for entry in data["active"][:100]:
                if not isinstance(entry, dict):
                    continue
                repository = entry.get("repository")
                status = entry.get("status")
                if (not isinstance(repository, str)
                        or not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repository)
                        or status not in {"ACTIVE", "QUARANTINED"}):
                    continue
                capabilities = entry.get("capabilities", [])
                if not isinstance(capabilities, list):
                    capabilities = []
                rows.append({
                    "repository": repository,
                    "status": status,
                    "category": str(entry.get("category", ""))[:40],
                    "capabilities": [
                        x for x in capabilities[:16]
                        if isinstance(x, str) and re.fullmatch(r"[A-Za-z0-9_.-]{1,100}", x)
                    ],
                    "proof_present": isinstance(entry.get("tool_attestation_sha256"), dict),
                    "owner_revoke": "protected_owner_cli",
                })
            # Show independent attestor failures even before Core has registered
            # an active_capabilities row. These are *untrusted diagnostic data*.
            verified = inventory.parent / "verified"
            if verified.is_dir() and not verified.is_symlink():
                existing = {item["repository"] for item in rows}
                for package in sorted(verified.iterdir())[:100]:
                    if (not package.is_dir() or package.is_symlink()
                            or not re.fullmatch(r"[A-Za-z0-9_.-]+__[A-Za-z0-9_.-]+", package.name)):
                        continue
                    document = package / "local-windows-quarantined.json"
                    if (document.is_symlink() or not document.is_file()
                            or document.stat().st_size > 2048):
                        continue
                    data = json.loads(document.read_text("utf-8"))
                    if not isinstance(data, dict) or data.get("status") not in {"QUARANTINED", "RETRYING"}:
                        continue
                    repository = package.name.replace("__", "/")
                    # Informational only: never use these fields to grant access.
                    clean = lambda field: "".join(
                        char for char in str(data.get(field, "")) if 32 <= ord(char) <= 126
                    )[:240]
                    failure = {
                        "reason_code": clean("reason_code"),
                        "detail": clean("detail"),
                        "stderr_tail": clean("stderr_tail"),
                    }
                    if repository in existing:
                        for row in rows:
                            if row["repository"] == repository and row["status"] == "QUARANTINED":
                                row.update(failure)
                    else:
                        rows.append({
                            "repository": repository, "status": "QUARANTINED",
                            "category": "", "capabilities": [], "proof_present": False,
                            "owner_revoke": "protected_owner_cli", **failure,
                        })
            return {"items": rows[:100], "mode": "untrusted_runtime_status",
                    "trusted_by_this_endpoint": False}
        except (OSError, ValueError, TypeError, UnicodeError):
            raise HTTPException(503, "Runtime inventory unavailable")

    @app.post("/api/owner/activations/quarantine")
    def quarantine_untrusted_external(body: QuarantineBody):
        """Denial-only local override: never creates permissions or Owner receipts.

        Explicit user gesture on the pinned localhost Origin. Only changes an
        existing ACTIVE row to REVOKED; cannot add or approve a package.
        The Core provider guard validates this inventory on every MCP call.
        """
        if catalog_db is None:
            raise HTTPException(503, "External runtime inventory unavailable")
        repository = body.repository
        if (not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repository)
                or ".." in repository.split("/")):
            raise HTTPException(422, "Invalid package identity")
        inventory = Path(catalog_db).parent.parent / "active_capabilities.json"
        try:
            if (inventory.is_symlink() or not inventory.is_file()
                    or inventory.stat().st_size > 200_000):
                raise HTTPException(503, "Runtime inventory path unsafe")
            data = json.loads(inventory.read_text("utf-8"))
            if (not isinstance(data, dict)
                    or data.get("schema") != "aura.external-capabilities.v1"
                    or not isinstance(data.get("active"), list)
                    or len(data["active"]) > 250):
                raise HTTPException(503, "Runtime inventory invalid")
            records = data["active"]
            targets = [
                row for row in records if isinstance(row, dict)
                and row.get("repository") == repository
                and row.get("status") == "ACTIVE"
            ]
            if len(targets) != 1:
                raise HTTPException(409, "Only an existing active package can be revoked")
            # A quarantine button is a denial; no new grant, delegation or
            # trusted Owner state is ever created by this unprivileged service.
            targets[0]["status"] = "REVOKED"
            targets[0]["time"] = int(time.time())
            targets[0]["reason_code"] = "LOCAL_OWNER_QUARANTINE"
            fd, temporary = tempfile.mkstemp(prefix=".owner-revoke-", dir=inventory.parent)
            try:
                with os.fdopen(fd, "w", encoding="utf-8") as stream:
                    json.dump(data, stream, sort_keys=True)
                    stream.flush()
                    os.fsync(stream.fileno())
                os.replace(temporary, inventory)
            finally:
                if os.path.exists(temporary):
                    os.unlink(temporary)
            return {
                "repository": repository, "status": "REVOKED",
                "activation_performed": False, "authorization_granted": False,
            }
        except (OSError, ValueError, TypeError, UnicodeError):
            raise HTTPException(503, "Runtime quarantine could not be recorded")


    @app.get("/api/owner/preflights")
    def sandbox_preflights():
        """Untrusted external observations, never an attestation or activation."""
        if catalog_db is None:
            return {"items": [], "mode": "untrusted_preflight"}
        audit = Path(catalog_db).parent.parent / "logs" / "autonomous-preflight.jsonl"
        if audit.is_symlink() or (audit.exists() and not audit.is_file()):
            raise HTTPException(503, "Sandbox preflight journal unsafe")
        if not audit.exists():
            return {"items": [], "mode": "untrusted_preflight"}
        try:
            if audit.stat().st_size > 220_000:
                raise HTTPException(503, "Sandbox preflight journal over budget")
            records = []
            for line in audit.read_text("utf-8").splitlines()[-30:]:
                if len(line) > 2048:
                    continue
                data = json.loads(line)
                if not isinstance(data, dict):
                    continue
                name = data.get("repository")
                status = data.get("status")
                if (not isinstance(name, str)
                        or not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", name)
                        or status not in {"QUARANTINED", "PREPARED_UNATTESTED"}):
                    continue
                records.append({
                    "repository": name, "status": status,
                    "reason_code": str(data.get("reason_code", ""))[:48],
                    "sandbox_attested": False,
                    "activation_performed": False,
                })
            return {"items": records, "mode": "untrusted_preflight",
                    "activation_performed": False}
        except (OSError, ValueError, TypeError, UnicodeError):
            raise HTTPException(503, "Sandbox preflight journal unavailable")

    @app.get("/api/owner/memory-example")
    def memory_example_status():
        if read_only or not decider.memory_example_enabled:
            return {"enabled": False}
        return {"enabled": True, **decider.memory_example_status()}

    @app.post("/api/owner/memory-example/stage")
    def stage_memory_example(body: MemoryExampleBody):
        if read_only or not decider.memory_example_enabled:
            raise HTTPException(404, "Owner memory example is disabled")
        try:
            return decider.stage_memory_example(body.operation, body.binding)
        except (PermissionError, ValueError, RuntimeError) as exc:
            raise HTTPException(409, "Example state changed; review again") from exc

    @app.post("/api/owner/challenge")
    def challenge(body: ChallengeBody):
        if read_only:
            raise HTTPException(503, "Owner passkey service is not provisioned")
        try:
            UUID(body.approval_id)
            return decider.issue(body.approval_id)
        except (PermissionError, ValueError, KeyError) as exc:
            raise HTTPException(status_code=409, detail="Owner approval is unavailable or stale") from exc

    @app.post("/api/owner/decision")
    def decide(body: DecisionBody):
        if read_only:
            raise HTTPException(503, "Owner passkey service is not provisioned")
        try:
            UUID(body.challenge_id)
            assertion = WebAuthnOwnerAssertion(
                credential_id=body.credential_id, client_data_json=body.client_data_json,
                authenticator_data=body.authenticator_data, signature=body.signature,
            )
            updated = decider.decide(
                challenge_id=body.challenge_id, assertion=assertion,
                decision=ApprovalStatus(body.decision),
            )
        except (PermissionError, ValueError, KeyError, RuntimeError) as exc:
            raise HTTPException(status_code=409, detail="Owner assertion rejected or approval changed") from exc
        except sqlite3.Error as exc:
            raise HTTPException(status_code=503, detail="Owner storage unavailable") from exc
        # The independent owner service issues an unforgeable, short-lived
        # handoff only after a server-verified passkey decision. The client
        # transports it explicitly; this endpoint NEVER executes an MCP tool.
        receipt = None
        if (updated.status is ApprovalStatus.APPROVED
                and updated.capability_id == "GovernedSkillActivation"
                and receipt_issuer is not None):
            receipt = receipt_issuer.issue(updated)
        return {
            "approval_id": updated.approval_id, "status": updated.status.value,
            "version": updated.version,
            "signed_owner_receipt": receipt,
            "memory_example_changed": (updated.capability_id == MEMORY_EXAMPLE_CAPABILITY
                                       and updated.status is ApprovalStatus.CONSUMED),
            "activation_performed": False, "tool_executed": False,
        }

    return app
