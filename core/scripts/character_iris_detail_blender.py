"""Original, editable iris microstructure baked as ordinary glTF vertex color."""
from __future__ import annotations

import hashlib
import math

from character_face_detail_blender import loft_shell

SLICES=96
RADII=(.08,.16,.26,.38,.48,.54,.58,.63,.69,.76,.82,.88,.93,.97,1.)
ROUGHNESS=.36
COLOR_LAYER="İris lifleri"


def smooth(a,b,x):
    t=max(0.,min(1.,(x-a)/(b-a)))
    return t*t*(3.-2.*t)


def annulus(r,theta,seed,pigment):
    # Falloffs approximate the restricted distinct regions in a stylized iris:
    # dark pupillary rim, copper/olive collarette, radial stromal fibers and a
    # softly compressed outer limbal ring. Linear per-vertex color stays editable.
    phase0=math.tau*seed[0]/255
    phase1=math.tau*seed[1]/255
    phase2=math.tau*seed[2]/255
    warp=.16*math.sin(5*theta+phase0)+.078*math.sin(11*theta+phase1)
    weave=(.45*math.sin(31*theta+phase2+warp+r*4.)+.36*math.sin(51*theta+phase0-warp+r*6.)
           +.19*math.sin(71*theta+phase1+r*10.))
    pits=(.50+.30*math.sin(13*theta+phase2+r*21.)+.20*math.sin(19*theta+phase0-r*25.))**4
    rim=.24+.76*smooth(.28,.50,r)-.61*smooth(.80,1.,r)
    collar=math.exp(-((r-.61-.024*math.sin(9*theta+phase0))/.072)**2)
    variation=(.63+.42*rim+.27*weave+.17*pits)*rim
    warm=(.062,.037,.018)
    outer=(.007,.010,.011)
    values=[max(.001,min(.88,base*variation+warm[i]*collar*(.32+.23*pits)+outer[i]*(1-rim)))
            for i,base in enumerate(pigment[:3])]
    return (*values,1.)


def iris_mesh(center,rx,rz,rise,identity,eye,pigment):
    x,y,z=center
    seed=hashlib.sha256((identity+":"+eye).encode()).digest()
    phi=math.tau*seed[3]/255
    angles=[math.tau*i/SLICES for i in range(SLICES)]
    rings=[];colors=[]
    for r in RADII:
        row=[]
        for theta in angles:
            wave=.059*rise*math.cos(27*theta+phi+6*r)*smooth(.24,.56,r)*(1.-smooth(.86,1.,r))
            surface=y+rise*(.08+.92*r*r)+wave
            row.append((x+rx*r*math.cos(theta),surface,z+rz*r*math.sin(theta)))
            colors.append(annulus(r,theta,seed,pigment))
        rings.append(row)
    for r,depth in ((.93,1.42),(.55,1.67),(.20,1.73)):
        rings.append([(x+rx*r*math.cos(t),y+depth*rise,z+rz*r*math.sin(t)) for t in angles])
        colors.extend([(*pigment[:3],1.)]*SLICES)
    colors.extend([annulus(0.,0.,seed,pigment),(*pigment[:3],1.)])
    points,faces=loft_shell(rings,(x,y+.065*rise,z),(x,y+1.79*rise,z))
    return points,faces,colors


def paint_iris(item,colors):
    mesh=item.data
    layer=mesh.color_attributes.new(name=COLOR_LAYER,type="FLOAT_COLOR",domain="POINT")
    layer.data.foreach_set("color",[channel for color in colors for channel in color])
    mesh.color_attributes.active_color=layer
    material=mesh.materials[0]
    nodes=material.node_tree.nodes
    if not any(n.type=="VERTEX_COLOR" and n.layer_name==COLOR_LAYER for n in nodes):
        color=nodes.new("ShaderNodeVertexColor")
        color.name=COLOR_LAYER
        color.layer_name=COLOR_LAYER
        bsdf=nodes["Principled BSDF"]
        bsdf.inputs["Base Color"].default_value=(1.,1.,1.,1.)
        bsdf.inputs["Roughness"].default_value=ROUGHNESS
        material.node_tree.links.new(color.outputs["Color"],bsdf.inputs["Base Color"])
    item["aura_iris_detail"]="radial-pigment-1"
    item["aura_iris_radial_samples"]=SLICES
    item["aura_iris_surface_rings"]=len(RADII)


def inspect_portable_iris(doc,data,node):
    """Bounded embedded colors and the existing blink channel, not an image URI."""
    import struct
    nodes=doc["meshes"]
    views=doc["bufferViews"]
    accessors=doc["accessors"]
    get=lambda rows,i:rows[i] if type(i) is int and 0<=i<len(rows) else {}
    mesh=get(nodes,node.get("mesh"))
    primitives=mesh.get("primitives",[])
    from story_character_gaze import GAZE_PROFILE, GAZE_TARGETS
    expected_targets=["Göz kapama"]
    if node.get("extras",{}).get("aura_eye_gaze")==GAZE_PROFILE:
        expected_targets.extend(name for name,_ in GAZE_TARGETS)
    if len(primitives)!=1 or node.get("skin")!=0 or mesh.get("extras",{}).get("targetNames")!=expected_targets:
        raise ValueError("Ayrıntılı iris mevcut kırpma ve baş iskeletine bağlı olmalı.")
    primitive=primitives[0]
    attributes=primitive.get("attributes",{})
    colors=get(accessors,attributes.get("COLOR_0"))
    points=get(accessors,attributes.get("POSITION"))
    triangles=get(accessors,primitive.get("indices"))
    expected=(len(RADII)+3)*SLICES+2
    if (colors.get("type"),colors.get("componentType"),colors.get("count"),
        points.get("count"),triangles.get("count"))!=("VEC3",5126,expected,expected,6*(expected-2)):
        raise ValueError("İris lifleri veya gerçek üçgen ağı korunmadı.")
    box=get(views,colors.get("bufferView"))
    base=box.get("byteOffset",0);off=colors.get("byteOffset",0);length=box.get("byteLength")
    size=12*expected
    if (box.get("buffer")!=0 or colors.get("sparse") or box.get("byteStride") or
        not all(type(v) is int and v>=0 for v in (base,off,length)) or
        (base+off)%4 or off+size>length or base+length>len(data)):
        raise ValueError("İris renkleri sınırlı gömülü veride olmalı.")
    channel=memoryview(data)[base+off:base+off+size]
    palette=list(struct.iter_unpack("<fff",channel))
    if (not all(math.isfinite(v) and .0009<=v<=1. for color in palette for v in color)
        or len(set(palette))<600 or sum(max(c[i] for c in palette)-min(c[i] for c in palette) for i in range(3))<.035):
        raise ValueError("İris lifleri ayırt edilebilir renk örnekleri içermiyor.")
    material=get(doc["materials"],primitive.get("material")).get("pbrMetallicRoughness",{})
    if abs(material.get("roughnessFactor",1.)-ROUGHNESS)>.001 or material.get("metallicFactor",1.)!=0:
        raise ValueError("Mat iris malzemesi korunmadı.")
    return hashlib.sha256(channel).hexdigest()
