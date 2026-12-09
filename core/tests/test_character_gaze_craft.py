"""Small analytic checks in addition to exported real native actor evidence."""
import math
from pathlib import Path
import unittest

from character_gaze_craft import CurvedGaze,EyeEnvelope,RAIL_INSET,TRAVEL


def oval():
    points=[]
    for i in range(-12,13):
        t=i/12
        lens=max(0.,1-t*t)
        x=.024+.015*t
        z=.011+.0023*t
        span=max(.0003,lens*.005)
        points.extend(((x,z-span),(x,z+span)))
    return points


def surface(x,z):
    return -.051+.50*(x-.024)**2/.025+.6*(z-.012)**2/.020


class TestCurvedGaze(unittest.TestCase):
    def test_depth_kept_while_original_horizontal_travel_is_exact(self):
        fit=CurvedGaze(EyeEnvelope.from_points(oval()),surface)
        for x,z in ((.020,.009),(.022,.012),(.024,.012),(.026,.013),(.029,.012)):
            for direction in (-1,1):
                y=surface(x,z)-.0018
                a,b,c=fit.position((x,y,z),direction)
                self.assertAlmostEqual(a-x,TRAVEL*direction,places=14)
                self.assertEqual(c,z)
                self.assertAlmostEqual(surface(a,c)-b,.0018,places=14)

    def test_rails_sample_only_real_cover_but_do_not_clamp_optic_coordinates(self):
        support=EyeEnvelope.from_points(oval())
        fit=CurvedGaze(support,surface)
        x,z=.0265,.024
        a,b,c=fit.position((x,-.052,z),1)
        self.assertEqual(c,z)
        self.assertNotEqual(support.within(x,z),z)
        self.assertAlmostEqual(b+.052,surface(a,support.within(a,z))-surface(x,support.within(x,z)),places=14)
        self.assertAlmostEqual(support.inset,RAIL_INSET)

    def test_layer_separation_positive_and_stable_across_all_target_positions(self):
        fit=CurvedGaze(EyeEnvelope.from_points(oval()),surface)
        for gaze in (-1,1):
            optic=[fit.position((.016,-.05-d,.012),gaze) for d in (.001,.0013,.0017,.002)]
            self.assertEqual(len(set(x for x,_,_ in optic)),1)
            for pair,delta in zip(zip(optic,optic[1:]),(.0003,.0004,.0003),strict=True):
                self.assertAlmostEqual(pair[0][1]-pair[1][1],delta,places=14)

    def test_bad_field_never_creates_unfitted_targets(self):
        field=EyeEnvelope.from_points(oval())
        for point,sign,front in (((.024,-.051,.012),0,surface),
                                     ((.037,-.051,.012),1,surface),
                                     ((.026,math.nan,.012),-1,surface),
                                     ((.023,-.05,.011),1,lambda _x,_z:math.inf)):
            with self.subTest(point=point,sign=sign),self.assertRaises(ValueError):
                CurvedGaze(field,front).position(point,sign)
        with self.assertRaises(ValueError):
            EyeEnvelope.from_points(oval()[:-2])
