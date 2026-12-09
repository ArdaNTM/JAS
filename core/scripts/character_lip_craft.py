"""Small, editable labial anatomy for explicitly approved fictional portraits.

The upper and lower surfaces share a seam, while their rolls and vermilion
boundaries differ.  Everything is evaluated in stature-normalized head
coordinates.  There is no projected image, identity inference or separate
texture dependency; glTF carries a real surface with editable morph targets
and a baked vertex-color layer.
"""
from __future__ import annotations

from dataclasses import dataclass
import math
from typing import Callable

PROFILE = "biçimli-dudak-1"
TAG = "aura_lip_contour"
LAYER = "AURA_Dudak_Tonu"
COLUMNS = 37
ROLLS = (0., .14, .30, .48, .67, .82, .93, 1.)
THICKNESS = .00112
Vermilion = tuple[float, float, float, float]
Point = tuple[float, float, float]
Front = Callable[[float, float], float]


def clamp(value, lower, upper):
    return min(upper, max(lower, value))


def smooth(left, right, value):
    u = clamp((value - left) / (right - left), 0., 1.)
    return u*u*(3. - 2.*u)


def hill(x, center, width):
    return math.exp(-((x-center)/width)**2)


def lerp(a, b, t):
    return a+(b-a)*t


def paint_mix(a, b, t):
    return tuple(lerp(x, y, t) for x, y in zip(a, b, strict=True))


@dataclass(frozen=True)
class MouthProfile:
    half_width: float
    center: float
    asymmetry: float
    upper_body: float
    lower_body: float
    tint: float

    @classmethod
    def from_traits(cls, traits):
        if len(traits) != 7 or not all(math.isfinite(x) and abs(x) <= 1. for x in traits):
            raise ValueError("Dudak işçiliği için yerel portre oranları geçersiz.")
        jaw, skull, bridge, cheek, eye, ear, crown = traits
        return cls(.01855*(1.+.096*cheek), -.033+.0014*bridge, .00040*(.68*eye+.32*crown),
                   .00358*(1.+.13*jaw+.045*skull), .00468*(1.+.12*jaw-.035*skull),
                   .67+.075*ear-.035*crown)

    def outline(self, u):
        extent = abs(u)
        bell = max(0., 1.-u*u)**.80
        corner = self.center+.00155*u*u+self.asymmetry*u
        heart = .00056*hill(extent,.25,.22)-.00029*hill(extent,0.,.16)
        return self.half_width*u, corner+heart*bell, bell

    def boundary(self, u, direction):
        """Opening edge to natural skin boundary; the bow only affects the top."""
        x, seam, bell = self.outline(u)
        extent = abs(u)
        if direction == 1:
            bow = 1.+.29*hill(extent,.29,.145)-.30*hill(extent,0.,.155)
            return self.upper_body*max(.028,bell)*bow*(1.+.043*u)
        if direction == -1:
            contour = .89+.17*hill(extent,0.,.43)+.055*hill(extent,.43,.20)
            return self.lower_body*max(.028,bell)*contour*(1.-.041*u)
        raise ValueError("Dudak konturu üst ya da alt bölge olmalı.")

    def section(self, u, t, direction, front:Front) -> Point:
        x, seam, bell = self.outline(u)
        z = seam + direction*self.boundary(u,direction)*t
        roll = math.sin(math.pi*t)**1.11
        broad = .91+.14*hill(abs(u),.23,.32)
        top = .00240 if direction==1 else .00278
        # A few biased, shallow longitudinal grooves are in the editable
        # surface, not a numeric shader that would be lost in glTF.
        groove = sum(amplitude*hill(u,center+.038*math.sin(math.pi*t),width)
                     for center,width,amplitude in (
                        (-.61,.043,.31),(-.39,.039,.41),(-.16,.038,.52),
                        (.13,.035,.43),(.36,.044,.48),(.58,.038,.33)))
        groove *= .00023*roll*bell
        join = .00176*(1.-smooth(.18,.94,t))+.00018
        # Reduce relief near the skin border, exactly where the pigment is
        # restored to skin, without flaring the lip ends away from the head.
        relief = bell*(join+top*roll*broad) - groove
        return x,front(x,z)-(.00010+relief),z

    def color(self, u, t, direction, skin:Vermilion, old:Vermilion) -> Vermilion:
        bell = self.outline(u)[2]
        # linear RGB, not hardcoded RGB from a photograph. Return to actual
        # skin at the dry edge and at the small closed corners.
        band = (1.-smooth(.59,1.,t))*smooth(.02,.38,bell)
        warm = paint_mix(skin,old,self.tint)
        warm = paint_mix(warm, (.275,.063,.050,1.) if direction==1 else (.400,.114,.090,1.), .13)
        wet = (1.-smooth(.03,.38,t))*.32
        warm = paint_mix(warm, (.146,.029,.026,1.), wet)
        ridge = hill(t,.43,.21)*bell
        warm = paint_mix(warm, (.46,.16,.122,1.), ridge*(.052 if direction==1 else .10))
        return paint_mix(skin,warm,band)

    def chamber_rows(self, front: Front):
        """Editable inner closure for this stylized face, not teeth or tongue."""
        rows=[]
        for t in (0.,1.):
            row=[]
            for col in range(COLUMNS):
                u=parameter(col)
                x,seam,bell=self.outline(u)
                z=seam+lerp(-.00051,.00047,t)*(.23+.77*bell)
                y=front(x,z)-.00022-.00156*bell
                row.append((x,y,z))
            rows.append(row)
        return rows


def parameter(column):
    if type(column) is not int or not 0 <= column < COLUMNS:
        raise ValueError("Dudak yüzeyi sütunu geçersiz.")
    return 2.*column/(COLUMNS-1)-1.


def shape_rows(profile, direction, front):
    return [[profile.section(parameter(i),t,direction,front)
             for i in range(COLUMNS)] for t in ROLLS]


def paint(item, profile, direction, skin, previous):
    expected=2*COLUMNS*len(ROLLS)
    if len(item.data.vertices)!=expected:
        raise ValueError("Dudak tonu ve düzenlenebilir kabuk eşleşmedi.")
    field=item.data.color_attributes.new(name=LAYER,type="FLOAT_COLOR",domain="POINT")
    item.data.color_attributes.active_color=field
    for i,element in enumerate(field.data):
        # The back wall is not visible, but uses the surrounding skin if the
        # artist exposes these vertices while editing.
        if i >= expected//2:
            element.color=skin
            continue
        row,col=divmod(i,COLUMNS)
        element.color=profile.color(parameter(col),ROLLS[row],direction,skin,previous.diffuse_color)
    finish=previous.copy()
    finish.name="Dudak · zengin yerel ton ("+("üst" if direction==1 else "alt")+")"
    shader=finish.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value=(1.,1.,1.,1.)
    shader.inputs["Metallic"].default_value=0.
    shader.inputs["Roughness"].default_value=.68 if direction==1 else .61
    vertex=finish.node_tree.nodes.new("ShaderNodeVertexColor")
    vertex.layer_name=LAYER
    vertex.label="Düzenlenebilir dudak pigmenti"
    finish.node_tree.links.new(vertex.outputs["Color"],shader.inputs["Base Color"])
    item.data.materials[0]=finish


def create(details,*,smile_surface=None):
    from character_face_detail_blender import grid_shell
    from character_dialogue_blender import fitted_lip_targets

    from character_smile_attachment import PROFILE as SMILE_PROFILE, TAG as SMILE_TAG

    profile=MouthProfile.from_traits(details.traits)

    def smile(point):
        x,y,z=point
        u=clamp(x/profile.half_width,-1.,1.)
        gain=abs(u)**1.48
        # Both surfaces and the occluding seam share the same corner motion.
        # Maintain the mouth line's soft center instead of raising it as a block.
        lift=.0060*gain*(1.+.075*u)
        if smile_surface is not None:
            return smile_surface.follow(point,x*.034*gain,lift)
        return (x*(1.+.034*gain),y-.00176*gain,z+lift)

    def build(label,part,material,rows,thickness):
        geometry=grid_shell(rows,thickness)
        obj=details.mesh(label,geometry,material,part,morph=("Gülümseme",smile))
        obj[TAG]=PROFILE
        if smile_surface is not None:obj[SMILE_TAG]=SMILE_PROFILE
        if details.dialogue:
            fitted_lip_targets(obj,geometry[0],details.unit,details.front,profile.outline,columns=COLUMNS)
        return obj

    for direction,label,part,material in (
        (1,"Üst dudak","lip-upper",details.lip_upper),
        (-1,"Alt dudak","lip-lower",details.lip_lower),
    ):
        lip=build(label,part,material,shape_rows(profile,direction,details.front),THICKNESS)
        paint(lip,profile,direction,tuple(details.skin.diffuse_color),material)
    if details.dialogue:
        from character_oral_craft import create as oral
        chamber=oral(details,profile,smile)
        if smile_surface is not None:chamber[SMILE_TAG]=SMILE_PROFILE
    else:
        build("Ağız ayırımı","lip-seam",details.lip_seam,profile.chamber_rows(details.front),.00060)
