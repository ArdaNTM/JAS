"""Small mathematical sentinels evaluated with Blender's genuine geometry API."""
from __future__ import annotations

from pathlib import Path
import math
import sys
from mathutils import Vector

SCRIPTS=Path(__file__).resolve().parents[1]/"scripts"
sys.path.insert(0,str(SCRIPTS))
sys.path.insert(0,str(Path(__file__).resolve().parent))
from character_hair_attachment import _trim_taper, visible_overlap
from verify_story_hair_attachment_cases import main_probe, negative

class Flat:
    def __init__(self,front=True):
        self.admits=front

    def vector(self,p):
        return Vector(p)

    def signed(self,p):
        return .01 if self.admits else -.01


def chronological_taper():
    h=1.54
    samples=[((.004*i,.00035*i**1.4,.001*i**.64),None,i/18.) for i in range(19)]
    selected=list(_trim_taper(Flat(),samples,h))
    assert len(selected)>=4
    for candidate in selected:
        prefix=len(samples)-7
        assert candidate[:prefix]==samples[:prefix] and len(candidate)==len(samples)
        assert [x[2] for x in candidate]==[x[2] for x in samples]
        assert all(candidate[i][0][0]<candidate[i+1][0][0] for i in range(len(candidate)-1))
        final_step=math.dist(candidate[-1][0],samples[-1][0])
        assert .00096*h<final_step<.00481*h
        # The nearer stop is affine on one already authored segment.
        last=Vector(candidate[-1][0])
        close=False
        for a,b in zip(samples,samples[1:]):
            left,right=Vector(a[0]),Vector(b[0])
            axis=right-left
            weight=(last-left).dot(axis)/axis.length_squared
            if 0.<=weight<=1. and (left.lerp(right,weight)-last).length<1.e-7:
                close=True
        assert close
    assert not list(_trim_taper(Flat(),samples[:6],h))
    frozen=[((0.,0.,0.),None,it) for it in range(19)]
    assert not list(_trim_taper(Flat(),frozen,h))


def real_visible_witness():
    # Two synthetic triangles intersect away from their neighbors; all other
    # indices are placeholders to exercise the exact real ring indexing rule.
    # This is not a render claim or a substitute for delivered .blend checks.
    points=[(25.,21.,9.)]*64
    points[0:3]=[(-.013,-.012,0.),(.014,-.011,0.),(0.,.019,0.)]
    points[24:27]=[(0.,-.017,-.015),(0.,-.017,.015),(0.,.013,.003)]
    triangles=[(0,1,2),(24,25,26)]
    cap=Flat()
    assert visible_overlap((points,[]),8,cap,cap,1.54,triangles=triangles)==1
    assert visible_overlap((points,[]),8,Flat(False),cap,1.54,triangles=triangles)==0
    assert visible_overlap((points,[]),8,cap,Flat(False),1.54,triangles=triangles)==0
    # A true crossing topologically in the adjacent guide neighborhood is
    # not a distant twist: neighboring cap triangle edges share a seam.
    adjacent=points[:]
    adjacent[8:11]=points[24:27]
    assert visible_overlap((adjacent,[]),8,cap,cap,1.54,triangles=[(0,1,2),(8,9,10)])==0


def main():
    chronological_taper()
    real_visible_witness()
    for height in (.8,1.54,2.4):
        for side in (-.11,math.pi+.16):
            main_probe(height,side)
    negative()
    print("AURA_HAIR_NEIGHBORHOOD_BOUNDS_OK: uç eğrisi sırası, görünür gerçek kesişim, altı fiziksel sınır ve geçersiz girdiler.")


if __name__=="__main__":
    main()
