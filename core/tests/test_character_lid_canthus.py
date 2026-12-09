"""Measure fit constraint behavior independently of Blender's RNA binding."""
from pathlib import Path
import math
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from character_lid_canthus import Canthus,LIMIT,PROJECTION_LIMIT,contact_depth,PROFILE,RESULT,RETAINED,SUCCESS,TAG
from story_character_lids import has_lid_expression,inspect_lid_canthus


def skin(x,z):
    return .012+x*.02+z*.15+.034*z*z


def fixture(rise=.002):
    # 25 per row, ten rows, two shell surfaces. An unnatural nearby
    # depression crosses the head before a shared actual closing point.
    layers=[]
    for weight in (0.,1.,.50,-.37):
        outline=[]
        for row in range(10):
            for col in range(25):
                x=.020+col*.001
                z=.017-row*.0003+weight*rise*(1.-row/10.)
                depth=skin(x,z)+.0016*math.sin(1.05*(col-2))-.00015*row
                outline.append((x,depth-weight*.00055,z))
        layers.append(tuple(outline+[(x,y+.0012,z) for x,y,z in outline]))
    return tuple(layers)


def offsets(before,after):
    return tuple(tuple(b[1]-a[1] for a,b in zip(u,v,strict=True))
                 for u,v in zip(before,after,strict=True))


class TestCanthus(unittest.TestCase):
    def setUp(self):
        self.basis=fixture()
        self.result=Canthus(skin).fit(self.basis)
        self.edits=offsets(self.basis,self.result.layers)

    def test_depth_only_thick_editable_shell_and_unaffected_attachment(self):
        self.assertGreater(self.result.adjusted,45)
        for k,layer in enumerate(self.basis):
            for i,(before,after) in enumerate(zip(layer,self.result.layers[k],strict=True)):
                row,col=divmod(i%250,25)
                self.assertEqual((before[0],before[2]),(after[0],after[2]))
                self.assertLessEqual(abs(self.edits[k][i]), LIMIT+1.e-10)
                if 250<=i:
                    self.assertAlmostEqual(self.edits[k][i],self.edits[k][i-250],14)
                if row>=7 or col>=10:
                    self.assertEqual(before,after)

    def test_fits_interior_phases_without_moving_shared_fully_closed_aperture(self):
        measured=[]
        for t in (0.,.20,.43,.63,.82,1.):
            for row in range(7):
                contour=[contact_depth(row,c,t) for c in range(10)]
                self.assertEqual(contour,sorted(contour,reverse=True))
                self.assertTrue(all(abs(p)<=PROJECTION_LIMIT for p in contour))
                self.assertEqual(sum((a>0)!=(b>0) for a,b in zip(contour,contour[1:])),1)
                if row==3:
                    measured.append(next(i for i,v in enumerate(contour) if v<0))
        self.assertEqual(measured,sorted(measured,reverse=True))
        self.assertGreaterEqual(measured[0]-measured[-1],3)
        for i in (*range(25),*range(250,275)):
            self.assertEqual(self.result.layers[1][i],self.basis[1][i])

    def test_morphs_keep_forward_transport_without_touching_squint_and_widen_deltas(self):
        for i in range(500):
            original_direction=self.basis[0][i][1]-self.basis[1][i][1]
            new_direction=self.result.layers[0][i][1]-self.result.layers[1][i][1]
            self.assertGreater(new_direction,0.)
            self.assertGreaterEqual(new_direction+1.e-12,.02*original_direction)
            self.assertAlmostEqual(self.edits[0][i],self.edits[2][i],14)
            self.assertAlmostEqual(self.edits[0][i],self.edits[3][i],14)

    def test_outlying_shape_is_bounded_and_invalid_samples_fail_without_edit(self):
        clipped=Canthus(lambda x,z:skin(x,z)+.038).fit(self.basis)
        self.assertGreater(clipped.clipped,50)
        self.assertLessEqual(max(abs(c) for row in offsets(self.basis,clipped.layers) for c in row),LIMIT+1.e-10)
        with self.assertRaisesRegex(ValueError,"fiziksel ten"):
            Canthus(lambda x,z:math.nan).fit(self.basis)
        with self.assertRaisesRegex(ValueError,"dört"):
            Canthus(skin).fit(self.basis[:2])
        self.assertEqual(self.basis,fixture())


def scoped_node(side,role="lower",was_fit=True):
    return {"mesh":0, "extras":{
        "aura_lid_role":role,"aura_face_side":side,
        "aura_lid_attachment":"tene-oturan-kapak-1","aura_blink_seal":"birlesen-kirpik-cizgisi-1",
        **({TAG:PROFILE,RESULT:SUCCESS} if was_fit else {RESULT:RETAINED}),
    }}


class TestPortableScope(unittest.TestCase):
    def setUp(self):
        self.rig={"aura_face_craft":"ten-mimik-1"}
        self.pair=[scoped_node("L"),scoped_node("R")]

    def test_accepts_paired_tag_and_retained_variant_only_on_bound_lower(self):
        self.assertTrue(has_lid_expression({"nodes":self.pair,"meshes":[]}))
        inspect_lid_canthus(self.pair,self.rig,self.pair)
        self.pair[1]=scoped_node("R",was_fit=False)
        inspect_lid_canthus(self.pair,self.rig,self.pair)

    def test_archived_without_tag_unchanged(self):
        self.assertFalse(has_lid_expression({"nodes":[{"extras":{}}],"meshes":[]}))
        inspect_lid_canthus([],{},[])

    def test_malformed_origin_imports_and_provenance_never_pass(self):
        with self.assertRaisesRegex(ValueError,"çifte onaylı"):
            inspect_lid_canthus(self.pair,{},self.pair)
        for forgery in (scoped_node("R","upper"),scoped_node("R","sclera"),scoped_node("R","lash")):
            with self.subTest(forgery=forgery),self.assertRaisesRegex(ValueError,"iki çifte onaylı"):
                inspect_lid_canthus([self.pair[0],forgery],self.rig,self.pair)
        for k in (TAG,"aura_lid_attachment","aura_blink_seal",RESULT):
            node=scoped_node("R")
            node["extras"][k]="uydurma"
            with self.subTest(k=k),self.assertRaisesRegex(ValueError,"geometri durumu"):
                inspect_lid_canthus([self.pair[0],node],self.rig,[self.pair[0],node])


if __name__=="__main__":
    unittest.main()
