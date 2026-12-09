"""Deterministic original component topology and bounded pose envelope."""
import itertools
import math
from pathlib import Path
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from character_lip_craft import MouthProfile
from character_dialogue_blender import CURVES
from character_oral_craft import dental_row, gingiva, inner, palate, scene_point


def front(x,z):
    return -.060+3.1*x*x+2.25*(z+.028)**2


def manifold(mesh):
    uses={}
    for face in mesh.faces:
        if len(set(face))<3:
            return False
        for edge in zip(face,(*face[1:],face[0]),strict=True):
            pair=tuple(sorted(edge))
            uses[pair]=uses.get(pair,0)+1
    return set(uses.values())=={2}


def signed_volume(vertices,faces):
    volume=0.
    for face in faces:
        ax,ay,az=vertices[face[0]]
        for k in range(1,len(face)-1):
            bx,by,bz=vertices[face[k]]
            cx,cy,cz=vertices[face[k+1]]
            volume+=ax*(by*cz-bz*cy)+ay*(bz*cx-bx*cz)+az*(bx*cy-by*cx)
    return volume/6.


class OriginalOralCraftTest(unittest.TestCase):
    def test_components_are_distinct_closed_and_match_their_palette(self):
        teeth=tuple(dental_row())
        self.assertEqual(len(teeth),8)
        previous=-1.
        for tooth in teeth:
            self.assertTrue(manifold(tooth))
            self.assertGreater(min(p.u for p in tooth.samples),previous)
            self.assertGreater(signed_volume([tuple(p) for p in tooth.samples],tooth.faces),0.)
            previous=max(p.u for p in tooth.samples)
            self.assertEqual({p.region for p in tooth.samples},{"dis"})
            self.assertGreater(len({p.paint for p in tooth.samples}),20)
        gum=gingiva(); tongue=palate()
        for leaf,region in ((gum,"dis-eti"),(tongue,"dil")):
            self.assertTrue(manifold(leaf))
            self.assertEqual({p.region for p in leaf.samples},{region})
            self.assertGreater(signed_volume([tuple(p) for p in leaf.samples],leaf.faces),0.)
        full=inner()
        self.assertEqual(len(full.samples),770)
        self.assertLess(len(full.faces),900)
        self.assertTrue(manifold(full))

    def test_no_hidden_or_inverted_oral_components_over_trait_bounds(self):
        samples=inner().samples
        # The geometry is fictional and bounded; spans move with the profile,
        # not with any external identifier or scan.
        for traits in itertools.product((-1.,1.),repeat=7):
            profile=MouthProfile.from_traits(traits)
            for moving in [(1.,0.,0.),*CURVES.values()]:
                width,gap,pout=moving
                for sample in samples[::4]:
                    x,y,z=scene_point(sample,profile,front,moving)
                    _,seam,bell=profile.outline(sample.u)
                    depth=front(x,z)-y-pout*bell
                    self.assertLess(abs(x),.019)
                    self.assertTrue(.00025<depth<.00231)
                    self.assertTrue(all(math.isfinite(v) for v in (x,y,z)))
                    if gap<.0005:
                        self.assertLess(abs(z-seam),.00010)
                        self.assertLess(depth,.0010)
                    else:
                        self.assertLess(abs(z-seam),gap*.70)

    def test_open_teeth_and_tongue_have_independent_depth(self):
        p=MouthProfile.from_traits((0.,)*7)
        for word,motion in CURVES.items():
            for component in (*dental_row(),gingiva(),palate()):
                points=[scene_point(s,p,front,motion) for s in component.samples]
                # +local relief maps to local negative Y. Flip winding exactly
                # once, and no open pose may flatten the physical component.
                self.assertGreater(signed_volume(points,[f[::-1] for f in component.faces]),0.)
        a=CURVES["a"]; oral=inner()
        tooth=[scene_point(s,p,front,a) for s in oral.samples if s.region=="dis"]
        tongue=[scene_point(s,p,front,a) for s in oral.samples if s.region=="dil"]
        self.assertGreater(min(pt[2] for pt in tooth)-max(pt[2] for pt in tongue),.0012)
        self.assertGreater(max(pt[1] for pt in tooth)-min(pt[1] for pt in tooth),.0005)
        with self.assertRaises(ValueError):
            scene_point(oral.samples[0],p,front,(1.,.04,0.))


if __name__=="__main__":
    unittest.main()
