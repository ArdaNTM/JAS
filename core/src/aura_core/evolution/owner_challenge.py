"""Trusted owner-control-plane WebAuthn challenge and approval lifecycle.

This is a server-side *library*, not a route exposed by AURA Core. A separate
authenticated, owner-protected service must exclusively own its database,
passkey credential, approval store and allowed origin. AURA's bearer token is
not a substitute for physical owner identity.
"""
from __future__ import annotations

import base64
import hashlib
import json
from datetime import datetime, timezone
import os
from pathlib import Path
import secrets
import sqlite3
import threading
import time
from typing import Any
from uuid import uuid4

from aura_core.enterprise.approval_store import (
    ApprovalStatus, SQLiteApprovalStore,
)
from aura_core.evolution.owner_passkey import OwnerPasskeyVerifier, WebAuthnOwnerAssertion


MEMORY_EXAMPLE_CAPABILITY = "OwnerMemoryExample"
_MEMORY_EXAMPLE = "AURA örnek notu: Kaynak bağlantılı taslaklar, Owner onayı olmadan hafızaya yazılmaz."


class TrustedOwnerPasskeyDecider:
    """Persistent one-shot challenge + counter; approve only after valid UV proof."""

    def __init__(
        self, *, database_path: str | Path,
        owner_verifier: OwnerPasskeyVerifier,
        approvals: SQLiteApprovalStore,
        policy_digest: str,
        credential_id: str,
        ttl_seconds: int = 90,
        enable_memory_example: bool = False,
    ) -> None:
        path = Path(database_path)
        if not path.is_absolute() or not path.is_file() or path.is_symlink():
            raise ValueError("Pre-provisioned absolute trusted challenge DB required")
        if path.resolve().is_relative_to(Path(__file__).resolve().parents[4]):
            raise PermissionError("Owner approval DB must live outside AURA checkout")
        if os.name == "posix" and path.stat().st_mode & 0o077:
            raise PermissionError("Challenge store must be owner-only")
        if not isinstance(owner_verifier, OwnerPasskeyVerifier) or not isinstance(approvals, SQLiteApprovalStore):
            raise ValueError("Trusted owner verifier and store required")
        if not isinstance(policy_digest, str) or len(policy_digest) != 64 or any(c not in "0123456789abcdef" for c in policy_digest):
            raise ValueError("Pinned local owner policy digest required")
        if not isinstance(credential_id, str) or len(credential_id) > 512:
            raise ValueError("Credential identity required")
        if type(ttl_seconds) is not int or not 10 <= ttl_seconds <= 120:
            raise ValueError("Challenge expiry must be 10..120 seconds")
        self._auth = owner_verifier
        self._approvals = approvals
        self._policy = policy_digest
        self._credential_id = credential_id
        self._ttl = ttl_seconds
        self._db = sqlite3.connect(str(path), isolation_level=None, timeout=5, check_same_thread=False)
        self._db.execute("PRAGMA busy_timeout=5000")
        self._db.execute("PRAGMA journal_mode=DELETE")
        self._db.execute("PRAGMA synchronous=FULL")
        self._db.execute("""
            CREATE TABLE IF NOT EXISTS owner_passkey_challenges (
                challenge_id TEXT PRIMARY KEY,
                approval_id TEXT NOT NULL,
                approval_version INTEGER NOT NULL,
                fingerprint TEXT NOT NULL,
                challenge BLOB NOT NULL,
                expires_at INTEGER NOT NULL,
                used INTEGER NOT NULL DEFAULT 0
            )
        """)
        self._db.execute("""
            CREATE TABLE IF NOT EXISTS owner_passkey_state (
                slot TEXT PRIMARY KEY CHECK(slot='owner'),
                sign_count INTEGER NOT NULL CHECK(sign_count >= 0)
            )
        """)
        self._db.execute("INSERT OR IGNORE INTO owner_passkey_state(slot, sign_count) VALUES ('owner', 0)")
        self._lock = threading.RLock()
        self.memory_example_enabled = enable_memory_example is True
        if self.memory_example_enabled:
            self._db.execute("""CREATE TABLE IF NOT EXISTS owner_memory_example (
                slot TEXT PRIMARY KEY CHECK(slot = 'example'),
                revision INTEGER NOT NULL CHECK(revision >= 0),
                note TEXT, pending_id TEXT
            )""")
            self._db.execute("INSERT OR IGNORE INTO owner_memory_example VALUES ('example', 0, NULL, NULL)")

    def close(self) -> None:
        with self._lock:
            self._db.close()

    def __enter__(self) -> "TrustedOwnerPasskeyDecider":
        return self

    def __exit__(self, exc: Any, val: Any, tb: Any) -> None:
        self.close()

    @staticmethod
    def _memory_binding(revision: int, operation: str, example: str) -> str:
        data = json.dumps([revision, operation, example], ensure_ascii=False)
        return hashlib.sha256(b"AURA:OWNER-MEMORY-EXAMPLE:v1\n" + data.encode("utf-8")).hexdigest()

    def _memory_row(self):
        if not self.memory_example_enabled:
            raise PermissionError("Owner memory example is disabled")
        return self._db.execute(
            "SELECT revision, note, pending_id FROM owner_memory_example WHERE slot='example'",
        ).fetchone()

    def _matches_memory(self, record, row) -> bool:
        revision, note, pending = row
        operation = "save_example" if note is None else "remove_example"
        digest = self._memory_binding(revision, operation, _MEMORY_EXAMPLE if note is None else note)
        return (record.approval_id == pending
                and record.capability_id == MEMORY_EXAMPLE_CAPABILITY
                and record.operation_id == operation
                and record.principal_id == "local_owner"
                and record.policy_digest == self._policy
                and record.resource_scope == "evolution:memory-example:" + digest
                and record.request_fingerprint == digest)

    def memory_example_status(self) -> dict[str, object]:
        with self._lock:
            revision, note, _ = self._memory_row()
            operation = "save_example" if note is None else "remove_example"
            example = _MEMORY_EXAMPLE if note is None else note
            return {"saved": note is not None, "example": example, "operation": operation,
                    "binding": self._memory_binding(revision, operation, example)}

    def stage_memory_example(self, operation: str, binding: str) -> dict[str, object]:
        with self._lock:
            row = self._memory_row()
            revision, note, pending = row
            if operation != ("save_example" if note is None else "remove_example"):
                raise PermissionError("Example state changed; review again")
            digest = self._memory_binding(revision, operation, _MEMORY_EXAMPLE if note is None else note)
            if binding != digest:
                raise PermissionError("Example no longer matches reviewed content")
            previous = self._approvals.get(pending) if pending else None
            if (previous is not None and previous.status is ApprovalStatus.PENDING
                    and datetime.now(timezone.utc) < datetime.fromisoformat(previous.expires_at)
                    and self._matches_memory(previous, row)):
                current = previous
            else:
                current = self._approvals.create(
                    principal_id="local_owner", capability_id=MEMORY_EXAMPLE_CAPABILITY,
                    operation_id=operation, resource_scope="evolution:memory-example:" + digest,
                    request_fingerprint=digest, policy_digest=self._policy, ttl_seconds=180,
                )
                self._db.execute(
                    "UPDATE owner_memory_example SET pending_id=? WHERE slot='example'",
                    (current.approval_id,),
                )
            return {"approval_id": current.approval_id}

    def _apply_approved_memory_example(self, updated):
        with self._lock:
            self._db.execute("BEGIN IMMEDIATE")
            try:
                row = self._memory_row()
                if not self._matches_memory(updated, row):
                    raise PermissionError("Example changed after approval")
                # Consume the exact approval first. If the example database
                # write fails, never reuse that proof; require a fresh review.
                consumed = self._approvals.consume(
                    updated.approval_id, expected_version=updated.version,
                    principal_id="local_owner", capability_id=MEMORY_EXAMPLE_CAPABILITY,
                    operation_id=updated.operation_id, resource_scope=updated.resource_scope,
                    request_fingerprint=updated.request_fingerprint, policy_digest=self._policy,
                )
                note = _MEMORY_EXAMPLE if updated.operation_id == "save_example" else None
                self._db.execute(
                    "UPDATE owner_memory_example SET note=?, revision=revision+1, pending_id=NULL "
                    "WHERE slot='example'", (note,),
                )
                self._db.execute("COMMIT")
            except BaseException:
                if self._db.in_transaction:
                    self._db.execute("ROLLBACK")
                raise
            return consumed

    def _record(self, approval_id: str):
        record = self._approvals.get(approval_id)
        if record is None or record.status is not ApprovalStatus.PENDING:
            raise PermissionError("Owner request is not pending")
        governed = (
            record.capability_id == "GovernedSkillActivation"
            and record.operation_id in {"activate", "rollback", "revoke"}
            and record.resource_scope == "evolution:skill:" + record.request_fingerprint
        )
        # OSWorld VM requests are separately fingerprint-bound by MCPGateway
        # (principal, capability, operation, scope, action payload and policy).
        # The same native WebAuthn challenge still requires exact policy digest.
        vm = (
            record.capability_id == "OSWorldVM"
            and record.operation_id == "GuestAction"
            and record.resource_scope == "osworld:v2.1:disposable_vm"
        )
        memory_example = (record.capability_id == MEMORY_EXAMPLE_CAPABILITY
                          and self.memory_example_enabled
                          and self._matches_memory(record, self._memory_row()))
        if (record.principal_id != "local_owner"
                or record.policy_digest != self._policy or not (governed or vm or memory_example)):
            raise PermissionError("Not an eligible owner-governed pending approval")
        return record

    def issue(self, approval_id: str) -> dict[str, object]:
        if not isinstance(approval_id, str) or not 1 <= len(approval_id) <= 128:
            raise ValueError("Approval identifier invalid")
        challenge = secrets.token_bytes(32)
        challenge_id = str(uuid4())
        expires = int(time.time()) + self._ttl
        with self._lock:
            record = self._record(approval_id)
            self._db.execute(
                "INSERT INTO owner_passkey_challenges "
                "(challenge_id, approval_id, approval_version, fingerprint, challenge, expires_at) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                (challenge_id, approval_id, record.version, record.request_fingerprint, challenge, expires),
            )
        return {
            "challenge_id": challenge_id,
            "challenge": base64.urlsafe_b64encode(challenge).decode().rstrip("="),
            "credential_id": self._credential_id,
            "rp_id": "localhost",
            "user_verification": "required",
            "timeout_ms": self._ttl * 1000,
            "expires_at": expires,
        }

    def decide(self, *, challenge_id: str, assertion: WebAuthnOwnerAssertion,
               decision: ApprovalStatus = ApprovalStatus.APPROVED):
        if decision not in {ApprovalStatus.APPROVED, ApprovalStatus.DENIED}:
            raise ValueError("Only approved/denied owner decisions supported")
        with self._lock:
            self._db.execute("BEGIN IMMEDIATE")
            try:
                row = self._db.execute(
                    "SELECT approval_id, approval_version, fingerprint, challenge, expires_at, used "
                    "FROM owner_passkey_challenges WHERE challenge_id=?",
                    (challenge_id,),
                ).fetchone()
                if row is None or row[5] != 0 or int(time.time()) >= row[4]:
                    raise PermissionError("Owner challenge expired, consumed or unknown")
                record = self._record(row[0])
                if record.version != row[1] or record.request_fingerprint != row[2]:
                    raise PermissionError("Approval changed after challenge issuance")
                count = self._db.execute(
                    "SELECT sign_count FROM owner_passkey_state WHERE slot='owner'",
                ).fetchone()[0]
                new_count = self._auth.verify(
                    assertion, expected_challenge=row[3], previous_counter=count,
                )
                self._db.execute(
                    "UPDATE owner_passkey_challenges SET used=1 WHERE challenge_id=? AND used=0",
                    (challenge_id,),
                )
                self._db.execute("UPDATE owner_passkey_state SET sign_count=? WHERE slot='owner'",
                                 (new_count,))
                self._db.execute("COMMIT")
            except BaseException:
                self._db.execute("ROLLBACK")
                raise
        # Challenge is now durable/consumed. If approval-store decision fails,
        # the owner can issue a NEW challenge. Never restore used proof.
        updated = self._approvals.decide(
            row[0], expected_version=row[1], approver_id="human:local-owner",
            decision=decision,
        )

        if (updated.capability_id == MEMORY_EXAMPLE_CAPABILITY
                and updated.status is ApprovalStatus.APPROVED):
            return self._apply_approved_memory_example(updated)
        return updated
