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
_MAX_REVIEW_ROWS = 32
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


@dataclass(frozen=True, slots=True)
class ReleaseFeedEntry:
    topic: str
    repository: str
    tag: str
    published_at: str
    source_url: str
    untrusted: bool = True


@dataclass(frozen=True, slots=True)
class ResearchObservation:
    job: ResearchJob
    disposition: str | None
    release: ReleaseFeedEntry | None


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

        with self._transaction() as db:
            db.execute("""
                CREATE TABLE IF NOT EXISTS public_research_latest_release (
                    owner TEXT NOT NULL, topic TEXT NOT NULL, repository TEXT NOT NULL,
                    tag TEXT NOT NULL, published_at TEXT NOT NULL, source_url TEXT NOT NULL,
                    PRIMARY KEY(owner, topic)
                )
            """)
            db.execute("""
                CREATE TABLE IF NOT EXISTS public_research_observations (
                    job_id TEXT PRIMARY KEY
                        REFERENCES public_research_jobs(job_id) ON DELETE CASCADE,
                    disposition TEXT NOT NULL CHECK(disposition IN ('new','unchanged','stale')),
                    repository TEXT NOT NULL, tag TEXT NOT NULL,
                    published_at TEXT NOT NULL, source_url TEXT NOT NULL
                )
            """)

    @contextmanager
    def _transaction(self) -> Iterator[sqlite3.Connection]:
        with closing(sqlite3.connect(self._path, isolation_level=None, timeout=5)) as db:
            db.row_factory = sqlite3.Row
            db.execute("PRAGMA foreign_keys = ON")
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


    def latest_release(self, principal_id: str, topic: str) -> ReleaseFeedEntry | None:
        owner = self._owner(principal_id)
        if type(topic) is not str or topic not in PUBLIC_RESEARCH_QUERIES:
            raise ValueError("Expected an allowlisted research topic")
        with self._transaction() as db:
            row = db.execute("""
                SELECT topic, repository, tag, published_at, source_url
                FROM public_research_latest_release WHERE owner=? AND topic=?
            """, (owner, topic)).fetchone()
            return ReleaseFeedEntry(*row) if row is not None else None

    def recent_observations(
        self, principal_id: str, *, limit: int = _MAX_REVIEW_ROWS,
    ) -> tuple[ResearchObservation, ...]:
        """Read a bounded review view without mutating jobs or dispatching work."""
        owner = self._owner(principal_id)
        if type(limit) is not int or not 1 <= limit <= _MAX_REVIEW_ROWS:
            raise ValueError("Invalid public research review limit")
        now = self._time().timestamp()
        uri = self._path.as_uri() + "?mode=ro"
        with closing(sqlite3.connect(uri, uri=True, timeout=5)) as db:
            db.row_factory = sqlite3.Row
            rows = db.execute("""
                SELECT job.job_id, job.topic, job.daily_key,
                    CASE WHEN job.state='running' AND job.lease_until<=?
                         THEN 'interrupted' ELSE job.state END AS state,
                    obs.disposition, obs.repository, obs.tag, obs.published_at, obs.source_url
                FROM public_research_jobs AS job
                LEFT JOIN public_research_observations AS obs USING (job_id)
                WHERE job.owner=?
                ORDER BY job.updated_at DESC, job.rowid DESC LIMIT ?
            """, (now, owner, limit)).fetchall()
        return tuple(ResearchObservation(
            self._job(row), row["disposition"],
            ReleaseFeedEntry(row["topic"], row["repository"], row["tag"],
                             row["published_at"], row["source_url"])
            if row["disposition"] is not None else None,
        ) for row in rows)

    def finish_with_release(
        self, principal_id: str, claim: ResearchClaim, entry: ReleaseFeedEntry,
    ) -> str | None:
        """Atomically finish a lease and advance the validated source feed."""
        owner = self._owner(principal_id)
        if type(entry) is not ReleaseFeedEntry or entry.topic != claim.job.topic:
            raise ValueError("Release does not match claimed topic")
        # Validate this boundary too, so another internal caller cannot persist
        # arbitrary source locations or turn external metadata into authority.
        import json
        from aura_core.evolution.public_release_metadata import parse_release_metadata

        if (type(entry.tag) is not str or len(entry.tag) > 80
                or type(entry.published_at) is not str or len(entry.published_at) != 20
                or type(entry.repository) is not str or type(entry.source_url) is not str):
            raise ValueError("Invalid release feed entry")
        expected = parse_release_metadata(entry.topic, json.dumps({
            "draft": False, "prerelease": False,
            "tag_name": entry.tag, "published_at": entry.published_at,
        }).encode("utf-8"))
        if (entry.repository != expected["repository"] or entry.source_url != expected["source_url"]
                or entry.untrusted is not True):
            raise ValueError("Invalid release feed entry")

        now = self._time().timestamp()
        with self._transaction() as db:
            self._expire(db, owner, now)
            if db.execute("""
                UPDATE public_research_jobs SET state='succeeded', updated_at=?,
                    lease_token=NULL, lease_until=NULL
                WHERE owner=? AND job_id=? AND topic=? AND state='running' AND lease_token=?
            """, (now, owner, claim.job.job_id, entry.topic, claim.lease_token)).rowcount != 1:
                return None

            current = db.execute("""
                SELECT tag, published_at FROM public_research_latest_release
                WHERE owner=? AND topic=?
            """, (owner, entry.topic)).fetchone()
            disposition = "new"
            if current is not None:
                if (entry.tag, entry.published_at) == tuple(current):
                    disposition = "unchanged"
                # An older or conflicting same-time response must not roll
                # the durable source feed backward.
                elif entry.published_at <= current["published_at"]:
                    disposition = "stale"

            if disposition == "new":
                db.execute("""
                    INSERT INTO public_research_latest_release
                        (owner, topic, repository, tag, published_at, source_url)
                    VALUES (?, ?, ?, ?, ?, ?)
                    ON CONFLICT(owner, topic) DO UPDATE SET repository=excluded.repository,
                        tag=excluded.tag, published_at=excluded.published_at, source_url=excluded.source_url
                """, (owner, entry.topic, entry.repository, entry.tag, entry.published_at, entry.source_url))
            db.execute("""
                INSERT INTO public_research_observations
                    (job_id, disposition, repository, tag, published_at, source_url)
                VALUES (?, ?, ?, ?, ?, ?)
            """, (claim.job.job_id, disposition, entry.repository, entry.tag, entry.published_at, entry.source_url))
            return disposition
