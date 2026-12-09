"""Restrained original neck relief for an explicitly selected fictional portrait."""
from dataclasses import dataclass
import math

PROFILE = "boyun-gecisi-1"
TAG = "aura_neck_relief"
LAYER = "Boyun teni"
ROUGHNESS = .65
RINGS = (3, 4, 5, 6, 7)
MAX_OFFSET = .0029


def bell(value, width):
    return math.exp(-(value / width) ** 2)


def ramp(value, lo, hi):
    u = min(1., max(0., (value-lo)/(hi-lo)))
    return u*u*(3.-2.*u)


@dataclass(frozen=True)
class NeckForm:
    tendon: float = 0.
    softer: float = 0.
    hollow: float = 0.
    larynx: float = 0.

    @property
    def offset(self):
        return max(-MAX_OFFSET, min(MAX_OFFSET,
            -.00311*self.tendon + .00152*self.softer + .0021*self.hollow - .00150*self.larynx))


def shape(x, y, z, ring, traits):
    """Two diagonal fitted muscle surfaces, not floating accessory primitives."""
    if ring not in RINGS or y >= -.011:
        return NeckForm()
    jaw, skull, bridge, cheek, eye, ear, crown = traits
    front = ramp(-y, .011, .024)
    stream = ramp(z, .784, .812)*(1.-ramp(z, .828, .855))
    side = math.copysign(1., x)
    axis = .0083 + .23*(z-.796) + .00125*(.72*jaw + .28*side*ear)
    q = abs(x)
    tendon = front*stream*bell(q-axis,.0053+ .0006*skull)*(1.+.11*jaw)
    softer = front*stream*bell(q-axis-.0083,.0044)
    hollow = front*bell(z-.798,.0102)*bell(q,.0074)
    larynx = front*bell(z-.824,.0067)*bell(q,.0064)*(.83+.12*bridge+.05*crown)
    return NeckForm(tendon,softer,hollow,larynx)


def relief(rings, height, traits):
    if (not .8 <= height <= 2.4 or len(rings)!=10 or any(len(row)!=32 for row in rings)
        or len(traits)!=7 or any(not math.isfinite(t) or abs(t)>1. for t in traits)):
        raise ValueError("Boyun işçiliği yalnız uyumlu yerel portre ağına uygulanır.")
    output,forms=[],[]
    for idx,row in enumerate(rings):
        layer=[]
        for x,y,z in row:
            if not all(math.isfinite(v) for v in (x,y,z)):
                raise ValueError("Boyun koordinatları sonlu olmalı.")
            form=shape(x/height,y/height,z/height,idx,traits)
            forms.append(form)
            layer.append((x,y+height*form.offset,z) if form!=NeckForm() else (x,y,z))
        output.append(layer)
    return output,(*forms,NeckForm(),NeckForm())


def tint(color, form):
    if form == NeckForm():
        return (*color[:3],1.)
    # Separate reflected warm pressure, the cooler lateral furrow,
    # and direct ambient fill at the throat, even on low linear RGB skin.
    red = .027*form.tendon + .014*form.larynx - .025*form.hollow - .020*form.softer
    green = .015*form.tendon + .017*form.larynx - .020*form.hollow - .024*form.softer
    blue = .004*form.tendon + .013*form.larynx - .012*form.hollow + .010*form.softer
    return tuple(max(.005,min(.97,c+d)) for c,d in zip(color[:3],(red,green,blue),strict=True))+(1.,)


def paint_neck(neck, skin, forms):
    paint=neck.data.color_attributes.new(name=LAYER,type="FLOAT_COLOR",domain="POINT")
    neck.data.color_attributes.active_color=paint
    for v,form in zip(paint.data,forms,strict=True):
        v.color=tint(skin.diffuse_color,form)
    mat=skin.copy()
    mat.name="Boyun · elle düzenlenebilir ten tonu"
    neck.data.materials[0]=mat
    shader=mat.node_tree.nodes["Principled BSDF"]
    shader.inputs["Roughness"].default_value=ROUGHNESS
    shader.inputs["Metallic"].default_value=0.
    shader.inputs["Base Color"].default_value=(1.,1.,1.,1.)
    vertex=mat.node_tree.nodes.new("ShaderNodeVertexColor")
    vertex.layer_name=LAYER
    vertex.label="Boğaz / kas hattı / boyun çukuru"
    mat.node_tree.links.new(vertex.outputs["Color"],shader.inputs["Base Color"])
    neck[TAG]=PROFILE
