"""Measure optical fit boundaries independent of Blender's triangle sampler."""
from pathlib import Path
import math
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from character_face_detail_blender import iris_disc
from character_iris_detail_blender import RADII,SLICES,iris_mesh
from character_pupil_craft import (
    CENTER_CLEARANCE,CLEARANCE, IrisRingFit,MAX_IRIS_SHIFT,MAX_SHIFT,PupilFit,
    IRIS_PROFILE,IRIS_TAG,PROFILE,TAG,
)
from story_pupil_craft import inspect_pupil_craft,perimeter,triangle_indices


def surface(x,z):
    return -.051+.07*x+.035*z+2.*(x*x+z*z)


class TestAuthoredOptics(unittest.TestCase):
    def setUp(self):
        self.pupil,self.pupil_faces=iris_disc(.02,-.051,.012,.0019,.0021)
        self.iris,self.iris_faces,self.palette=iris_mesh((.02,-.051,.012),.0032,.0034,.001,
                                                       "fictional-eye","L",(.076,.112,.083,1.))

    def test_pupil_tracks_the_real_ellipse_without_moving_the_back_shell(self):
        source=tuple(self.pupil)
        def iris(x,z):
            i=(x-.02)/.0019
            j=(z-.012)/.0021
            return -.051+.00038*(i*i+j*j)
        actual=PupilFit(iris).apply(self.pupil)
        self.assertEqual(self.pupil,list(source))
        self.assertEqual(len(actual),122)
        self.assertEqual(len(self.pupil_faces),144)
        for i,(before,after) in enumerate(zip(source,actual,strict=True)):
            self.assertEqual((before[0],before[2]),(after[0],after[2]))
            if i==120 or i<72:
                expected=CENTER_CLEARANCE if i==120 else CLEARANCE[i//24]
                self.assertAlmostEqual(iris(after[0],after[2])-after[1],expected,places=10)
                self.assertLessEqual(abs(after[1]-before[1]),MAX_SHIFT)
            else:
                self.assertEqual(before,after)

    def test_iris_rim_repair_preserves_radial_fibers_where_they_already_clear(self):
        source=tuple(self.iris)
        def ring(x,z):
            i=(x-.02)/.0032
            j=(z-.012)/.0034
            return -.05053+.00045*(i*i+j*j)
        prior_palette=self.palette.copy()
        actual=IrisRingFit(ring).apply(self.iris,SLICES,RADII)
        self.assertEqual(len(actual),1730)
        self.assertEqual(self.iris,list(source))
        self.assertEqual(self.palette,prior_palette)
        moved=0
        preserved=0
        for i,(old,new) in enumerate(zip(source,actual,strict=True)):
            self.assertEqual((old[0],old[2]),(new[0],new[2]))
            if 1440<=i<1728 or i==1729:
                self.assertEqual(old,new)
            else:
                self.assertLessEqual(new[1],old[1])
                radius=0. if i==1728 else RADII[i//96]
                self.assertGreaterEqual(ring(new[0],new[2])-new[1]+1.e-9,.00017-.00005*radius*radius+.000045*radius**4)
                self.assertLessEqual(old[1]-new[1],MAX_IRIS_SHIFT)
                if old[1]==new[1]:preserved+=1
                else:moved+=1
        self.assertGreater(moved,90)
        self.assertGreater(preserved,90)

    def test_bad_iris_bvh_and_excess_shell_shift_fail_without_partial_update(self):
        source=(self.pupil.copy(),self.iris.copy())
        for fitted in (PupilFit(lambda _x,_z:math.nan),PupilFit(lambda _x,_z:-.08)):
            with self.assertRaisesRegex(ValueError,"güvenli temas"):
                fitted.apply(self.pupil)
        with self.assertRaisesRegex(ValueError,"güvenli dış halka"):
            IrisRingFit(lambda _x,_z:-.08).apply(self.iris,SLICES,RADII)
        with self.assertRaisesRegex(ValueError,"özgün pigmentli"):
            IrisRingFit(surface).apply(self.iris,SLICES,RADII[:-2])
        self.assertEqual((self.pupil,self.iris),source)

    def test_portable_perimeter_finds_projected_unique_front_points_only(self):
        x,z=.020,.012
        ring=[(x+.002*math.cos(2.*math.pi*i/24),z+.003*math.sin(2.*math.pi*i/24),.03)
              for i in range(24)]
        shell=ring+[(a,b,c-.001) for a,b,c in ring]+[(x,z,.034)]
        self.assertEqual(sorted(perimeter(shell)),sorted(ring))
        with self.assertRaisesRegex(ValueError,"çevre halkası"):
            perimeter(shell[:-3]+[(x,z+.004,.031)])
        ellipse=[(x+.008*math.cos(2.*math.pi*i/96),z+.008*math.sin(2.*math.pi*i/96),.03)
                 for i in range(96)]
        self.assertEqual(len(perimeter(ellipse,96,max_radius=.012)),96)
        with self.assertRaisesRegex(ValueError,"silueti"):
            perimeter(ellipse)

    def test_portable_scope_rejects_an_isolated_new_attachment_and_leaves_old_untagged(self):
        self.assertFalse(inspect_pupil_craft({},b"",[{"extras":{"aura_portrait_part":"pupil"}}],{},[]))
        for key,tag in [(TAG,PROFILE),(IRIS_TAG,IRIS_PROFILE)]:
            with self.assertRaisesRegex(ValueError,"çifte onaylı"):
                inspect_pupil_craft({},b"",[{"extras":{key:tag}}],{},[])

    def test_portable_triangles_are_exact_bounded_and_distinct(self):
        raw=b"\x00\x00\x01\x00\x02\x00"*60
        doc={"accessors":[{"bufferView":0,"componentType":5123,"count":180,"type":"SCALAR"}],
             "bufferViews":[{"buffer":0,"byteLength":len(raw)}]}
        self.assertEqual(triangle_indices(doc,raw,0,3),[(0,1,2)]*60)
        with self.assertRaisesRegex(ValueError,"paket sınırları"):
            triangle_indices(doc,raw[:-1],0,3)
        with self.assertRaisesRegex(ValueError,"geçersiz nokta"):
            triangle_indices(doc,raw,0,2)


if __name__=="__main__":
    unittest.main()
