from aura_core.application.ui_event_stream_api import project_ui_event


def test_service_warnings_project_only_static_codes():
    for name, code in (("ServiceFailed", "service_failed"), ("CapabilityUnavailable", "capability_unavailable")):
        event = {"event": name, "id": "private", "timestamp": "2026-01-03T11:30:00Z",
                 "payload": {"reason": "private file path or other sensitive values"}}
        assert project_ui_event(event) == {
            "event": "AURAOperationalWarning", "timestamp": event["timestamp"], "data": {"code": code},
        }


def test_unknown_kernel_events_are_not_projected():
    assert project_ui_event({"event": "TaskSucceeded"}) is None
