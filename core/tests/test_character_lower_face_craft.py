"""Parametric restraints for the real, original cheek and chin planes."""
import itertools
import math
from pathlib import Path
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from character_lower_face_craft import MAX_RELIEF, Profile, sculpt


class LowerFaceCraftTest(unittest.TestCase):
    def test_only_skin_outside_existing_eye_lip_and_ear_anchors_can_move(self):
        for traits in itertools.product((-1.,1.),repeat=7):
            profile=Profile.from_traits(traits)
            for x,y,z in itertools.product((-.062,-.042,-.030,-.018,0.,.018,.030,.042,.062),
                                               (-.062,-.04,-.030,-.020,.01),
                                               (-.075,-.061,-.053,-.044,-.040,-.032,-.023,-.010,.012,.05)):
                form=profile.form(x,y,z)
                d=form.relief()
                self.assertTrue(math.isfinite(d) and abs(d)<=MAX_RELIEF)
                if z>=-.015 or z<=-.068 or abs(x)>=.048 or y>=-.0255:
                    self.assertFalse(form.affects())
                if abs(x)<=.021 and -.0435<=z<=-.019:
                    self.assertFalse(form.affects(),"Lips and the opted-in teeth retain their exact approved anchors.")

    def test_recess_and_pad_have_distinct_real_directions(self):
        for sign in (-1.,1.):
            p=Profile.from_traits((0.,)*7)
            for trait_shift in (-.0008,0.,.0008):
                inner=p.form(sign*(.031+trait_shift),-.053,-.032)
                outer=p.form(sign*(.041+trait_shift),-.053,-.033)
                self.assertGreater(inner.relief(),.0012)
                self.assertLess(outer.relief(),-.00085)
            self.assertGreater(p.form(sign*.007,-.055,-.049).relief(),.0010)
            self.assertLess(p.form(sign*.010,-.054,-.057).relief(),-.0012)

    def test_skin_tint_tracks_the_same_physical_surface_in_linear_color(self):
        profile=Profile.from_traits((0.,)*7)
        warm=profile.form(.040,-.054,-.034)
        cool=profile.form(.031,-.055,-.032)
        no_edit=profile.form(.006,-.050,.013)
        for base in ((.14,.075,.05,1.),(.285,.128,.081,1.),(.56,.31,.21,1.)):
            raised=profile.shade(base,warm)
            folded=profile.shade(base,cool)
            self.assertGreater(raised[0],base[0])
            self.assertLess(folded[0],base[0])
            self.assertGreater(raised[0]-folded[0],.022)
            self.assertTrue(all(.015<=v<=.95 for v in raised[:3]+folded[:3]))
            self.assertEqual(raised[3],base[3])
            self.assertEqual(profile.shade(base,no_edit),base)

    def test_reversible_topology_coordinates_keep_x_and_z_bit_exact(self):
        h=1.73
        z0=.922
        base=[(x*h,y*h,(z+z0)*h) for x,y,z in
              [(-.060,-.010,-.028),(-.032,-.058,-.031),(.041,-.044,-.027),(.010,-.057,-.057),
               (.022,-.055,.013),(.018,-.062,-.038)]]
        shifted, profile, samples=sculpt(base,h,z0,(0.,)*7)
        self.assertEqual(len(samples),len(base))
        self.assertEqual(len(shifted),len(base))
        self.assertEqual(shifted[0],base[0])
        self.assertEqual(shifted[4:],base[4:])
        self.assertEqual([x for x,y,z in shifted],[x for x,y,z in base])
        self.assertEqual([z for x,y,z in shifted],[z for x,y,z in base])
        self.assertGreater(shifted[1][1],base[1][1])
        self.assertLess(shifted[2][1],base[2][1])
        self.assertLess(shifted[3][1],base[3][1])

    def test_source_geometry_budget_and_traits_fail_before_reshaping(self):
        for traits in ((0.,)*6,(0.,)*8,(float("nan"),)*7,(1.001,)*7):
            with self.assertRaises(ValueError):
                Profile.from_traits(traits)
        for height,origin,count in ((.79,.922,20),(2.41,.922,20),(1.72,float("nan"),20),(1.72,.922,1601)):
            with self.assertRaises(ValueError):
                sculpt([(0.,0.,0.)]*count,height,origin,(0.,)*7)


if __name__=="__main__":
    unittest.main()
