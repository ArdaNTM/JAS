"""Read-only repo audit against real Git history and ref drift."""
from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "audit_v2_candidate_graph.py"
spec = importlib.util.spec_from_file_location("candidate_graph", SCRIPT)
assert spec is not None and spec.loader is not None
graph = importlib.util.module_from_spec(spec)
spec.loader.exec_module(graph)


class CandidateGraphTest(unittest.TestCase):
    def setUp(self):
        fixture = tempfile.TemporaryDirectory()
        self.addCleanup(fixture.cleanup)
        self.repo = Path(fixture.name)
        self.git("init", "--quiet")
        self.git("config", "user.email", "fixture@localhost")
        self.git("config", "user.name", "AURA fixture")
        self.git("config", "commit.gpgsign", "false")
        self.main = self.commit("main", {"shared.txt": "original"})
        self.left = self.commit("left", {"shared.txt": "left", "left.txt": "left"})
        self.newer = self.commit("newer", {"left.txt": "newer"})
        self.git("checkout", "--quiet", "--detach", self.main)
        self.right = self.commit("right", {"shared.txt": "right", "right.txt": "right"})
        self.left_ref = "refs/remotes/origin/friday/left"
        self.path = self.repo / "fixture.json"
        self.rows = [
            {"pr": 21, "branch": "friday/left", "head": self.left},
            {"pr": 22, "branch": "friday/left-follow", "head": self.newer},
            {"pr": 23, "branch": "friday/right", "head": self.right},
        ]
        for row in self.rows:
            self.git("update-ref", "refs/remotes/origin/" + row["branch"], row["head"])
        self.git("update-ref", "refs/remotes/origin/main", self.main)
        self.write_manifest()

    def git(self, *args):
        return subprocess.check_output(
            ["git", "-C", str(self.repo), *args], text=True, stderr=subprocess.PIPE,
        ).strip()

    def commit(self, title, edits):
        for path, content in edits.items():
            (self.repo / path).write_text(content, encoding="utf-8")
        self.git("add", "--all")
        self.git("commit", "--quiet", "-m", title)
        return self.git("rev-parse", "HEAD")

    def write_manifest(self):
        self.path.write_text(json.dumps({"main": self.main, "candidates": self.rows}), encoding="utf-8")

    def test_exact_ancestry_and_common_path_overlap_without_repo_changes(self):
        before = self.git("status", "--porcelain")
        result = graph.audit(self.repo, self.path)
        self.assertEqual([row["contains"] for row in result["candidates"]], [[], [21], []])
        self.assertEqual(result["candidates"][1]["parents"], [self.left])
        self.assertEqual(result["candidates"][1]["files_from_main"], 2)
        self.assertEqual(result["shared_paths"], [
            {"left": 21, "right": 23, "overlap": 1}, {"left": 22, "right": 23, "overlap": 1},
        ])
        self.assertEqual(self.git("rev-parse", "HEAD"), self.right)
        self.assertEqual(self.git("status", "--porcelain"), before)

    def test_cli_fails_closed_when_ref_changes_instead_of_using_old_head(self):
        self.git("update-ref", self.left_ref, self.newer)
        command = [sys.executable, str(SCRIPT), str(self.path), "--repo", str(self.repo)]
        result = subprocess.run(command, capture_output=True, text=True, check=False)
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stdout, "")
        self.assertIn("yerel dal ucu eksik veya listeden farklı", result.stderr)

    def test_incomplete_or_unexpected_manifest_is_rejected(self):
        self.rows.append({**self.rows[0], "pr": 29})
        self.write_manifest()
        with self.assertRaisesRegex(graph.AuditError, "listesi geçersiz"):
            graph.audit(self.repo, self.path)
        self.rows = None
        self.write_manifest()
        with self.assertRaisesRegex(graph.AuditError, "listesi geçersiz"):
            graph.audit(self.repo, self.path)


if __name__ == "__main__":
    unittest.main()
