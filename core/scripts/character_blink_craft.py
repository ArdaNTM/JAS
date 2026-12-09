"""Existing eyelids meet in a real closed arc, without hiding any eye meshes."""
from dataclasses import dataclass

PROFILE = "birlesen-kirpik-cizgisi-1"
TAG = "aura_blink_seal"
ROLES = ("upper","lower","lash")
MAX_CUSP = .00020


def bound(p, low=0., high=1.):
    return min(high,max(low,p))


@dataclass(frozen=True)
class Blink:
    center:float
    width:float
    sign:int
    tilt:float
    z0:float

    def __post_init__(self):
        if (self.sign not in (-1,1) or not .011<self.width<.024 or
            not .010<self.center*self.sign<.042 or not .0<self.tilt<.005 or not .005<self.z0<.019):
            raise ValueError("Kırpma için yerel göz ölçüleri geçersiz.")

    def section(self,x,aperture):
        u=bound(self.sign*(x-self.center)/self.width,-1.,1.)
        width=max(0.,1.-u*u)**.74
        # Both eyelids share the same slightly bowed weld line. Its small
        # interleave tolerates triangle diagonals at sub-millimetre scale.
        closure=self.z0+self.tilt*u-.00082*width
        upper=aperture(u,1.)
        lower=aperture(u,0.)
        surface=min(upper[1],lower[1])-.00052-.00385*width**.78
        overlap=MAX_CUSP*width**.66
        return u,width,closure,surface,overlap,upper,lower

    def lid(self,point,aperture,upper):
        x,y,z=point
        _,width,closure,surface,cusp,top,bottom=self.section(x,aperture)
        if width<=1.e-10:
            return point
        direction=1. if upper else -1.
        edge=top if upper else bottom
        rim_z=edge[2]
        outer_span=(.006 if upper else .0045)*(.16+.84*width)
        band=bound(direction*(z-rim_z)/outer_span)
        influence=1.-band
        # Keep the existing sculpted crease and skull attachment. Only the
        # front lip fills the old gap; the real shell (including its rear)
        # receives the same relative motion, not separate ribbons or a mask.
        dz=(closure-direction*cusp-rim_z)*influence
        relief=influence*influence*(1.12-.12*influence)
        dy=(surface-(edge[1]-.00052))*relief
        return x,y+dy,z+dz

    def lashes(self,point,aperture):
        x,y,z=point
        _,width,closure,surface,cusp,top,_=self.section(x,aperture)
        if width<=1.e-10:
            return point
        # Preserve the sculpted thin lash strip's section. Its underside
        # follows the upper rim, while the top stays shaded by the same lid.
        return x,y+surface-(top[1]-.00052),z+closure-cusp-top[2]
