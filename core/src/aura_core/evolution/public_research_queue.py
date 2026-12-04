"""Owner-scoped ledger for bounded public research, not a scheduler or executor.

The composition layer must authenticate and authorize the principal before
passing it here. Only reviewed topic keys are admitted; a future runner must
still dispatch the fixed query through the existing authorized search tool.
"""
from __future__ import annotations

import sqlite3
from collections.abc import Callable, Iterator
from contextlib import contextmanager, closing
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import MappingProxyType
from uuid import uuid4

PUBLIC_RESEARCH_QUERIES = MappingProxyType({
    "local-ai": "recent open-source local AI releases official release notes",
    "local-voice": "recent open-source offline speech recognition release notes",
    "local-graphics": "recent open-source local 3D rendering release notes",
})
_MAX_ACTIVE = 8
_MAX_HISTORY = 128
_LEASE = timedelta(minutes=5)
_TERMINAL = ("succeeded", "failed", "cancelled", "interrupted")


@dataclass(frozen=True, slots=True)
class ResearchJob:
    job_id: str
    topic: str
    state: str
    daily_key: str | None


@dataclass(frozen=True, slots=True)
class ResearchClaim:
    job: ResearchJob
    lease_token: str


class PublicResearchQueue:
    def __init__(
        self, database_path: Path, *, now: Callable[[], datetime] = lambda: datetime.now(UTC),
    ) -> None:
        # Provisioning owns the database path and permissions. Do not select
        # a directory from a request, result, topic, or provider response.
        if not isinstance(database_path, Path) or not database_path.is_absolute():
            raise ValueError("An absolute app-managed queue database path is required")
        self._path = database_path
        self._now = now
        with self._transaction() as db:
            db.execute("""
                CREATE TABLE IF NOT EXISTS public_research_jobs (
                    job_id TEXT PRIMARY KEY, owner TEXT NOT NULL, topic TEXT NOT NULL,
                    state TEXT NOT NULL CHECK(state IN
                        ('queued','running','succeeded','failed','cancelled','interrupted')),
                    daily_key TEXT, created_at REAL NOT NULL, updated_at REAL NOT NULL,
                    lease_token TEXT, lease_until REAL, UNIQUE(owner, daily_key)
                )
            """)

    @contextmanager
    def _transaction(self) -> Iterator[sqlite3.Connection]:
        with closing(sqlite3.connect(self._path, isolation_level=None, timeout=5)) as db:
            db.row_factory = sqlite3.Row
            db.execute("BEGIN IMMEDIATE")
            try:
                yield db
                db.commit()
            except BaseException:
                db.rollback()
                raise

    @staticmethod
    def _owner(principal_id: str) -> str:
        if type(principal_id) is not str or principal_id != "local_owner":
            raise PermissionError("Public research queue requires the authenticated Local Owner")
        return principal_id

    def _time(self) -> datetime:
        now = self._now()
        if now.tzinfo is None or now.utcoffset() is None:
            raise ValueError("Queue clock must be timezone aware")
        return now.astimezone(UTC)

    @staticmethod
    def _job(row: sqlite3.Row) -> ResearchJob:
        return ResearchJob(row["job_id"], row["topic"], row["state"], row["daily_key"])

    @staticmethod
    def _expire(db: sqlite3.Connection, owner: str, now: float) -> None:
        # Never silently replay an interrupted worker's operation.
        db.execute("""
            UPDATE public_research_jobs SET state='interrupted', updated_at=?,
                lease_token=NULL, lease_until=NULL
            WHERE owner=? AND state='running' AND lease_until<=?
        """, (now, owner, now))

    def enqueue(self, principal_id: str, topic: str, *, daily: bool = False) -> ResearchJob:
        owner = self._owner(principal_id)
        if type(topic) is not str or topic not in PUBLIC_RESEARCH_QUERIES or type(daily) is not bool:
            raise ValueError("Expected an allowlisted research topic")
        now = self._time()
        today = now.date().isoformat()
        daily_key = today if daily else None
        with self._transaction() as db:
            self._expire(db, owner, now.timestamp())
            if daily_key is not None:
                existing = db.execute(
                    "SELECT * FROM public_research_jobs WHERE owner=? AND daily_key=?",
                    (owner, daily_key),
                ).fetchone()
                if existing is not None:
                    if existing["topic"] != topic:
                        raise ValueError("A different daily research topic was already recorded")
                    return self._job(existing)
            total, active = db.execute("""
                SELECT COUNT(*), COUNT(CASE WHEN state IN ('queued','running') THEN 1 END)
                FROM public_research_jobs WHERE owner=?
            """, (owner,)).fetchone()
            if active >= _MAX_ACTIVE:
                raise OverflowError("Public research queue is full")
            if total >= _MAX_HISTORY:
                # Preserve today's idempotency record, active work and newest history.
                placeholders = ",".join("?" for _ in _TERMINAL)
                deleted = db.execute(f"""
                    DELETE FROM public_research_jobs WHERE job_id=(
                        SELECT job_id FROM public_research_jobs WHERE owner=?
                          AND state IN ({placeholders}) AND (daily_key IS NULL OR daily_key<?)
                        ORDER BY updated_at, job_id LIMIT 1
                    )
                """, (owner, *_TERMINAL, today))
                if deleted.rowcount != 1:
                    raise OverflowError("Public research history is full")
            job_id = uuid4().hex
            db.execute("""
                INSERT INTO public_research_jobs
                    (job_id, owner, topic, state, daily_key, created_at, updated_at)
                VALUES (?, ?, ?, 'queued', ?, ?, ?)
            """, (job_id, owner, topic, daily_key, now.timestamp(), now.timestamp()))
            return ResearchJob(job_id, topic, "queued", daily_key)

    def get(self, principal_id: str, job_id: str) -> ResearchJob | None:
        owner = self._owner(principal_id)
        now = self._time().timestamp()
        with self._transaction() as db:
            self._expire(db, owner, now)
            row = db.execute(
                "SELECT * FROM public_research_jobs WHERE owner=? AND job_id=?",
                (owner, job_id),
            ).fetchone()
            return self._job(row) if row is not None else None

    def claim(self, principal_id: str) -> ResearchClaim | None:
        owner = self._owner(principal_id)
        now = self._time()
        with self._transaction() as db:
            self._expire(db, owner, now.timestamp())
            row = db.execute("""
                SELECT * FROM public_research_jobs
                WHERE owner=? AND state='queued' AND NOT EXISTS (
                    SELECT 1 FROM public_research_jobs WHERE owner=? AND state='running'
                )
                ORDER BY created_at, rowid LIMIT 1
            """, (owner, owner)).fetchone()
            if row is None:
                return None
            token = uuid4().hex
            db.execute("""
                UPDATE public_research_jobs SET state='running', lease_token=?, lease_until=?,
                    updated_at=? WHERE owner=? AND job_id=?
            """, (token, (now + _LEASE).timestamp(), now.timestamp(), owner, row["job_id"]))
            return ResearchClaim(ResearchJob(row["job_id"], row["topic"], "running", row["daily_key"]), token)

    def finish(self, principal_id: str, claim: ResearchClaim, *, succeeded: bool) -> bool:
        owner = self._owner(principal_id)
        if type(succeeded) is not bool:
            raise ValueError("Expected success status")
        now = self._time().timestamp()
        with self._transaction() as db:
            self._expire(db, owner, now)
            return db.execute("""
                UPDATE public_research_jobs SET state=?, lease_token=NULL, lease_until=NULL,
                    updated_at=? WHERE owner=? AND job_id=? AND state='running' AND lease_token=?
            """, ("succeeded" if succeeded else "failed", now, owner, claim.job.job_id, claim.lease_token)).rowcount == 1

    def cancel(self, principal_id: str, job_id: str) -> bool:
        owner = self._owner(principal_id)
        now = self._time().timestamp()
        with self._transaction() as db:
            self._expire(db, owner, now)
            # A future runner must independently implement cooperative cancellation.
            return db.execute("""
                UPDATE public_research_jobs SET state='cancelled', lease_token=NULL, lease_until=NULL,
                    updated_at=? WHERE owner=? AND job_id=? AND state IN ('queued','running')
            """, (now, owner, job_id)).rowcount == 1
