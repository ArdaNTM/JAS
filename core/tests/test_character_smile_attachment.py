"""Small analytic checks independent of Blender player and source fixtures."""
import math
import unittest

from character_smile_attachment import MAX_SHIFT,SmileSurface
from story_smile_attachment import FrontTriangles


class TestFittedSmile(unittest.TestCase):
    def test_curved_static_and_smiling_skin_preserve_each_local_depth(self):
        def neutral(x,z):return -.048+.13*abs(x)+.056*(z+.035)
        def expressive(x,z):return neutral(x,z)-.0034*math.exp(-((abs(x)-.02)/.012)**2)
        fit=SmileSurface(neutral,expressive)
        for x in (-.023,-.012,0.,.011,.020):
            for z in (-.043,-.034,-.027):
                y=neutral(x,z)-.00148
                dx=.027*x
                lift=.0056*(abs(x)/.025)**1.4
                a,b,c=fit.follow((x,y,z),dx,lift)
                self.assertAlmostEqual(a,x+dx,places=14)
                self.assertAlmostEqual(c,z+lift,places=14)
                self.assertAlmostEqual(b-expressive(a,c),y-neutral(x,z),places=14)
                self.assertLess(abs(b-y),MAX_SHIFT)

    def test_real_open_or_mid_lip_thickness_is_not_flattened(self):
        def neutral(x,z):return -.048+.10*abs(x)
        def expression(x,z):return -.047+.13*abs(x)
        fit=SmileSurface(neutral,expression)
        point=(.019,-.051,-.032)
        under=(point[0],point[1]+.00112,point[2])
        above=fit.follow(point,.0006,.0029)
        below=fit.follow(under,.0006,.0029)
        self.assertAlmostEqual(below[1]-above[1],.00112,places=14)

    def test_unmeasurable_anchor_fails_closed(self):
        valid=(.019,-.051,-.032)
        model=SmileSurface(lambda _u,_v:-.045,lambda _u,_v:-.030)
        with self.assertRaises(ValueError):
            model.follow(valid,0.,.001)
        model=SmileSurface(lambda _u,_v:-.045,lambda _u,_v:-.044)
        for point,dx,dz in ((valid,.11,.001),(valid,0.,.11),((.02,math.nan,-.03),0.,0.)):
            with self.subTest(point=point,dx=dx,dz=dz),self.assertRaises(ValueError):
                model.follow(point,dx,dz)

    def test_portable_skin_query_uses_front_of_actual_triangles(self):
        plane=[(0.,1.4,.066),(.03,1.4,.072),(0.,1.43,.075)]
        back=[(x,y,z-.025) for x,y,z in plane]
        field=FrontTriangles(plane+back,((0,1,2),(3,4,5)))
        self.assertAlmostEqual(field.at(.010,1.410),.071,places=7)
        with self.assertRaises(ValueError):
            field.at(.10,1.42)
