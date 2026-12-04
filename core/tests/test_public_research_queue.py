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
