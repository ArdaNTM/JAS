"""Resumable local geometry and evidence regression checks for the selected portrait."""
from collections import Counter
import math
from pathlib import Path
import struct
import sys
import unittest

CORE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(CORE/"scripts"))
from character_ear_craft import (
    ANCHORS,BACK,FRONT,REGIONS,SIDES,TAG,Profile,color_at,ear_hair_clearance,
    landmarks,shell,topology,
)
from character_ear_evidence import _index_triangles, _on_shell, _sample_bins, _world, plain_pigment_material
from story_character_face_craft import has_face_craft


def triangulate(faces):
    return [(f[0],f[i],f[i+1]) for f in faces for i in range(1,len(f)-1)]


class EarGeometryTest(unittest.TestCase):
    def test_existing_authored_ear_finish_has_exactly_one_opaque_color_source(self):
        material={"pbrMetallicRoughness":{"metallicFactor":0,"roughnessFactor":.67}}
        plain_pigment_material(material)
        pbr=material["pbrMetallicRoughness"]
        pbr["baseColorFactor"]=[1,1,1,1]
        plain_pigment_material({**material,"alphaMode":"OPAQUE"})
        for value in ([1.,.75,1.,1.],[1,1,1,0],[1,1,1,True],[1,1,1],(1,1,1,1)):
            with self.subTest(value=value), self.assertRaisesRegex(ValueError,"ikinci bir temel renk"):
                plain_pigment_material({"pbrMetallicRoughness":{**pbr,"baseColorFactor":value}})
        for alpha in ("BLEND","MASK"):
            with self.subTest(alpha=alpha), self.assertRaisesRegex(ValueError,"opak"):
                plain_pigment_material({**material,"alphaMode":alpha})
        for altered in ({"baseColorTexture":{"index":0}},{"roughnessFactor":.49},
                        {"roughnessFactor":math.nan},{"metallicFactor":.01}):
            with self.subTest(altered=altered), self.assertRaisesRegex(ValueError,"nokta boyası"):
                plain_pigment_material({"pbrMetallicRoughness":{**pbr,**altered}})

    def profile(self,side=1):
        traits=(0.,-.23,.16,.09,-.13,.37,.45)
        return Profile.from_portrait(.055,1.08,traits,side)

    def test_upward_outer_rim_real_inset_and_separate_bilateral_flare(self):
        full=[]
        for sign in (-1,1):
            profile=self.profile(sign)
            points,faces=shell(profile,sign)
            self.assertEqual(len(points),SIDES*(len(FRONT)+len(BACK))+2)
            evidence=topology([_world(row.coord,1.54) for row in points],triangulate(faces))
            self.assertEqual(evidence[:2],(578,1152))
            self.assertGreater(evidence[2],2e-6)
            cuts=landmarks(profile,sign)
            self.assertGreater((cuts["kivrim"][0]-cuts["canak"][0])*sign,.0041)
            self.assertGreater((cuts["canak"][0]-cuts["arka-bag"][0])*sign,.009)
            self.assertGreater(cuts["kivrim"][2]-cuts["meme"][2],.030)
            self.assertLess(cuts["cikinti"][1],cuts["canak"][1])
            self.assertGreater(cuts["ic-kavis"][2]-cuts["canak"][2],.012)
            self.assertGreater(max(p.coord[0]*sign for p in points),profile.center_x+.005)
            self.assertLess(min(p.coord[0]*sign for p in points),profile.center_x-.006)
            full.append((evidence[2],cuts))
        self.assertNotEqual(full[0][0],full[1][0])
        self.assertNotEqual(full[0][1]["kivrim"][2],full[1][1]["kivrim"][2])

    def test_thickness_and_order_do_not_depend_on_a_specific_hair_plan(self):
        for factor in (-1.,0.,1.):
            for sign in (-1,1):
                for height in (.8,1.54,2.4):
                    traits=tuple([factor]*7)
                    profile=Profile.from_portrait(.055,1.+.12*factor,traits,sign)
                    recognized=Profile.from_setting(profile.encoded())
                    self.assertEqual(recognized,profile)
                    points,faces=shell(profile,sign)
                    verts=[_world(sample.coord,height) for sample in points]
                    result=topology(verts,triangulate(faces))
                    self.assertGreater(result[2],1e-6)
                    # Verify every feature region is defined through editable
                    # weights on the same contiguous geometry, not a separable insert.
                    counts=Counter()
                    for point in points:
                        for i,weight in enumerate(point.region):
                            self.assertTrue(math.isfinite(weight) and 0<=weight<=1)
                            if weight>.1:
                                counts[REGIONS[i]]+=1
                    self.assertEqual(len(counts),6)
                    self.assertGreater(min(counts.values()),5)

    def test_tags_do_not_let_an_unselected_asset_impersonate_face_art(self):
        for marker in (TAG,ANCHORS):
            self.assertTrue(has_face_craft({"nodes":[{"extras":{marker:"wrong"}}]}))
        self.assertFalse(has_face_craft({"nodes":[{"extras":{"aura_portrait_part":"ear"}}]}))

    def test_tamper_detects_reversed_duplicated_unclosed_and_flat_triangle(self):
        points,faces=shell(self.profile(),1)
        p=[_world(row.coord,1.54) for row in points]
        tris=triangulate(faces)
        self.assertEqual(topology(p,tris)[0],len(p))
        edits=(
            [tuple(reversed(t)) for t in tris],
            [*tris,tris[0]],
            tris[1:],
            [(-1,1,2),*tris[1:]],
            [tuple(reversed(tris[0])),*tris[1:]],
        )
        for operation in edits:
            with self.assertRaises(ValueError):
                topology(p,operation)
        with self.assertRaises(ValueError):
            topology([(0.,0.,0.),(1.,1.,1.),(2.,2.,2.)],[(0,1,2)])

    def test_glb_rounding_tolerates_quantization_not_removed_relief(self):
        points,_=shell(self.profile(),1)
        exact=[_world(spot.coord,1.36) for spot in points]
        rounded=[tuple(struct.unpack("<fff",struct.pack("<fff",*v))) for v in exact]
        bins=_sample_bins(rounded)
        for target in exact:
            self.assertTrue(_on_shell(target,bins))
        probe=exact[18]
        self.assertFalse(_on_shell((probe[0]-.001,probe[1],probe[2]),bins))

    def test_tuck_keeps_frontal_forehead_crown_and_nape_unmoved(self):
        for original in ((.058,-.044,-.040),(-.058,.050,-.034),(-.055,0.,.04),(.020,.001,-.05)):
            self.assertEqual(ear_hair_clearance(original,1.1),original)
        inside=(.052,.0015,-.05)
        edited=ear_hair_clearance(inside,1.1)
        self.assertEqual(edited[:2],inside[:2])
        self.assertGreater(edited[2],.012)
        self.assertLess(edited[2],-.014+.027*1.1)
        # Mirrored control and no flip of the local guide under continuous tucking.
        self.assertAlmostEqual(ear_hair_clearance((-.052,.0015,-.05),1.1)[2],edited[2])
        path=[ear_hair_clearance((.045,.011,z/1000),1.1)[2] for z in range(-65,31)]
        self.assertTrue(all(b>a for a,b in zip(path,path[1:])))

    def test_color_keeps_opacity_and_material_can_contain_deep_skin_colors(self):
        points,_=shell(self.profile(),1)
        for ink in ((.030,.018,.017,1.),(.36,.1,.07,1.),(.67,.47,.35,1.)):
            rendered=[color_at(point.pigment,ink) for point in points]
            self.assertGreaterEqual(len({tuple(round(v,3) for v in c) for c in rendered}),23)
            self.assertGreater(max(c[0] for c in rendered)-min(c[0] for c in rendered),.017)
            self.assertTrue(all(c[3]==1. and all(.014<=v<=.96 for v in c[:3]) for c in rendered))

    def test_portable_indices_are_bounded_typed_and_only_read_the_selected_view(self):
        for mode,fmt in [(5121,"B"),(5123,"H"),(5125,"I")]:
            raw=struct.pack("<"+fmt*6,0,1,2,2,3,0)
            data={"accessors":[{"type":"SCALAR","count":6,"componentType":mode,"bufferView":0}],
                  "bufferViews":[{"buffer":0,"byteLength":len(raw)}]}
            self.assertEqual(_index_triangles(data,raw,0,4),[(0,1,2),(2,3,0)])
            for entry in ("sparse","normalized"):
                data["accessors"][0][entry]=True
                with self.assertRaises(ValueError):
                    _index_triangles(data,raw,0,4)
                data["accessors"][0].pop(entry)
            with self.assertRaises(ValueError):
                _index_triangles(data,raw[:-1],0,4)
            with self.assertRaises(ValueError):
                _index_triangles(data,raw,0,3)

    def test_profile_measurement_insists_on_known_integer_and_closed_side(self):
        candidate=self.profile()
        for bad in ([1,2,3,4],list(candidate.encoded())[:3],["55000",1000000,1000000,0],
                    [55000,True,1000000,0],{"x":55000}):
            with self.assertRaises(ValueError):
                Profile.from_setting(bad)
        with self.assertRaises(ValueError):
            shell(candidate,True)
        with self.assertRaises(ValueError):
            shell(candidate,0)


if __name__=="__main__":
    unittest.main()
