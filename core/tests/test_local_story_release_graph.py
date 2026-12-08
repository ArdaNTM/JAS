from __future__ import annotations

import importlib.util
import subprocess
from pathlib import Path

import pytest

MODULE = Path(__file__).resolve().parents[1] / "scripts" / "generate_final_lock.py"
SPEC = importlib.util.spec_from_file_location("local_story_release_generator", MODULE)
assert SPEC and SPEC.loader
LOCK = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(LOCK)


def git(root: Path, *args: str) -> None:
    subprocess.run(["git", "-C", str(root), *args], check=True, capture_output=True)


@pytest.fixture()
def story_checkout(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    git(tmp_path, "init", "-q")
    for filename in (*LOCK.REQUIRED_LOCAL_STORY_SOURCES, *LOCK.REQUIRED_LOCAL_VOICE_SOURCES):
        path = tmp_path / filename
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(filename, encoding="utf-8")
    git(tmp_path, "add", "core/scripts")
    monkeypatch.setattr(LOCK, "ROOT", tmp_path)
    return tmp_path


def test_pins_exact_generation_and_editable_godot_project_sources(story_checkout: Path):
    baseline = LOCK.files_to_hash()
    assert {path.relative_to(story_checkout).as_posix() for path in baseline} == set(
        (*LOCK.REQUIRED_LOCAL_STORY_SOURCES, *LOCK.REQUIRED_LOCAL_VOICE_SOURCES)
    )
    assert {"core/scripts/story_level_godot/walk.gd", "core/scripts/story_level_review.py",
            "core/scripts/story_godot/portrait_review.gd",
            "core/scripts/character_face_detail_blender.py"} <= set(LOCK.REQUIRED_LOCAL_STORY_SOURCES)
    unrelated = story_checkout / "core/scripts/story_level_godot/.godot/local-preview.gd"
    unrelated.parent.mkdir()
    unrelated.write_text("# temporary local preview", encoding="utf-8")
    git(story_checkout, "add", "-f", str(unrelated))
    assert LOCK.files_to_hash() == baseline


def test_cannot_recompute_omitting_an_untracked_required_source(story_checkout: Path):
    filename = "core/scripts/story_level_plan.py"
    git(story_checkout, "rm", "--cached", "-f", filename)
    with pytest.raises(ValueError, match="Missing tracked local story release source"):
        LOCK.files_to_hash()


def test_cannot_recompute_omitting_a_deleted_required_source(story_checkout: Path):
    (story_checkout / "core/scripts/story_godot/project.godot").unlink()
    with pytest.raises(ValueError, match="story_godot/project.godot"):
        LOCK.files_to_hash()


def test_cannot_hash_a_local_path_substitution_as_trusted(story_checkout: Path):
    path = story_checkout / "core/scripts/story_level_godot/walk.gd"
    target = story_checkout / "unreviewed.gd"
    target.write_text("# should not be read as a pinned source", encoding="utf-8")
    path.unlink()
    try:
        path.symlink_to(target)
    except OSError:
        pytest.skip("This test runner cannot create symbolic links")
    git(story_checkout, "add", str(path), str(target))
    with pytest.raises(ValueError, match="Symlink in local story release source"):
        LOCK.files_to_hash()


def test_authored_engine_change_changes_digest(story_checkout: Path):
    def identities():
        return [(p.relative_to(story_checkout).as_posix(), LOCK.hash_file(p)) for p in LOCK.files_to_hash()]
    baseline = LOCK.compute_release_digest(identities())
    with (story_checkout / "core/scripts/story_level_godot/build_level.gd").open("a", encoding="utf-8") as file:
        file.write("\n# verified fixture change\n")
    assert LOCK.compute_release_digest(identities()) != baseline


def test_local_piper_worker_entry_point_is_required_and_pinned(story_checkout: Path):
    path = story_checkout / "core/scripts/piper_tts_mcp.py"
    assert path in LOCK.files_to_hash()
    path.unlink()
    with pytest.raises(ValueError, match="Missing tracked local voice release source"):
        LOCK.files_to_hash()
