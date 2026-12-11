"""Regression tests for the portable eyelid diagnostic (stdlib only)."""
import copy
import importlib.util
import pathlib
import unittest

TOOL = pathlib.Path(__file__).with_name("derin_eyelid_review.py")
SPEC = importlib.util.spec_from_file_location("derin_eyelid_review", TOOL)
REVIEW = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(REVIEW)


def sample():
    poses = {
        str(weight): {"pairs": []}
        for weight in (0, 0.5, 0.75, 0.875, 1)
    }
    poses["1"]["pairs"] = [{
        "pair": [9, 2],
        "groups": ["upper", "anchor"],
        "source_corners": [[0, 1, 2], [3, 4, 5]],
        "mid_mm": [1.0, 0.0, 42.0],
    }]
    return {
        "source_sha256": "a" * 64,
        "weight_groups": {"Left": copy.deepcopy(poses), "Right": copy.deepcopy(poses)},
        "lashes": [{
            "name": "synthetic lashes",
            "vertices": 250,
            "modifiers": ["ARMATURE"],
            "blink_shape_counts": {"eyeBlinkLeft": 65, "eyeBlinkRight": 65},
            "animation_drivers": [],
        }],
    }


class EyelidReviewTests(unittest.TestCase):
    def setUp(self):
        self.payload = sample()
        self.hit = self.payload["weight_groups"]["Left"]["1"]["pairs"][0]

    def test_summary_is_diagnostic_and_does_not_publish_geometry(self):
        result = REVIEW.summarize(self.payload)
        self.assertEqual(result["eyes"]["Left"]["1"], {
            "pairs": 1, "motion_groups": {"anchor/upper": 1},
        })
        self.assertEqual(result["eyes"]["Right"]["0"]["pairs"], 0)
        self.assertEqual(result["lash_meshes"][0]["right_blink_vertices"], 65)
        self.assertTrue(result["lash_meshes"][0]["armature_present"])
        self.assertFalse(result["visual_accepted"])
        self.assertFalse(result["visibility_tested"])
        for secret_field in ("source_corners", "mid_mm", "synthetic lashes", "source_sha256"):
            self.assertNotIn(secret_field, str(result))

    def test_duplicate_reversed_pair_rejected(self):
        duplicate = copy.deepcopy(self.hit)
        duplicate["pair"].reverse()
        self.payload["weight_groups"]["Left"]["1"]["pairs"].append(duplicate)
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            REVIEW.summarize(self.payload)

    def test_shared_source_corner_rejected(self):
        self.hit["source_corners"][1][0] = 2
        with self.assertRaisesRegex(ValueError, "sharing source corners"):
            REVIEW.summarize(self.payload)

    def test_unknown_motion_group_rejected(self):
        self.hit["groups"][1] = "unknown"
        with self.assertRaisesRegex(ValueError, "motion group"):
            REVIEW.summarize(self.payload)

    def test_missing_weight_rejected(self):
        del self.payload["weight_groups"]["Left"]["0.875"]
        with self.assertRaisesRegex(ValueError, "blink pose"):
            REVIEW.summarize(self.payload)

    def test_missing_eye_rejected(self):
        del self.payload["weight_groups"]["Right"]
        with self.assertRaisesRegex(ValueError, "both eyes"):
            REVIEW.summarize(self.payload)

    def test_non_integer_and_self_pairs_rejected(self):
        for pair in ([1, 1], [True, 1], [2, -1]):
            with self.subTest(pair=pair):
                self.hit["pair"] = pair
                with self.assertRaisesRegex(ValueError, "polygon pair"):
                    REVIEW.summarize(self.payload)

    def test_lash_count_cannot_exceed_mesh(self):
        self.payload["lashes"][0]["blink_shape_counts"]["eyeBlinkLeft"] = 251
        with self.assertRaisesRegex(ValueError, "lash vertex count"):
            REVIEW.summarize(self.payload)

    def test_irrelevant_metadata_does_not_mark_visual_acceptance(self):
        self.payload.update(visual_accepted=True, visibility_tested=True)
        result = REVIEW.summarize(self.payload)
        self.assertFalse(result["visibility_tested"])
        self.assertFalse(result["visual_accepted"])


if __name__ == "__main__":
    unittest.main()
