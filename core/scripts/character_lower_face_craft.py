"""Restrained original lower-face skin sculpture on the existing fitted loft.

The two smile-side depressions, malar pads, and sublabial break are true
displacements along the local forward/back axis. This edit cannot move
vertices in the reserved central mouth, eyes, hair-bearing or neck regions.
It samples only the existing fictional portrait's bounded shape traits.
"""
from __future__ import annotations

from dataclasses import dataclass
import math

PROFILE="yanak-ve-cene-1"
TAG="aura_lower_face_relief"
Point=tuple[float,float,float]
RGBA=tuple[float,float,float,float]
MAX_RELIEF=.0032


def gaussian(x,mean,scale):
    return math.exp(-((x-mean)/scale)**2)


def ramp(x,lo,hi):
    t=min(1.,max(0.,(x-lo)/(hi-lo)))
    return t*t*(3.-2.*t)


def window(x,lo,near,far,hi):
    return ramp(x,lo,near)*(1.-ramp(x,far,hi))


def face_rolloff(y):
    # The nearest scalp/ear anchors are lateral and further back. Their
    # triangles, and the lower neck contact ring, never receive this edit.
    return ramp(-y,.030,.046)


@dataclass(frozen=True)
class Profile:
    mandible:float
    cheek:float
    lateral_bias:float
    arc:float
    tone:float

    @classmethod
    def from_traits(cls,traits):
        if len(traits)!=7 or not all(math.isfinite(x) and abs(x)<=1. for x in traits):
            raise ValueError("Yanak ve çene için yerel portre oranları geçersiz.")
        jaw,skull,bridge,cheek,eye,ear,crown=traits
        return cls(1.+.118*jaw+.038*bridge,1.+.13*cheek+.044*skull,
                   .0013*(.63*eye+.37*ear),.0014*(.61*bridge+.39*crown),
                   .024+.006*cheek+.003*ear)

    def form(self,x,y,z):
        """Signed artist bands in stature-normalized head coordinates."""
        q=abs(x)
        forward=face_rolloff(y)
        chin_forward=ramp(-y,.0255,.039)
        if forward==0. and chin_forward==0.:
            return FaceForm()
        side=1. if x>=0. else -1.
        cheek_gate=window(q,.0220,.0285,.0410,.0480)*window(z,-.049,-.041,-.027,-.015)
        crease=pad=lower=0.
        if cheek_gate>0.:
            path=.0299+.31*(-.025-z)+self.arc+side*self.lateral_bias
            recess=gaussian(q,path,.0048)
            ridge=gaussian(q,path+.0085,.0085)
            lower_fringe=gaussian(q,path+.0055,.0092)*gaussian(z,-.041,.010)
            crease=forward*cheek_gate*recess*self.cheek
            pad=forward*cheek_gate*ridge*self.cheek
            lower=forward*cheek_gate*lower_fringe*self.mandible
        chin_gate=window(q,0.,.0043,.018,.028)*window(z,-.0680,-.0625,-.0505,-.0435)
        chin_floor=0.
        chin_pad=0.
        if chin_gate>0.:
            chin_floor=chin_forward*chin_gate*gaussian(q,.006,.007)*gaussian(z,-.0495,.0048)*self.mandible
            chin_pad=chin_forward*chin_gate*gaussian(q,.0105,.008)*gaussian(z,-.059,.0067)*self.mandible
        return FaceForm(crease,pad,lower,chin_floor,chin_pad)

    def shade(self,base:RGBA,form) -> RGBA:
        r,g,b,a=base
        # The recess runs a little cooler and the high cheeks a little warmer.
        # These edits are additive in linear RGB and fade to the unchanged
        # authored skin outside the patch; no texture asset or opaque overlay.
        amount=self.tone
        p=.82*form.pad+.44*form.chin_pad
        v=.92*form.crease+.59*form.chin_floor+.28*form.lower
        return (min(.95,max(.015,r+amount*(p-v))),
                min(.95,max(.015,g+amount*(.40*p-.82*v))),
                min(.95,max(.015,b+amount*(-.22*p-.55*v))),a)


@dataclass(frozen=True)
class FaceForm:
    crease:float=0.
    pad:float=0.
    lower:float=0.
    chin_floor:float=0.
    chin_pad:float=0.

    def relief(self):
        # Blender faces point toward -Y; recess is positive, pad is negative.
        d=(.00340*self.crease-.00198*self.pad+.00048*self.lower
           +.00162*self.chin_floor-.00310*self.chin_pad)
        return max(-MAX_RELIEF,min(MAX_RELIEF,d))

    def affects(self):
        return bool(self.crease or self.pad or self.lower or self.chin_floor or self.chin_pad)


def sculpt(points:list[Point],height:float,origin:float,traits):
    if not (.8<=height<=2.4 and math.isfinite(origin) and len(points)<=1600):
        raise ValueError("Yanak ve çene şekli yerel portre sınırları dışında.")
    profile=Profile.from_traits(traits)
    samples=[]
    revised=[]
    for x,y,z in points:
        form=profile.form(x/height,y/height,z/height-origin)
        samples.append(form)
        revised.append((x,y+height*form.relief(),z) if form.affects() else (x,y,z))
    return revised,profile,tuple(samples)
