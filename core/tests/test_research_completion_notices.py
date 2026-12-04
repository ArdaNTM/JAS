from aura_core.application.research_notices import ResearchCompletionNotices


def test_research_completion_notice_is_private_static_and_short_lived(monkeypatch):
    pointer = [1200.0]
    monkeypatch.setattr("aura_core.application.research_notices.time", lambda: pointer[0])
    notices = ResearchCompletionNotices()
    notices.publish(principal_id="owner")
    assert notices.latest(principal_id="guest") is None
    item = notices.latest(principal_id="owner")
    assert item is not None
    assert set(item) == {"code", "notice_id", "created_ms"}
    assert item["code"] == "research_completed"
    assert item["created_ms"] == 1_200_000
    assert len(item["notice_id"]) == 32
    pointer[0] += 61
    assert notices.latest(principal_id="owner") is None
