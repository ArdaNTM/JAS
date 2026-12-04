from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor

import pytest

from aura_core.evolution.local_visual_preferences import (
    LocalVisualPreferenceStatus,
    LocalVisualPreferenceStore,
    VisualPreferenceConflict,
)

_RECIPE = {"schema": "aura.local-visual-preference.v1", "recipe": "hud.reduce-motion"}


@pytest.mark.parametrize(
    "recipe",
    [
        {},
        {**_RECIPE, "recipe": "install"},
        {**_RECIPE, "schema": "aura.local-visual-preference.v2"},
        {**_RECIPE, "path": "app.conf"},
        {**_RECIPE, "command": ["echo", "forbidden"]},
        {**_RECIPE, "settings": {"device_access": True}},
        {**_RECIPE, "recipe": ["hud.reduce-motion"]},
        "{'recipe':'hud.reduce-motion'}",
        None,
    ],
)
def test_unknown_or_executable_proposals_do_not_create_state(tmp_path, recipe):
    store = LocalVisualPreferenceStore(tmp_path, allow_auto_apply=True)
    with pytest.raises(ValueError):
        store.apply("local_owner", recipe, expected_revision=0)
    assert list(tmp_path.iterdir()) == []


def test_default_read_and_disabled_apply_create_no_state(tmp_path):
    store = LocalVisualPreferenceStore(tmp_path)
    assert store.status("local_owner") == LocalVisualPreferenceStatus()
    assert store.rollback("local_owner", expected_revision=0) == LocalVisualPreferenceStatus()
    with pytest.raises(PermissionError):
        store.apply("local_owner", _RECIPE, expected_revision=0)
    assert list(tmp_path.iterdir()) == []


def test_applied_preset_persists_and_can_be_reversed_without_affecting_other_profiles(tmp_path):
    preferences_dir = tmp_path / "preferences"
    preferences_dir.mkdir()
    original_state = tmp_path / "aura-settings.json"
    original_state.write_text('{"motion": "system", "camera": false}', encoding="utf-8")
    before = original_state.read_bytes()
    result = LocalVisualPreferenceStore(preferences_dir, allow_auto_apply=True).apply(
        "profile:A", _RECIPE, expected_revision=0,
    )
    assert result == LocalVisualPreferenceStatus("reduce", 1)
    reopened = LocalVisualPreferenceStore(preferences_dir)
    assert reopened.status("profile:A") == result
    assert reopened.status("profile:B") == LocalVisualPreferenceStatus()
    assert reopened.rollback("profile:B", expected_revision=0) == LocalVisualPreferenceStatus()
    assert reopened.status("profile:A") == result

    # Disabling the optional improvement path doesn't prevent recovering.
    assert reopened.rollback("profile:A", expected_revision=1) == LocalVisualPreferenceStatus("system", 2)
    assert LocalVisualPreferenceStore(preferences_dir).status("profile:A") == LocalVisualPreferenceStatus("system", 2)
    assert original_state.read_bytes() == before
    assert [file.name for file in preferences_dir.iterdir()] == ["local-visual-preferences.sqlite3"]


def test_repeated_apply_is_idempotent_but_stale_review_and_undo_are_rejected(tmp_path):
    store = LocalVisualPreferenceStore(tmp_path, allow_auto_apply=True)
    assert store.apply("local_owner", _RECIPE, expected_revision=0).revision == 1
    assert store.apply("local_owner", _RECIPE, expected_revision=1).revision == 1
    with pytest.raises(VisualPreferenceConflict):
        store.rollback("local_owner", expected_revision=0)
    assert store.rollback("local_owner", expected_revision=1).revision == 2
    assert store.rollback("local_owner", expected_revision=2).revision == 2
    with pytest.raises(VisualPreferenceConflict):
        store.apply("local_owner", _RECIPE, expected_revision=1)
    assert store.status("local_owner") == LocalVisualPreferenceStatus("system", 2)


def test_same_revision_cannot_be_applied_twice_by_concurrent_callers(tmp_path):
    store = LocalVisualPreferenceStore(tmp_path, allow_auto_apply=True)

    def apply():
        try:
            return store.apply("local_owner", _RECIPE, expected_revision=0).revision
        except VisualPreferenceConflict:
            return "stale"

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: apply(), range(2)))
    assert results.count(1) == 1 and results.count("stale") == 1


def test_invalid_scope_and_revision_fail_before_write(tmp_path):
    store = LocalVisualPreferenceStore(tmp_path, allow_auto_apply=True)
    for scope in ("", "user/other", " scope"):
        with pytest.raises(ValueError):
            store.apply(scope, _RECIPE, expected_revision=0)
    for revision in (-1, True, 0.1):
        with pytest.raises(ValueError):
            store.apply("local_owner", _RECIPE, expected_revision=revision)
    assert list(tmp_path.iterdir()) == []


def test_state_does_not_follow_symlink(tmp_path):
    target = tmp_path / "existing-data"
    target.write_bytes(b"untouched")
    try:
        (tmp_path / "local-visual-preferences.sqlite3").symlink_to(target)
    except OSError:
        pytest.skip("Symlink creation unavailable in this test environment")
    store = LocalVisualPreferenceStore(tmp_path, allow_auto_apply=True)
    with pytest.raises(PermissionError):
        store.apply("local_owner", _RECIPE, expected_revision=0)
    assert target.read_bytes() == b"untouched"
