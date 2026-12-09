"""Small geometry checks in addition to the actual reopened Blender rig."""
import unittest

from character_blink_craft import Blink,MAX_CUSP


def case(handed):
    seal=Blink(.024*handed,.015,handed,.0023,.011)

    def aperture(u,v):
        curve=max(0.,1.-u*u)**.74
        return (seal.center+handed*seal.width*u, -.051-.0049*curve+.0013*abs(2*v-1)**2*curve,
                seal.z0+seal.tilt*u+(-.0043+.0108*v)*max(curve,.028))
    return seal,aperture


class TestBlinkCraft(unittest.TestCase):
    def test_middle_orbit_converges_with_bounded_physical_interleave(self):
        for side in (-1,1):
            seal,aperture=case(side)
            for i in range(-10,11):
                u=i/12
                with self.subTest(side=side,u=u):
                    up=aperture(u,1.)
                    down=aperture(u,0.)
                    initial_upper=(up[0],up[1]-.00052,up[2])
                    initial_lower=(down[0],down[1]-.00052,down[2])
                    lead=seal.lid(initial_upper,aperture,True)
                    follow=seal.lid(initial_lower,aperture,False)
                    self.assertEqual(lead[0],follow[0])
                    self.assertAlmostEqual(lead[1],follow[1],places=13)
                    self.assertGreater(initial_upper[2]-initial_lower[2],.004)
                    self.assertLessEqual(follow[2]-lead[2],2*MAX_CUSP+1e-14)
                    self.assertGreater(follow[2]-lead[2],0.)
                    self.assertLess(lead[1],initial_upper[1]-.001)

    def test_corner_outer_skirt_remains_unchanged_under_both_lid_poses(self):
        seal,aperture=case(1)
        for upper in (True,False):
            span=.006 if upper else .0045
            v=1. if upper else 0.
            direction=1. if upper else -1.
            for u in (-1.,-.64,0.,.78,1.):
                x,y,z=aperture(u,v)
                curve=max(0.,1.-u*u)**.74
                point=x,y+.001,z+direction*span*(.16+.84*curve)
                result=seal.lid(point,aperture,upper)
                for a,b in zip(point,result,strict=True):
                    self.assertAlmostEqual(a,b,places=14)

    def test_lash_motion_and_rear_shell_follow_same_editable_foreground_arc(self):
        seal,aperture=case(-1)
        for u in (-.7,0.,.73):
            x,y,z=aperture(u,1.)
            rim=seal.lid((x,y-.00052,z),aperture,True)
            rear=seal.lid((x,y+.00068,z),aperture,True)
            lash=seal.lashes((x,y-.00075,z+.00005),aperture)
            self.assertAlmostEqual(rim[2],rear[2],places=14)
            self.assertAlmostEqual(lash[2]-rim[2],.00005,places=14)
            self.assertAlmostEqual(rim[1]-lash[1],.00023,places=14)
            self.assertAlmostEqual(rear[1]-rim[1],.0012,places=14)

    def test_bad_geometry_cannot_be_bound(self):
        for params in ((.024,.001,1,.0023,.011),(.024,.015,-1,.0023,.011),
                       (.024,.015,1,.021,.011),(.024,.015,1,.0023,float("nan"))):
            with self.assertRaises(ValueError):
                Blink(*params)
