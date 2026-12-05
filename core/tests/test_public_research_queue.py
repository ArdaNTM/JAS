from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import UTC, datetime, timedelta

import pytest

from aura_core.evolution.public_research_queue import PublicResearchQueue


OWNER = "local_owner"


def test_reopen_and_concurrent_daily_submission_share_one_job(tmp_path):
    path = tmp_path / "queue.sqlite"
    first, second = PublicResearchQueue(path), PublicResearchQueue(path)
    with ThreadPoolExecutor(max_workers=2) as pool:
        a = pool.submit(first.enqueue, OWNER, "local-ai", daily=True)
        b = pool.submit(second.enqueue, OWNER, "local-ai", daily=True)
        job = a.result()
        assert b.result() == job
    assert PublicResearchQueue(path).get(OWNER, job.job_id) == job
    with pytest.raises(ValueError, match="different daily"):
        second.enqueue(OWNER, "local-voice", daily=True)


def test_claim_is_exclusive_and_stale_or_cancelled_claim_cannot_finish(tmp_path):
    now = datetime(2026, 12, 4, tzinfo=UTC)
    queue = PublicResearchQueue(tmp_path / "queue.sqlite", now=lambda: now)
    first = queue.enqueue(OWNER, "local-ai")
    second = queue.enqueue(OWNER, "local-voice")
    with ThreadPoolExecutor(max_workers=2) as pool:
        a, b = list(pool.map(queue.claim, (OWNER, OWNER)))
    assert (a is None) != (b is None)
    claim = a or b
    assert claim.job.job_id == first.job_id
    assert not queue.finish(OWNER, replace(claim, lease_token="wrong"), succeeded=True)
    now += timedelta(minutes=6)
    assert queue.get(OWNER, first.job_id).state == "interrupted"
    assert not queue.finish(OWNER, claim, succeeded=True)
    next_claim = queue.claim(OWNER)
    assert next_claim.job.job_id == second.job_id
    assert queue.cancel(OWNER, second.job_id)
    assert not queue.finish(OWNER, next_claim, succeeded=True)
    assert queue.claim(OWNER) is None


def test_owner_scope_admission_capacity_and_terminal_history(tmp_path):
    queue = PublicResearchQueue(tmp_path / "queue.sqlite")
    job = queue.enqueue(OWNER, "local-ai")
    for operation in (
        lambda: queue.get("other", job.job_id),
        lambda: queue.claim("other"),
        lambda: queue.cancel("other", job.job_id),
        lambda: queue.enqueue("other", "local-ai"),
    ):
        with pytest.raises(PermissionError):
            operation()
    with pytest.raises(ValueError):
        queue.enqueue(OWNER, "arbitrary user text")
    for _ in range(7):
        queue.enqueue(OWNER, "local-graphics")
    with pytest.raises(OverflowError):
        queue.enqueue(OWNER, "local-ai")
    claim = queue.claim(OWNER)
    assert queue.finish(OWNER, claim, succeeded=True)
    assert not queue.finish(OWNER, claim, succeeded=False)
    assert queue.get(OWNER, job.job_id).state == "succeeded"
    assert queue.enqueue(OWNER, "local-ai").state == "queued"


def test_history_is_bounded_without_forgetting_todays_daily_run(tmp_path):
    queue = PublicResearchQueue(tmp_path / "queue.sqlite")
    daily = queue.enqueue(OWNER, "local-ai", daily=True)
    assert queue.finish(OWNER, queue.claim(OWNER), succeeded=True)
    first_manual = queue.enqueue(OWNER, "local-ai")
    assert queue.finish(OWNER, queue.claim(OWNER), succeeded=True)
    for _ in range(127):
        queue.enqueue(OWNER, "local-ai")
        assert queue.finish(OWNER, queue.claim(OWNER), succeeded=True)
    assert queue.get(OWNER, first_manual.job_id) is None
    assert queue.enqueue(OWNER, "local-ai", daily=True).job_id == daily.job_id


def _fixture_release():
    from aura_core.evolution.public_research_queue import ReleaseFeedEntry

    return ReleaseFeedEntry("local-ai", "ollama/ollama", "v1.0", "2026-12-01T10:00:00Z",
                            "https://github.com/ollama/ollama/releases/tag/v1.0")


def test_read_only_snapshot_does_not_finish_or_replay_lease(tmp_path):
    import sqlite3
    from contextlib import closing

    now = datetime(2026, 12, 4, tzinfo=UTC)
    path = tmp_path / "queue #1.sqlite"
    queue = PublicResearchQueue(path, now=lambda: now)
    job = queue.enqueue(OWNER, "local-ai")
    claim = queue.claim(OWNER)
    now += timedelta(minutes=6)
    (view,) = queue.recent_observations(OWNER, limit=1)
    assert (view.job.job_id, view.job.state, view.release) == (job.job_id, "interrupted", None)
    with closing(sqlite3.connect(path)) as db:
        assert db.execute("SELECT state FROM public_research_jobs").fetchone() == ("running",)
    assert queue.finish_with_release(OWNER, claim, _fixture_release()) is None
    assert queue.latest_release(OWNER, "local-ai") is None
    for invalid in (True, 0, 33, "1"):
        with pytest.raises(ValueError):
            queue.recent_observations(OWNER, limit=invalid)
    with pytest.raises(PermissionError):
        queue.recent_observations("another", limit=1)


def test_failed_observation_write_rolls_back_lease_and_latest_feed(tmp_path):
    import sqlite3
    from contextlib import closing

    path = tmp_path / "queue.sqlite"
    queue = PublicResearchQueue(path)
    job = queue.enqueue(OWNER, "local-ai")
    claim = queue.claim(OWNER)
    with closing(sqlite3.connect(path)) as db:
        db.execute("""CREATE TRIGGER refusal BEFORE INSERT ON public_research_observations
                       BEGIN SELECT RAISE(ABORT, 'fixture refusal'); END""")
    with pytest.raises(sqlite3.IntegrityError, match="fixture refusal"):
        queue.finish_with_release(OWNER, claim, _fixture_release())
    assert queue.get(OWNER, job.job_id).state == "running"
    assert queue.latest_release(OWNER, "local-ai") is None
    assert queue.recent_observations(OWNER)[0].release is None


def test_observation_retention_follows_job_while_latest_feed_remains(tmp_path):
    import sqlite3
    from contextlib import closing

    path = tmp_path / "queue.sqlite"
    queue = PublicResearchQueue(path)
    original = queue.enqueue(OWNER, "local-ai")
    assert queue.finish_with_release(OWNER, queue.claim(OWNER), _fixture_release()) == "new"
    for _ in range(128):
        queue.enqueue(OWNER, "local-ai")
        assert queue.finish(OWNER, queue.claim(OWNER), succeeded=True)
    assert queue.get(OWNER, original.job_id) is None
    assert queue.latest_release(OWNER, "local-ai") == _fixture_release()
    assert len(queue.recent_observations(OWNER)) == 32
    with closing(sqlite3.connect(path)) as db:
        assert db.execute("SELECT COUNT(*) FROM public_research_observations").fetchone() == (0,)
