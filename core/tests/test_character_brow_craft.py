"""Small deterministic tests in addition to the real Blender/Godot rigs."""
from collections import Counter
import math
import unittest

from character_brow_craft import Brow,COLUMNS,MAX_RISE,ROWS,THICKNESS,raise_attached
from story_character_brows import BROW_TARGETS,brow_point


def front(x,z):
    return -.051+.22*abs(x)+.00060*math.sin(200*z)


def profile(side=1, variation=(.62,-.31,.76,.14,-.50,.24,.15)):
    return Brow(side*.023,.016,side,.004,.0015,variation)


class TestAuthoredBrow(unittest.TestCase):
    def test_sculpted_brow_is_one_thin_skinned_ready_closed_surface(self):
        for side in (-1,1):
            with self.subTest(side=side):
                model=profile(side)
                points,faces,fields=model.geometry(front)
                length=COLUMNS*len(ROWS)
                self.assertEqual(len(points),2*length)
                self.assertEqual(len(fields),len(points))
                self.assertEqual(len(faces),2*len(ROWS)*COLUMNS-2)
                edges=Counter(tuple(sorted((a,b))) for face in faces
                              for a,b in zip(face,(*face[1:],face[0]),strict=True))
                self.assertEqual(set(edges.values()),{2})
                for i,point in enumerate(points[:length]):
                    x,y,z=point
                    a,b,c=points[i+length]
                    self.assertEqual((x,z),(a,c))
                    self.assertAlmostEqual(b-y,THICKNESS,places=14)
                    self.assertGreater(y-front(x,z),-MAX_RISE)
                    self.assertLess(y-front(x,z),0.)
                    self.assertGreater(b-front(x,z),0.)

    def test_true_attachment_for_all_three_independent_movement_fields(self):
        for side in (-1,1):
            model=profile(side)
            points,_,_=model.geometry(front)
            for x,y,z in points:
                offsets=([raise_attached((x,y,z),front)]+
                         [brow_point((x,y,z),model.center,model.width,side,title,front)
                          for title in BROW_TARGETS])
                for a,b,c in offsets:
                    self.assertAlmostEqual(b-front(a,c),y-front(x,z),places=13)
            i=2*COLUMNS+3
            expression=[brow_point(points[i],model.center,model.width,side,title,front)
                        for title in BROW_TARGETS]
            self.assertLess(expression[0][2],points[i][2])
            self.assertGreater(expression[1][2],points[i][2])

    def test_asymmetric_grain_and_fiber_taper_not_an_alpha_cutout(self):
        left,right=profile(-1),profile(1)
        tones=[]
        for i in range(COLUMNS):
            t=i/(COLUMNS-1)
            fields=[right.section(t,f) for f in ROWS]
            self.assertTrue(all(.00021<=f.depth<=MAX_RISE for f in fields))
            tones.extend(right.pigment((.04,.02,.012,1.),(.43,.17,.08,1.),f) for f in fields)
        self.assertNotEqual(left.section(.31,.43),right.section(.31,.43))
        self.assertLess(right.section(.42,0.).depth,right.section(.42,.51).depth)
        self.assertGreater(len({tuple(round(v,3) for v in c) for c in tones}),20)
        self.assertTrue(all(c[3]==1. and max(c[0:3])<.2 for c in tones))

    def test_approval_scope_geometry_fails_closed_for_invalid_local_input(self):
        for reconstruct in (
            lambda:Brow(.01,.017,1,.003,.001,(0.,)*7),
            lambda:Brow(.023,.017,-1,.003,.001,(0.,)*7),
            lambda:Brow(.023,.017,1,.003,.005,(0.,)*7),
            lambda:Brow(.023,.017,1,.003,.001,(float('nan'),)*7),
            lambda:profile().geometry(lambda _x,_z:0.),
            lambda:profile().geometry(lambda _x,_z:-math.inf)):
            with self.assertRaises(ValueError):
                reconstruct()
