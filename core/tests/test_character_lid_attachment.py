"""Small analytic checks for the preserved whole editable lid structure."""
import math
import unittest

from character_lid_attachment import FEATHER, JOIN, LidAttachment
from character_lid_craft import BANDS


def skin(x,z):
    return -.049 + .064*x + .18*(z-.014)**2 / .032


def grid(upper=True):
    points=[]
    for row in BANDS:
        layer=[]
        for i in range(-12,13):
            x=.028+.00125*i
            z=.011+.00008*i+row*.0055*(1. if upper else -1.)
            y=skin(x,z)-.0007*(1.-row*.5)
            layer.append((x,y,z))
        points.append(layer)
    return points


class TestFittedEyelid(unittest.TestCase):
    def test_only_outer_three_rows_follow_actual_ten_boundary_on_both_lids(self):
        for side in (True,False):
            with self.subTest(upper=side):
                prior=grid(side)
                after=LidAttachment(skin).apply(prior,BANDS)
                self.assertEqual(after[:7],prior[:7])
                self.assertNotEqual(after[-3:],prior[-3:])
                for row in range(10):
                    for (x,y,z),(a,b,c) in zip(prior[row],after[row],strict=True):
                        self.assertEqual((x,z),(a,c))
                        if row==8:self.assertAlmostEqual(b-skin(a,c),FEATHER,places=14)
                        if row==9:self.assertAlmostEqual(b-skin(a,c),JOIN,places=14)

    def test_join_is_buried_only_after_the_soft_visible_band(self):
        rows=LidAttachment(skin).apply(grid(),BANDS)
        for i in range(25):
            rise=[row[i][1]-skin(row[i][0],row[i][2]) for row in rows]
            self.assertLess(rise[7],rise[8])
            self.assertLess(rise[8],0.)
            self.assertGreater(rise[9],0.)

    def test_invalid_point_and_grid_cannot_fake_a_cuff_receipt(self):
        model=LidAttachment(skin)
        invalid=grid()
        invalid[8]=invalid[8][1:]
        with self.assertRaises(ValueError):
            model.apply(invalid,BANDS)
        with self.assertRaises(ValueError):
            LidAttachment(lambda _x,_z:math.nan).apply(grid(),BANDS)
        with self.assertRaises(ValueError):
            LidAttachment(lambda _x,_z:-.061).apply(grid(),BANDS)
