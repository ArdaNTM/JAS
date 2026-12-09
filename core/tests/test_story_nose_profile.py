"""Local compact continuous bilateral geometry; no decal pretend geometry."""
from pathlib import Path
import sys
import unittest

CORE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(CORE/"scripts"))
from character_face_detail_blender import NOSE_SLICES,nose_delta,nose_rings
from story_character_face_craft import nose_samples


class NoseProfileTest(unittest.TestCase):
    def test_intermediate_rings_do_not_reorder_or_move_original_rings(self):
        old=[(-.026,.96,.96),(-.015,.98,.98),(-.006,1.,1.)]
        authored=nose_rings(old)
        self.assertEqual(len(authored),len(old)+len(NOSE_SLICES))
        self.assertEqual([r for r in authored if r[0] not in NOSE_SLICES],old)
        self.assertEqual(sorted(set(x[0] for x in authored)),[x[0] for x in authored])

    def test_tip_wings_and_two_recesses_are_real_and_lips_stay_unchanged(self):
        for sign in (-1,1):
            self.assertLess(nose_delta(sign*.0159,-.0164,1.,0.),-.005)
            self.assertGreater(nose_delta(sign*.0089,-.0205,1.,0.),.005)
            self.assertEqual(nose_delta(sign*.0159,-.031,1.,0.),0.)
            self.assertEqual(nose_delta(sign*.030,-.0164,1.,0.),0.)
        self.assertLess(nose_delta(0.,-.008,1.,0.),-.006)
        self.assertEqual(nose_delta(0.,-.008,0.,0.),0.)

    def test_portable_measurements_require_bilateral_fitted_ring(self):
        height=1.5
        points=[(0.,.849*height,0.),(0.,.998*height,0.)]
        z=.9015*height
        points.extend((x*height,z,depth*height) for x,depth in
                      [(0.,.073),(.0089,.054),(-.0089,.054),(.016,.061),(-.016,.061)])
        self.assertEqual([tuple(round(v,5) for v in sample) for sample in nose_samples(points)],[(.073,.054,.061)]*2)
        with self.assertRaises(ValueError):nose_samples(points[:-1])
