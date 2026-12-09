"""Editable upper/lower orbital rolls for owner-selected original faces.

The opening edge and skin join are held exactly to the older fitted eyelid.
Intermediate rows physically shape the orbital relief and support the
already-authored blink/squint/widen targets.  Color is procedural, opaque,
editable point data, not a photograph or a new character identity.
"""
from __future__ import annotations

from dataclasses import dataclass
import math
from typing import Callable

PROFILE="bicimli-goz-kapagi-1"
TAG="aura_lid_contour"
REGION="aura_lid_contour_region"
LAYER="AURA_Goz_Kapagi"
COLUMNS=25
BANDS=(0.,.09,.18,.27,.39,.51,.62,.74,.87,1.)
THICKNESS=.0012
Point=tuple[float,float,float]
RGBA=tuple[float,float,float,float]
Aperture=Callable[[float,float],Point]
Front=Callable[[float,float],float]


def clamp(t):
    return min(1.,max(0.,t))


def lerp(a,b,t):
    return a+(b-a)*t


def mix(a:RGBA,b:RGBA,t:float) -> RGBA:
    return tuple(lerp(x,y,t) for x,y in zip(a,b,strict=True))


def bell(t,peak,radius):
    return math.exp(-((t-peak)/radius)**2)


def ramp(t,left,right):
    u=clamp((t-left)/(right-left))
    return u*u*(3.-2.*u)


@dataclass(frozen=True)
class OrbitalRoll:
    upper:bool
    fullness:float
    warmth:float
    seam_lift:float
    arc:float

    @classmethod
    def from_traits(cls,upper:bool,traits,side:int):
        if (type(upper) is not bool or type(side) is not int or side not in (-1,1) or len(traits)!=7
            or not all(math.isfinite(v) and abs(v)<=1. for v in traits)):
            raise ValueError("Göz kapağı için geçerli yerel portre oranları gerekli.")
        jaw,skull,bridge,cheek,eye,ear,crown=traits
        return cls(upper,
                   1.+.12*eye+.044*cheek+(side*.019*crown),
                   .61+.064*ear+.030*cheek,
                   .012*bridge+.021*jaw+side*.013*eye,
                   .022*skull+.021*crown)

    @property
    def region(self):
        return "ust" if self.upper else "alt"

    @property
    def span(self):
        return .006 if self.upper else .0045

    @property
    def direction(self):
        return 1. if self.upper else -1.

    def site(self,u,band,aperture:Aperture,skin:Front) -> Point:
        if not (-1.<=u<=1. and 0.<=band<=1.):
            raise ValueError("Göz kapağı örneği incelenen kabuk sınırları dışında.")
        x,y,z=aperture(u,1. if self.upper else 0.)
        lens=max(0.,1.-u*u)**.74
        z+=self.direction*self.span*(.16+.84*lens)*band
        skin_at=skin(x,z)
        old=lerp(y-.00052,skin_at-.00035,band)
        if band in (0.,1.) or lens==0.:
            return x,old,z
        f=band
        # The plump band sits in front of the dish.  The crease is then
        # recessed *inside this same mesh*, not drawn as a strip over the
        # eye. Soft axial/medial falloff avoids sharp canthus edges.
        end=ramp(lens,.025,.66)
        window=ramp(f,0.,.17)*(1.-ramp(f,.82,1.))
        if self.upper:
            base=bell(f,.235+self.arc*u,.145)
            dish=bell(f,.60+self.seam_lift*u,.110)
            tail=bell(f,.819,.142)
            depth=(.00134*base-.00078*dish+.00023*tail)*window*end*self.fullness
        else:
            base=bell(f,.30+self.arc*u,.19)
            dish=bell(f,.635+self.seam_lift*u,.140)
            tail=bell(f,.79,.142)
            depth=(.00080*base-.00037*dish+.00012*tail)*window*end*self.fullness
        # Never sink the front surface behind even the nominal skin
        # blend: the closed shell should remain inspectable from quarter.
        minimum=skin_at-.00027
        revised=old-depth
        if revised>minimum and depth<0.:
            revised=max(old,minimum) if old>=minimum else minimum
        return x,revised,z

    def pigment(self,u,band,skin:RGBA,legacy:RGBA) -> RGBA:
        shape=max(0.,1.-u*u)**.74
        w=ramp(shape,.06,.65)*(1.-ramp(band,.69,1.))
        # Warm fine rim and softened crease only inside the orbital shell.
        # Edges return exactly to adjacent skin; inner rim is less saturated
        # laterally so paired corners don't read as face paint.
        roll=color_mix(skin,legacy,self.warmth)
        damp=bell(band,.07,.155)
        crease=bell(band,.60 if self.upper else .62,.105 if self.upper else .137)
        middle=bell(band,.28,.20)
        rim=(.385,.185,.146,1.) if self.upper else (.431,.224,.178,1.)
        hollow=(.178,.075,.066,1.) if self.upper else (.251,.116,.099,1.)
        hot=ramp(u,-.86,-.38)*(1.-ramp(u,-.10,.35))
        color=color_mix(roll,rim,damp*(.16+.08*hot))
        color=color_mix(color,hollow,crease*(.30 if self.upper else .19))
        color=color_mix(color,(.49,.284,.232,1.),middle*(.095 if self.upper else .075))
        return color_mix(skin,color,w)


def color_mix(a:RGBA,b:RGBA,t:float) -> RGBA:
    return mix(a,b,clamp(t))


def authored_rows(roll:OrbitalRoll,aperture:Aperture,skin:Front):
    return [[roll.site(i/12-1.,b,aperture,skin)
             for i in range(COLUMNS)] for b in BANDS]


def paint(item,roll:OrbitalRoll,skin,previous):
    n=COLUMNS*len(BANDS)
    if len(item.data.vertices)!=2*n:
        raise ValueError("Düzenlenebilir göz kapağı ve pigmenti eşleşmedi.")
    paint=item.data.color_attributes.new(name=LAYER,type="FLOAT_COLOR",domain="POINT")
    item.data.color_attributes.active_color=paint
    for i,element in enumerate(paint.data):
        if i>=n:
            element.color=skin
            continue
        band,column=divmod(i,COLUMNS)
        element.color=roll.pigment(column/12-1.,BANDS[band],skin,previous.diffuse_color)
    finish=previous.copy()
    finish.name="Göz kapağı · yerel ten geçişi ("+("üst" if roll.upper else "alt")+")"
    shader=finish.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value=(1.,1.,1.,1.)
    shader.inputs["Roughness"].default_value=.71 if roll.upper else .74
    shader.inputs["Metallic"].default_value=0.
    vertex=finish.node_tree.nodes.new("ShaderNodeVertexColor")
    vertex.layer_name=LAYER
    vertex.label="Kirpik sınırı, kıvrım ve ten · düzenlenebilir renk"
    finish.node_tree.links.new(vertex.outputs["Color"],shader.inputs["Base Color"])
    item.data.materials[0]=finish
    item[TAG]=PROFILE
    item[REGION]=roll.region
