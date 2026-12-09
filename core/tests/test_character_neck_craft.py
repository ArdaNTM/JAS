"""Neck fields must be signed, bounded, and preserve the original mesh anchors."""
import math
import unittest

from character_face_detail_blender import NECK_ROWS
from character_neck_craft import MAX_OFFSET, NeckForm, relief, shape, tint


def source(height):
    return [tuple((height*rx*math.cos(a),height*(ry*math.sin(a)+shift),height*z)
                  for a in (i*math.tau/32 for i in range(32))) for z,rx,ry,shift,_ in NECK_ROWS]


class TestNeckCraft(unittest.TestCase):
    def test_bilateral_raised_bands_and_separate_hollows_without_touching_contacts(self):
        for height,traits in ((1.26,(0.,)*7), (1.60,(-.7,.45,-.4,.4,-.2,.95,.6)),
                              (1.84,(.8,-.25,.4,-.7,.2,-.55,-.6))):
            with self.subTest(height=height,traits=traits):
                old=source(height)
                new,forms=relief(old,height,traits)
                self.assertEqual(len(forms),322)
                self.assertEqual(forms[-2:],(NeckForm(),NeckForm()))
                left,right,low=[],[],[]
                for i,(before,after) in enumerate(zip(old,new,strict=True)):
                    for j,((x,y,z),(a,b,c)) in enumerate(zip(before,after,strict=True)):
                        form=forms[32*i+j]
                        self.assertEqual((x,z),(a,c))
                        self.assertLessEqual(abs(b-y),MAX_OFFSET*height+1e-14)
                        if i not in range(3,8) or y>=-.011*height:
                            self.assertEqual((a,b,c,form),(x,y,z,NeckForm()))
                        if b-y<-.00065*height and abs(x)>.004*height:
                            (left if x<0 else right).append(j)
                        if b-y>.00045*height:
                            low.append(i)
                self.assertGreaterEqual(len(left),3)
                self.assertGreaterEqual(len(right),3)
                self.assertGreaterEqual(len(set(low)),2)

    def test_normalized_shape_scales_and_different_authored_jaw_moves_band(self):
        low,higher=.98,1.94
        traits=(-.4,.33,.2,0.,0.,.6,0.)
        a,aa=relief(source(low),low,traits)
        b,bb=relief(source(higher),higher,traits)
        for pa,pb in zip((y/low for row in a for _,y,_ in row),
                         (y/higher for row in b for _,y,_ in row),strict=True):
            self.assertAlmostEqual(pa,pb,places=14)
        for fa,fb in zip(aa,bb,strict=True):
            self.assertAlmostEqual(fa.offset,fb.offset,places=14)
        self.assertNotEqual(shape(.009,-.032,.811,4,traits),shape(.009,-.032,.811,4,(.6,.33,.2,0.,0.,.6,0.)))

    def test_pigment_recedes_and_warms_with_physical_form_preserves_opacity(self):
        for skin in ((.03,.026,.016,1.),(.37,.19,.09,1.),(.9,.68,.59,1.)):
            with self.subTest(skin=skin):
                self.assertEqual(tint(skin,NeckForm()),skin)
                raised=tint(skin,NeckForm(tendon=1.))
                recessed=tint(skin,NeckForm(hollow=1.))
                self.assertGreater(raised[0],skin[0])
                self.assertLess(recessed[0],skin[0])
                self.assertTrue(all(0.<color<=1. for color in (*raised,*recessed)))
                self.assertEqual(raised[3],1.)
                self.assertEqual(recessed[3],1.)

    def test_invalid_local_shapes_fail_closed(self):
        for mutate in ("height","ring","traits","point"):
            with self.subTest(mutate=mutate):
                height=1.61
                traits=(0.,)*7
                rows=source(height)
                if mutate=="height": height=math.nan
                if mutate=="ring": rows.pop()
                if mutate=="traits": traits=(1.01,)*7
                if mutate=="point": rows[6]=((0.,math.inf,0.),*rows[6][1:])
                with self.assertRaises(ValueError):
                    relief(rows,height,traits)
