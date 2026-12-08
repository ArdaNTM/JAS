"""Local editable-install metadata must not invalidate a pinned release inventory."""
from __future__ import annotations

import subprocess
from pathlib import Path

import pytest

import importlib.util

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location(
    "aura_release_lock_local_inventory", ROOT / "core/scripts/generate_final_lock.py",
)
assert spec is not None and spec.loader is not None
lock = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lock)


def test_release_inventory_excludes_only_untracked_generated_metadata(tmp_path, monkeypatch):
    root = tmp_path
    target = root / "core" / "src" / "aura_core"
    target.mkdir(parents=True)
    trusted = target / "kernel.py"
    trusted.write_text("SAFE = True\n", encoding="utf-8")
    editable = root / "core" / "src" / "aura_core.egg-info"
    editable.mkdir()
    (editable / "PKG-INFO").write_text("Local edit build\n", encoding="utf-8")
    (target / "__pycache__").mkdir()
    (target / "__pycache__" / "kernel.cpython-313.pyc").write_bytes(b"temporary")

    # This fixture represents a valid minimal tracked release. The graph
    # pins are independently asserted by test_local_story_release_graph;
    # neither installed metadata nor the test may disable them.
    required = [
        root / path
        for path in (*lock.REQUIRED_LOCAL_STORY_SOURCES, *lock.REQUIRED_LOCAL_VOICE_SOURCES)
    ]
    for path in required:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(f"# fixture: {path.relative_to(root).as_posix()}\n", encoding="utf-8")
    subprocess.run(["git", "init", "-q"], cwd=root, check=True, capture_output=True)
    subprocess.run(["git", "add", "--", *[path.relative_to(root).as_posix() for path in (trusted, *required)]],
                   cwd=root, check=True, capture_output=True)
    monkeypatch.setattr(lock, "ROOT", root)
    expected = sorted([trusted, *required], key=lambda path: path.relative_to(root).as_posix().lower())
    assert lock.files_to_hash() == expected

    rogue = target / "untracked.py"
    rogue.write_text("def execute(): pass\n", encoding="utf-8")
    with pytest.raises(ValueError, match="Untracked executable"):
        lock.files_to_hash()
    rogue.unlink()
    assert lock.files_to_hash() == expected
