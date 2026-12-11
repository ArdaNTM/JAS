"""Run with python -m unittest discover -s tools -p test_derin_index_topology.py."""
from pathlib import Path
import tempfile
import unittest

from derin_index_topology import compare, read_obj, signatures


class IndexTopologyTests(unittest.TestCase):
    def setUp(self):
        self.base = (7, [(0, 1, 2, 3), (2, 4, 5)])

    def test_face_order_and_first_vertex_are_inconsequential(self):
        result = compare(self.base, (7, [(5, 2, 4), (2, 3, 0, 1)]))
        self.assertTrue(result["same_oriented_index_topology"])
        self.assertEqual(result["reference_fingerprint"], result["candidate_fingerprint"])
        self.assertFalse(result["landmarks_validated"])
        self.assertFalse(result["transfer_applied"])

    def test_winding_change_is_not_pass(self):
        result = compare(self.base, (7, [(0, 3, 2, 1), (2, 4, 5)]))
        self.assertFalse(result["same_oriented_index_topology"])
        self.assertTrue(result["winding_mismatch_only"])

    def test_reindexed_vertex_is_not_pass(self):
        result = compare(self.base, (7, [(0, 1, 2, 3), (2, 4, 6)]))
        self.assertFalse(result["same_oriented_index_topology"])
        self.assertFalse(result["winding_mismatch_only"])
        self.assertEqual(result["candidate_only_oriented_faces"], 1)

    def test_unreferenced_vertex_still_matters(self):
        result = compare(self.base, (8, self.base[1]))
        self.assertFalse(result["same_oriented_index_topology"])
        self.assertNotEqual(result["reference_fingerprint"], result["candidate_fingerprint"])

    def test_face_multiplicity_matters(self):
        result = compare(self.base, (7, self.base[1] + [(0, 1, 2, 3)]))
        self.assertFalse(result["same_oriented_index_topology"])
        self.assertEqual(result["candidate_only_oriented_faces"], 1)

    def test_invalid_faces(self):
        for row in ((0, 1, True), (0, 1, 1), (0, 1, -1), (0, 1, 7), (0, 1)):
            with self.subTest(row=row), self.assertRaises(ValueError):
                signatures([row], 7)

    def test_empty_mesh_rejected(self):
        with self.assertRaisesRegex(ValueError, "No polygon"):
            signatures([], 7)

    def test_obj_slashes_relative_indices_and_comments(self):
        with tempfile.TemporaryDirectory() as folder:
            p = Path(folder) / "mesh.obj"
            p.write_text("v 0 0 0\nv 0 1 0\nv 1 0 0\nf -3/3 -2//7 -1 # face\n", encoding="utf-8")
            self.assertEqual(read_obj(p), (3, [(0, 1, 2)]))
            p.write_text("f 0 1 2\n", encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "zero"):
                read_obj(p)


if __name__ == "__main__":
    unittest.main()
