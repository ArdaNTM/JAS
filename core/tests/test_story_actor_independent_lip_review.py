"""Pin-bound detached comparison only; never import a different donor."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import story_actor_review_launch as launch


class DerinIndependentLipReview(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name)
        self.package_root = self.root / "overlay"
        self.package_root.mkdir()
        self.options = self.root / "options"
        self.options.mkdir()
        self.package = launch.Verified(self.package_root, b"", "a"*64, b"")

    def test_exact_profile_and_legacy_profiles_remain_distinct(self):
        rows = launch.MOUTH_PROFILES
        self.assertEqual(len(rows), 3)
        self.assertEqual(len({r[1] for r in rows.values()}), 3)
        self.assertEqual({r[2] for r in rows.values()}, {
            "dudak-denemesi", "merkez-dudak-denemesi", "bagimsiz-dudak-denemesi"})
        target = self.options / launch.INDEPENDENT_MOUTH_LEAF
        with patch.object(launch, "fixed_file", return_value=(
                {"bayt": launch.INDEPENDENT_MOUTH_BYTES}, b"fixture")) as read:
            self.assertEqual(launch.read_mouth_trial(target, self.package), b"fixture")
        read.assert_called_once_with(target, launch.INDEPENDENT_MOUTH_BYTES,
                                     launch.INDEPENDENT_MOUTH_MODEL_SHA)

    def test_no_option_and_other_locations_never_load_any_asset(self):
        with patch.object(launch, "fixed_file", side_effect=AssertionError("not reached")):
            self.assertIsNone(launch.read_mouth_trial(None, self.package))
            with self.assertRaises(ValueError):
                launch.read_mouth_trial(self.options / "different.glb", self.package)
            child = self.package_root / "child"
            child.mkdir()
            for parent in (self.package_root, child):
                with self.assertRaises(ValueError):
                    launch.read_mouth_trial(parent / launch.INDEPENDENT_MOUTH_LEAF, self.package)

    def test_correct_name_with_changed_bytes_is_rejected(self):
        selected = self.options / launch.INDEPENDENT_MOUTH_LEAF
        selected.write_bytes(b"not the verified format or content")
        with self.assertRaises((ValueError, OSError)):
            launch.read_mouth_trial(selected, self.package)

    def test_launcher_and_godot_module_pin_same_name_bytes_and_key(self):
        script = launch.MOUTH_MODULE.read_text()
        expected = launch.INDEPENDENT_MOUTH_LEAF
        self.assertIn(f'INDEPENDENT_LEAF := "res://{expected}"', script)
        self.assertIn(f'INDEPENDENT_SHA := "{launch.INDEPENDENT_MOUTH_MODEL_SHA}"', script)
        self.assertIn(f'INDEPENDENT_BYTES := {launch.INDEPENDENT_MOUTH_BYTES}', script)
        self.assertIn('INDEPENDENT_CORRECTIVE := "auraOptionalIndependentLipClose"', script)
        self.assertEqual(launch.digest(launch.MOUTH_MODULE.read_bytes()), launch.MOUTH_SHA)
        self.assertEqual(launch.digest(launch.REVIEWER.read_bytes()), launch.REVIEWER_SHA)
