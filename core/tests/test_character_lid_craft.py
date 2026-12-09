"""Parametric bounds for physical eyes, never a texture projected on the face."""
import itertools
import math
from pathlib import Path
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from character_face_detail_blender import grid_shell
from character_lid_craft import BANDS, COLUMNS, THICKNESS, OrbitalRoll, authored_rows


def front(x,z):
    return -.060+3.1*x*x+1.25*(z+.028)**2


def aperture(u,v):
    x=.024+.015*u
    z=.011+.0023*u
    lens=max(0.,1.-u*u)**.74
    return x,front(x,z)-.0006-.0031*lens,z+(-.0043+.0108*v)*max(.028,lens)


def stock(u,f,upper):
    x,y,z=aperture(u,float(upper))
    lens=max(0.,1.-u*u)**.74
    z+=(.006 if upper else -.0045)*(.16+.84*lens)*f
    return x,(y-.00052)*(1.-f)+(front(x,z)-.00035)*f,z


def joint_edges(faces):
    uses={}
    for face in faces:
        for i,j in zip(face,(*face[1:],face[0]),strict=True):
            edge=tuple(sorted((i,j)))
            uses[edge]=uses.get(edge,0)+1
    return uses


class OriginalOrbitalRollTest(unittest.TestCase):
    def test_exact_canthus_aperture_and_skin_boundary(self):
        for traits in itertools.product((-1.,1.),repeat=7):
            for side,upper in itertools.product((-1,1),(False,True)):
                surface=OrbitalRoll.from_traits(upper,traits,side)
                self.assertEqual(surface.region,"ust" if upper else "alt")
                for i in range(COLUMNS):
                    u=i/12-1.
                    for f in BANDS:
                        made=surface.site(u,f,aperture,front)
                        before=stock(u,f,upper)
                        self.assertAlmostEqual(made[0],before[0],14)
                        self.assertAlmostEqual(made[2],before[2],14)
                        self.assertLess(abs(made[1]-before[1]),.0017)
                        if i in (0,COLUMNS-1) or f in (0.,1.):
                            for a,b in zip(made,before,strict=True):
                                self.assertAlmostEqual(a,b,13)

    def test_physical_roll_and_recess_not_only_color(self):
        for upper in (True,False):
            model=OrbitalRoll.from_traits(upper,(0.,)*7,1)
            midpoint=.27
            trough=.62
            near=model.site(0.,midpoint,aperture,front)
            recess=model.site(0.,trough,aperture,front)
            self.assertLess(near[1],stock(0.,midpoint,upper)[1]-(.0010 if upper else .00065))
            self.assertGreater(recess[1],stock(0.,trough,upper)[1]+(.00061 if upper else .00026))
            self.assertGreater(abs(near[1]-recess[1]),.0020 if upper else .00145)
            for i,quad in enumerate(authored_rows(model,aperture,front)):
                self.assertEqual(len(quad),COLUMNS)
                self.assertTrue(all(b[0]>a[0] for a,b in zip(quad,quad[1:])))
                if i:
                    former=authored_rows(model,aperture,front)[i-1]
                    self.assertTrue(all((b[2]-a[2])*model.direction>0 for a,b in zip(former,quad,strict=True)))

    def test_shell_is_closed_positive_and_gives_editable_front_back_points(self):
        for upper in (True,False):
            profile=OrbitalRoll.from_traits(upper,(0.,)*7,1)
            points,faces=grid_shell(authored_rows(profile,aperture,front),THICKNESS)
            self.assertEqual(len(points),500)
            self.assertEqual(set(joint_edges(faces).values()),{2})
            n=len(points)//2
            for a,b in zip(points[:n],points[n:],strict=True):
                self.assertAlmostEqual(b[1]-a[1],THICKNESS,14)
            self.assertTrue(all(len(set(face))==4 for face in faces))

    def test_wet_edge_and_crease_gently_return_to_different_source_skin_tones(self):
        bases=((.14,.075,.05,1.),(.285,.128,.081,1.),(.56,.31,.21,1.))
        for upper in (False,True):
            roll=OrbitalRoll.from_traits(upper,(0.,)*7,1)
            for skin in bases:
                prior=(.34,.12,.08,1.)
                for u,f in itertools.product((-1.,-.6,0.,.6,1.),BANDS):
                    color=roll.pigment(u,f,skin,prior)
                    self.assertTrue(all(math.isfinite(x) and 0<=x<=1 for x in color))
                    self.assertEqual(color[3],1.)
                    if u in (-1.,1.) or f==1.:
                        self.assertEqual(color,skin)
                a=roll.pigment(0.,.09,skin,prior)
                b=roll.pigment(0.,.62,skin,prior)
                self.assertGreater(math.dist(a,b),.016)
                self.assertGreater(math.dist(b,skin),.019)

    def test_malformed_dimensions_cannot_enter_new_geometry(self):
        for traits in ((0.,)*6,(0.,)*8,(float("nan"),)*7,(1.001,)*7):
            with self.assertRaises(ValueError):
                OrbitalRoll.from_traits(True,traits,1)
        with self.assertRaises(ValueError):
            OrbitalRoll.from_traits(True,(0.,)*7,0)
        profile=OrbitalRoll.from_traits(False,(0.,)*7,1)
        for u,f in ((1.001,.3),(-1.5,.4),(.1,-.005),(.9,1.012),(float("nan"),0.)):
            with self.assertRaises(ValueError):
                profile.site(u,f,aperture,front)


if __name__=="__main__":
    unittest.main()
