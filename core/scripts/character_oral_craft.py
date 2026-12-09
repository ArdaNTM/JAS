"""A shallow, original and editable oral interior under an approved dialogue.

The shaped teeth/gum/tongue are physical submeshes in the existing seam
channel. The shader does not paint them onto the skin or assume a body
scan. This is intentionally a stylized recess above the current skull
surface, not a medical model or a fully modeled jaw cavity.
"""
from __future__ import annotations

from dataclasses import dataclass
import math

from character_face_detail_blender import grid_shell, loft_shell
from character_lip_craft import COLUMNS, PROFILE as LIP_PROFILE, TAG as LIP_TAG, clamp, smooth
from story_dialogue_plan import POSES

PROFILE="bicimli-agiz-ici-1"
TAG="aura_oral_interior"
LAYER="AURA_Agiz_Ici"
RGBA=tuple[float,float,float,float]
CAVITY=(.056,.016,.018,1.)
ENAMEL=(.55,.465,.360,1.)
ENAMEL_EDGE=(.72,.617,.490,1.)
ROOT=(.394,.256,.193,1.)
GUM=(.219,.053,.051,1.)
GUM_SHADOW=(.117,.021,.028,1.)
TONGUE=(.194,.047,.046,1.)
TONGUE_SHADOW=(.106,.020,.027,1.)


def gaussian(x, spread):
    return math.exp(-(x/spread)**2)


def color_mix(a:RGBA,b:RGBA,t:float) -> RGBA:
    return tuple(x+(y-x)*t for x,y in zip(a,b,strict=True))


@dataclass(frozen=True)
class Sample:
    u:float
    v:float
    relief:float
    paint:RGBA
    region:str

    def __iter__(self):
        # Supply geometric coordinates to the topology builder while
        # maintaining color/provenance independently on each point.
        return iter((self.u,self.relief,self.v))


@dataclass(frozen=True)
class Skin:
    samples:tuple[Sample,...]
    faces:tuple[tuple[int,...],...]


def normalized_shell(rings, low, high):
    positions,faces=loft_shell(
        [[tuple(p) for p in ring] for ring in rings],tuple(low),tuple(high))
    samples=tuple(p for ring in rings for p in ring)+(low,high)
    if len(positions)!=len(samples):
        raise ValueError("Ağız içi yüzeyinde düzenlenebilir nokta sırası değişti.")
    return Skin(samples,tuple(faces))


def dental_spans():
    # Normalized along the approved lip width, with two broad paired central
    # crowns, smaller lateral incisors and gently pointed outer canines.
    # No shape signature is derived from someone's photos or biometric data.
    return (
        (-.581,.089,.20,.53,"yan"),(-.394,.084,.145,.54,"kesici"),
        (-.209,.094,.116,.54,"kesici"),(-.102,.089,.085,.55,"orta-sol"),
        (.097,.094,.077,.55,"orta-sag"),(.218,.091,.119,.54,"kesici"),
        (.409,.087,.148,.54,"kesici"),(.597,.083,.194,.53,"yan"),
    )


def dental_row():
    # The upper row is individually editable. Very small intervals between
    # neighboring crowns are distinct polygons, not painted separator stripes.
    # Correct overlapping nominal side-to-middle bounds without erasing the
    # paired size/height differences that give the closeup readable structure.
    spans=dental_spans()
    target_x=(-.595,-.437,-.292,-.100,.100,.296,.444,.604)
    cuts=(-.695,-.518,-.367,-.195,0.,.196,.371,.523,.702)
    for i,(_,span,low,high,style) in enumerate(spans):
        yield crown(target_x[i],min(span,target_x[i]-cuts[i]-.006,cuts[i+1]-target_x[i]-.006),
                    low,high,style,i)


def crown(center, half, lower, upper, style, ordinal):
    angular=tuple(math.tau*j/10 for j in range(10))
    rings=[]
    # Uneven cervical taper, broad round-square enamel at the equator and
    # narrowed edges. All lobes have real front and back faces with depth.
    levels=((.035,.52),(.13,.88),(.34,1.),(.69,.90),(.91,.67))
    for k,(fraction,scale) in enumerate(levels):
        row=[]
        for t in angular:
            co,si=math.cos(t),math.sin(t)
            sideways=math.copysign(abs(co)**.72,co)
            front=math.copysign(abs(si)**.79,si)
            u=center+half*scale*sideways
            cusp=(.056 if style=="yan" else .019)*(1.-fraction)*abs(sideways)**1.5
            v=lower+(upper-lower)*fraction+cusp
            rake=.08*(1.-abs(center))-.22*abs(center)**1.7
            d=(.78+(.20*front)*scale+rake*.34)*(.92+.06*fraction)
            bright=clamp(.17+.49*(1.-fraction)+.26*max(0.,front)+.025*math.sin(ordinal*1.6),0.,1.)
            paint=color_mix(ROOT,color_mix(ENAMEL,ENAMEL_EDGE,bright),.96-.47*smooth(.65,1.,fraction))
            row.append(Sample(u,v,d,paint,"dis"))
        rings.append(row)
    low=Sample(center,lower,.74,color_mix(ENAMEL,ENAMEL_EDGE,.84),"dis")
    high=Sample(center,upper,.72,ROOT,"dis")
    return normalized_shell(rings,low,high)


def gingiva():
    # Continuous arch meets the upper lip; warm gum appears only in the area
    # enabled by the actual open placement, behind the independently joined crowns.
    rings=[]
    for i in range(23):
        u=-.735+1.47*i/22
        margin=1.-abs(u)/.80
        row=[]
        for j in range(10):
            t=math.tau*j/10
            v=.423+.072*(1.-margin)+(.095+.047*margin)*math.sin(t)
            d=.43+.19*math.cos(t)-.065*abs(u)
            paint=color_mix(GUM_SHADOW,GUM,.33+.38*max(0.,math.cos(t))+.16*margin)
            row.append(Sample(u,v,d,paint,"dis-eti"))
        rings.append(row)
    return normalized_shell(rings,Sample(-.74,.47,.38,GUM_SHADOW,"dis-eti"),
                            Sample(.74,.47,.38,GUM_SHADOW,"dis-eti"))


def palate():
    rings=[]
    for t,breadth,depth in ((-.58,.19,.16),(-.49,.38,.28),(-.37,.47,.32),
                            (-.23,.42,.26),(-.12,.28,.14)):
        row=[]
        for j in range(24):
            phase=math.tau*j/24
            u=breadth*math.cos(phase)
            d=.43+depth*math.sin(phase)
            crease=gaussian(u,.060)*max(0.,math.sin(phase))
            v=t+.023*math.sin(phase)-.026*crease
            paint=color_mix(TONGUE_SHADOW,TONGUE,
                            clamp(.24+.54*max(0.,math.sin(phase))-.19*crease,0.,1.))
            row.append(Sample(u,v,d,paint,"dil"))
        rings.append(row)
    return normalized_shell(rings,Sample(0.,-.64,.40,TONGUE_SHADOW,"dil"),
                            Sample(0.,-.101,.40,TONGUE,"dil"))


def inner():
    samples=[];faces=[]
    for component in (*dental_row(),gingiva(),palate()):
        first=len(samples)
        samples.extend(component.samples)
        faces.extend(tuple(first+i for i in face) for face in component.faces)
    if not 650<len(samples)<900 or len(faces)>1000:
        raise ValueError("Düzenlenebilir ağız içi ayrıntısı bütçe dışında.")
    return Skin(tuple(samples),tuple(faces))


def scene_point(sample:Sample, profile, front, motion) -> tuple[float,float,float]:
    width,gap,pout=motion
    if not (.53<width<1.26 and 0.<=gap<=.0101 and 0.<=pout<=.005):
        raise ValueError("Ağız içi biçimi onaylı konuşma sınırlarında olmalı.")
    x,seam,bell=profile.outline(sample.u)
    x*=width
    show=smooth(.00165,.0051,gap)
    scale=max(.00013,gap)
    v=sample.v
    # Softer movement of the tongue tip in rounded vowels is tied to the
    # existing authored pout without disturbing that animation's timeline.
    if sample.region=="dil":
        x*=1.-.09*smooth(.001,.005,pout)
        v+=.080*smooth(.001,.005,pout)
    z=seam+v*scale*bell
    # In a closed mouth all colored interior is behind the same original
    # dark separator. Open articulation exposes it ahead of the back while
    # staying below the front lip rolls at the shared outer seam.
    relief=(.00065+.00111*show+(.000055+.000305*show)*sample.relief)*bell+.00012
    y=front(x,z)-relief-pout*bell
    return (x,y,z)


def closure_pose(point,index,count,front,outline,motion):
    x,y,z=point
    width,gap,pout=motion
    u=2.*(index%COLUMNS)/(COLUMNS-1)-1.
    _,seam,bell=outline(u)
    x*=width
    row=(index%(count//2))//COLUMNS
    z=seam+((-.68 if row==0 else .34)*gap+z-seam)*bell
    y=front(x,z)-(.00148+pout)*bell-.00036
    return (x,y+(.00060 if index>=count//2 else 0.),z)


def pigments(obj, original, shades):
    layer=obj.data.color_attributes.new(name=LAYER,type="FLOAT_COLOR",domain="POINT")
    obj.data.color_attributes.active_color=layer
    if len(layer.data)!=len(shades):
        raise ValueError("Ağız içi paleti yüzey noktalarıyla eşleşmedi.")
    for vertex,paint in zip(layer.data,shades,strict=True):
        vertex.color=paint
    finish=original.copy()
    finish.name="Ağız içi · mat mine ve yumuşak doku"
    shader=finish.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value=(1.,1.,1.,1.)
    shader.inputs["Roughness"].default_value=.83
    shader.inputs["Metallic"].default_value=0.
    vertex=finish.node_tree.nodes.new("ShaderNodeVertexColor")
    vertex.layer_name=LAYER
    vertex.label="Diş, diş eti ve dil · düzenlenebilir ton"
    finish.node_tree.links.new(vertex.outputs["Color"],shader.inputs["Base Color"])
    obj.data.materials[0]=finish


def create(details, profile, smile):
    from character_dialogue_blender import CURVES

    base,faces=grid_shell(profile.chamber_rows(details.front),.00060)
    if len(base)!=COLUMNS*4:
        raise ValueError("Ağız içi, incelenen ana dudak kesitlerine bağlı olmalı.")
    sculpt=inner()
    count=len(base)
    junction=(1.,0.,0.)
    points=base+[scene_point(sample,profile,details.front,junction) for sample in sculpt.samples]
    # Relief is forward in negative local Y, so reverse the normalized shell
    # winding once when converting all enclosed components to Blender.
    faces=faces+[tuple(count+i for i in reversed(face)) for face in sculpt.faces]
    obj=details.mesh("Ağız ayırımı",(points,faces),details.lip_seam,"lip-seam",morph=("Gülümseme",smile))
    obj[LIP_TAG]=LIP_PROFILE
    obj[TAG]=PROFILE
    obj["aura_dialogue_part"]="lip-seam"
    pigments(obj,details.lip_seam,[tuple(details.lip_seam.diffuse_color)]*count+[p.paint for p in sculpt.samples])
    for code,motion in CURVES.items():
        key=obj.shape_key_add(name=POSES[code])
        moved=[closure_pose(p,i,count,details.front,profile.outline,motion) for i,p in enumerate(base)]
        moved.extend(scene_point(sample,profile,details.front,motion) for sample in sculpt.samples)
        for i,p in enumerate(moved):
            key.data[i].co=details.unit(*p)
    return obj
