"""Portable fitted face coloration and two neutral, independently editable expressions."""
from __future__ import annotations

import math
import struct

from character_neck_craft import PROFILE as NECK_PROFILE, TAG as NECK_TAG, ROUGHNESS as NECK_ROUGHNESS, MAX_OFFSET as NECK_LIMIT
from character_smile_attachment import TAG as SMILE_TAG
from story_smile_attachment import inspect_smile_attachment
from character_face_detail_blender import NECK_ROWS

from character_face_detail_blender import NOSE_FIELD, NOSE_PROFILE, nose_region
from character_ear_craft import ANCHORS as EAR_ANCHORS, TAG as EAR_TAG
from character_ear_evidence import inspect_ear_pair
from story_character_gaze import require, vec3
from story_character_lids import morph_points

PROFILE="ten-mimik-1"
LAYER="Ten bölgesi"
TARGETS=("Yanak kaldırma","Çene gerilimi")
ATTR="aura_face_craft"


def selected_faces(ids, portraits):
    """Approved compound scope keeps the precise owner-supplied actor order."""
    from build_story_game_assets_blender import CAST_PACKAGE_BUDGET
    if (len(ids)>CAST_PACKAGE_BUDGET or any(type(actor) is not str or actor not in portraits or
        "sac_dokusu" not in portraits[actor] for actor in ids) or len(set(ids))!=len(ids)):
        raise ValueError("Yüz işçiliği yalnız onaylı v2 portre planındaki farklı karakterlere uygulanır.")
    return tuple(ids)


def selected_face(ids, portraits):
    # The existing direct flag and MCP worker intentionally remain one actor.
    if len(ids)>1:
        raise ValueError("Yüz işçiliği için onaylı v2 portre planından yalnız bir karakter seç.")
    chosen=selected_faces(ids,portraits)
    return chosen[0] if chosen else None


def gaussian(value, width):
    return math.exp(-(value/width)**2)


def color_at(x,y,z,base):
    # Localized living warmth, cool under-eye and restrained chin/forehead shifts.
    # Work in linear light and leave the silhouette/back close to the source skin.
    front=max(0.,min(1.,(-y-.011)/.033))
    cheek=front*gaussian(abs(x)-.038,.017)*gaussian(z+.012,.018)
    vault=front*gaussian(abs(x)-.025,.018)*gaussian(z-.012,.010)
    nose=front*gaussian(x,.010)*gaussian(z+.007,.012)
    chin=front*gaussian(z+.053,.016)
    forehead=front*gaussian(z-.045,.027)
    recess=front*nose_region(x,z)
    offset=(.078*cheek+.044*nose-.019*vault+.033*forehead-.037*recess,
            -.037*cheek-.021*nose-.027*vault-.017*chin+.026*forehead-.028*recess,
            -.004*cheek-.010*nose+.013*vault-.009*chin+.015*forehead-.016*recess)
    return tuple(max(.015,min(.91,a+b)) for a,b in zip(base[:3],offset,strict=True))+(1.,)


def displacement(x,y,z,target,*,ring_radius=.06):
    # Fit the mask to the actual cheek or jaw section. Narrow profiles may
    # never reach an absolute X=.042; anchoring a morph there loses the
    # signed lateral motion almost entirely. X=0 and the lip/eye seams do
    # not move. Small original rear-motion tails stay outside the mouth.
    relative=min(1.,abs(x)/max(.001,ring_radius))
    front=max(0.,min(1.,(-y+.008)/.035))
    if target==TARGETS[0]:
        cheek=gaussian(relative-.68,.18)*gaussian(z+.016,.010)*front
        return 0.,-.0034*cheek,.0059*cheek
    if target==TARGETS[1]:
        side=max(0.,min(1.,(relative-.32)/.40))
        side=side*side*(3.-2.*side)
        jaw=gaussian(relative-.81,.21)*gaussian(z+.047,.014)*side*front
        return math.copysign(.0054*jaw,x),-.0022*jaw,-.0026*jaw
    raise ValueError("Yüz işçiliği hedefi bilinmiyor.")


def ring_radii(points):
    """Blender's fitted loft consists of planarly sampled facial sections."""
    radii={}
    for x,_,z in points:
        key=round(z,6)
        radii[key]=max(radii.get(key,0.),abs(x))
    return radii


def add_face_craft(obj, rig, height, face_origin, skin, *, skin_work=None):
    if skin_work is not None and (len(skin_work[1])!=len(obj.data.vertices)
                                  or len(skin_work[2])!=len(obj.data.vertices)):
        raise ValueError("Yanak tonu, yüz ve özgün ifade çapaları birlikte olmalı.")
    reference=skin_work[2] if skin_work is not None else tuple(tuple(v.co) for v in obj.data.vertices)
    paint=obj.data.color_attributes.new(name=LAYER,type="FLOAT_COLOR",domain="POINT")
    obj.data.color_attributes.active_color=paint
    source=skin.diffuse_color
    for v in obj.data.vertices:
        x,y,z=reference[v.index]
        tint=color_at(x/height,y/height,z/height-face_origin,source)
        if skin_work is not None:
            profile,forms,_=skin_work
            form=forms[v.index]
            if form.affects():tint=profile.shade(tint,form)
        paint.data[v.index].color=tint
    if skin_work is not None:
        from character_lower_face_craft import PROFILE as LOWER_FACE, TAG as LOWER_TAG
        obj[LOWER_TAG]=LOWER_FACE
    # Copy the authored scalar settings to a material unique to this edited face.
    material=skin.copy()
    material.name="Yüz · elle düzenlenebilir ten tonu"
    obj.data.materials[0]=material
    shader=material.node_tree.nodes["Principled BSDF"]
    shader.inputs["Roughness"].default_value=.60
    shader.inputs["Metallic"].default_value=0.
    shader.inputs["Base Color"].default_value=(1.,1.,1.,1.)
    vertex=material.node_tree.nodes.new("ShaderNodeVertexColor")
    vertex.layer_name=LAYER
    vertex.label="Yanak / göz çevresi / alın"
    material.node_tree.links.new(vertex.outputs["Color"],shader.inputs["Base Color"])
    points=[(x/height,y/height,z/height-face_origin) for x,y,z in reference]
    widths=ring_radii(points)
    for target in TARGETS:
        key=obj.shape_key_add(name=target,from_mix=False)
        for v,(x,y,z) in zip(obj.data.vertices,points,strict=True):
            dx,dy,dz=displacement(x,y,z,target,ring_radius=widths[round(z,6)])
            key.data[v.index].co=(v.co.x+dx*height,v.co.y+dy*height,v.co.z+dz*height)
    obj[ATTR]=rig[ATTR]=PROFILE


def has_face_craft(doc):
    return any(set((ATTR,NOSE_FIELD,EAR_TAG,EAR_ANCHORS,NECK_TAG,SMILE_TAG)).intersection(node.get("extras",{})) for node in doc.get("nodes",[])) or any(
        name in TARGETS for mesh in doc.get("meshes",[]) for name in mesh.get("extras",{}).get("targetNames",[]))


def embedded_colors(doc,data,index,count):
    acc=doc["accessors"]
    require(type(index) is int and 0<=index<len(acc),"Yüz ten rengi işaretçisi eksik.")
    entry=acc[index]
    kind=entry.get("componentType")
    widths={"VEC3":3,"VEC4":4}
    width=widths.get(entry.get("type"))
    fmt,divisor={5121:("B",255.),5123:("H",65535.),5126:("f",1.)}.get(kind,("",0))
    views=doc["bufferViews"];key=entry.get("bufferView")
    require(width is not None and kind in (5121,5123,5126) and
            entry.get("normalized",False) is (kind!=5126) and entry.get("count")==count and
            "sparse" not in entry and type(key) is int and 0<=key<len(views),
            "Yüz ten rengi sınırlı gömülü RGB/RGBA olmalı.")
    view=views[key]
    start,offset,length=view.get("byteOffset",0),entry.get("byteOffset",0),view.get("byteLength")
    size=struct.calcsize("<"+fmt*width); alignment=struct.calcsize("<"+fmt)
    stride=view.get("byteStride",size)
    require(view.get("buffer")==0 and type(stride) is int and size<=stride<=256 and stride%alignment==0 and
            all(type(v) is int and v>=0 for v in (start,offset,length)) and
            (start+offset)%alignment==0 and offset+(count-1)*stride+size<=length and start+length<=len(data),
            "Yüz ten rengi paket sınırları dışında.")
    values=[]
    for i in range(count):
        color=tuple(v/divisor for v in struct.unpack_from("<"+fmt*width,data,start+offset+i*stride))
        require(all(math.isfinite(v) and 0<=v<=1 for v in color) and (width==3 or color[3]>=.999),
                "Yüz ten rengi opak ve sonlu olmalı.")
        values.append(color[:3])
    return values


def nose_samples(points):
    """Portable front-depth measurements of the same lower-nose ring."""
    min_z,max_z=min(p[1] for p in points),max(p[1] for p in points)
    height=(max_z-min_z)/.149
    # The outer cap defines height reliably even if the body rig is regrouped.
    z=min_z+height*(.073-.0205)
    ring=[(x/height,depth/height) for x,vertical,depth in points
          if abs(vertical-z)<.00015*height and depth/height>.023 and abs(x)/height<.028]
    result=[]
    for sign in (-1,1):
        region=[(sign*x,depth) for x,depth in ring if sign*x>=-.00001]
        values=[]
        for target in (0.,.0089,.0159):
            nearest=min(region,key=lambda p:abs(p[0]-target),default=None)
            require(nearest is not None and abs(nearest[0]-target)<=.0046,
                    "Burun ucu, girintisi veya kanat kesiti eksik.")
            values.append(nearest[1])
        result.append(tuple(values))
    return result


def inspect_neck_craft(doc,data,nodes,height):
    # Missing tag remains valid for independently pinned archived sources.
    tagged=[node for node in nodes if NECK_TAG in node.get("extras",{})]
    if not tagged:
        return
    require(len(tagged)==1,"Boyun işçiliği tek bir düzenlenebilir yüzeye bağlı olmalı.")
    neck=tagged[0]
    key=neck.get("mesh")
    require(neck["extras"].get(NECK_TAG)==NECK_PROFILE and neck["extras"].get("aura_portrait_part")=="neck"
            and neck.get("skin")==0 and type(key) is int and 0<=key<len(doc["meshes"]),
            "Boyun işçiliğinin kaynak ağı veya iskeleti geçersiz.")
    surfaces=doc["meshes"][key].get("primitives",[])
    require(len(surfaces)==1 and surfaces[0].get("mode",4)==4 and not surfaces[0].get("targets"),
            "Boyun tek bağlı üçgen yüzey olmalı; ek hareket kanalı olamaz.")
    surface=surfaces[0]
    attrs=surface["attributes"]
    pos=attrs.get("POSITION")
    require(type(pos) is int and 0<=pos<len(doc["accessors"]) and
            {"JOINTS_0","WEIGHTS_0"}<=set(attrs), "Boyun konumu veya kemik bağlantısı eksik.")
    count=doc["accessors"][pos]["count"]
    require(type(count) is int and 322<=count<=550,"Düzenlenebilir boyun noktaları bütçe dışında.")
    points=list(vec3(doc,data,pos,count))
    pigment=embedded_colors(doc,data,attrs.get("COLOR_0"),count)
    require(len({tuple(round(v,3) for v in rgb) for rgb in pigment})>=14,
            "Boyun teni gerçek yerel çeşitlilik taşımıyor.")
    key=surface.get("material")
    require(type(key) is int and 0<=key<len(doc["materials"]),"Boyun malzemesi eksik.")
    pbr=doc["materials"][key].get("pbrMetallicRoughness",{})
    require(pbr.get("metallicFactor")==0 and abs(pbr.get("roughnessFactor",-1)-NECK_ROUGHNESS)<.00001
            and "baseColorTexture" not in pbr,"Boyun yerel pigment/PBR bağlantısı değişmiş.")
    # GLB uses +X,+Z,-Y. Verify the true relief against the unchanged contact-ring loft.
    reference={}
    for ring,(z,rx,ry,shift,_) in enumerate(NECK_ROWS):
        for i in range(32):
            a=math.tau*i/32
            s,c=math.sin(a),math.cos(a)
            throat=.0017*math.exp(-((z-.815)/.018)**2)*max(0.,-s)**6
            shoulder=.012*c*c if z<.776 else 0.
            ref=round(rx*c,5),round(z-shoulder,5),i>=16
            reference.setdefault(ref,[]).append((ring,-ry*s-shift+throat))
    contact=0
    raised=set()
    concave=set()
    for px,vertical,depth in points:
        x,z,d=px/height,vertical/height,depth/height
        require(all(math.isfinite(v) for v in (x,z,d)),"Boyun konumu sonlu olmalı.")
        if abs(x)<.0001 and (abs(z-.751)<.0001 or abs(z-.868)<.0001):
            continue
        options=reference.get((round(x,5),round(z,5),d>0),[])
        if not options:
            # At the two unsculpted lateral seams the Y shift puts both
            # half rings behind zero. Identity is still fixed by X and Z.
            options=reference.get((round(x,5),round(z,5),d<=0),[])
        require(bool(options),"Boyun özgün X/Z temas düzenini korumalı.")
        ring,base=min(options,key=lambda row:abs(row[1]-d))
        delta=d-base
        require(abs(delta)<NECK_LIMIT+.00003,"Boyun kabartması düzenleme sınırını aştı.")
        if ring not in range(3,8) or base<=.011:
            require(abs(delta)<.000035,"Boyun temas halkaları veya arka yüzey değişti.")
            contact+=1
        if delta>.00055 and abs(x)>.004:raised.add(-1 if x<0 else 1)
        if delta<-.00036:concave.add(round(z,5))
    require(contact>=220 and raised=={-1,1} and len(concave)>=2,
            "Boyunda iki gerçek kas hattı ve bağımsız geçiş girintileri gerekli.")


def inspect_face_craft(doc,data,nodes,rig,declared):
    part=[node for node in nodes if node.get("extras",{}).get(ATTR) is not None and node.get("mesh") is not None]
    tags=[node.get("extras",{}).get(ATTR) for node in nodes if ATTR in node.get("extras",{})]
    require(declared==rig.get(ATTR)==PROFILE and tags==[PROFILE,PROFILE] and len(part)==1 and
            part[0].get("extras",{}).get("aura_portrait_part")=="face" and part[0].get("skin")==0,
            "Yüz işçiliği tek düzenlenebilir yüz ve onun iskeletine bağlı olmalı.")
    selected=part[0]
    meshes=doc["meshes"]
    key=selected["mesh"]
    marked={i for i,mesh in enumerate(meshes)
            if set(TARGETS).intersection(mesh.get("extras",{}).get("targetNames",[]))}
    require(type(key) is int and 0<=key<len(meshes) and marked=={key},
            "Yanak ve çene yalnız seçili yüz ağında bulunabilir.")
    mesh=meshes[key]
    require(mesh.get("extras",{}).get("targetNames")==["Gülümseme",*TARGETS]
            and mesh.get("weights")==[0,0,0] and selected.get("weights",[0,0,0])==[0,0,0],
            "Yüz işçiliği gülümsemeden ayrı, nötr iki hedef taşımalı.")
    primitives=mesh.get("primitives",[])
    require(len(primitives)==1 and primitives[0].get("mode",4)==4,"Tek düzenlenebilir yüz yüzeyi gerekli.")
    surface=primitives[0]
    attributes=surface["attributes"]
    position=attributes.get("POSITION")
    entries=doc["accessors"]
    require(type(position) is int and 0<=position<len(entries),"Yüz ağının konumu eksik.")
    count=entries[position]["count"]
    require(type(count) is int and 700<=count<=1200,"Yüz ağı nokta bütçesi dışında.")
    points=list(vec3(doc,data,position,count))
    head_height=max(p[1] for p in points)-min(p[1] for p in points)
    require(all(math.isfinite(v) for p in points for v in p) and .11<=head_height<=.37,
            "Yüz ölçüsü sonlu ve yerel karakter ölçüleri içinde olmalı.")
    scale=head_height/.22946
    noses=[node for node in nodes if NOSE_FIELD in node.get("extras",{})]
    if noses:
        require(noses==[selected] and selected["extras"][NOSE_FIELD]==NOSE_PROFILE and count>=1000,
                "Burun ayrıntısı yalnız sıklaştırılmış seçili yüz ağına bağlı olmalı.")
        samples=nose_samples(points)
        require(all(center-hollow>.007 and wing-hollow>.001 for center,hollow,wing in samples),
                "İki burun girintisi gerçek yerel profil geometrisinde korunmadı.")
        require(max(abs(l-r) for l,r in zip(samples[0],samples[1],strict=True))<.00015,
                "Burun kesitlerinin sağ/sol dengesi korunmadı.")
    face_width=max(p[0] for p in points)-min(p[0] for p in points)
    height=head_height/.149
    inspect_ear_pair(doc,data,nodes,rig,height,face_width/height)
    colors=embedded_colors(doc,data,attributes.get("COLOR_0"),count)
    require(len(set(tuple(round(v,3) for v in c) for c in colors))>=30 and
            max(c[0] for c in colors)-min(c[0] for c in colors)>.035,
            "Yüzün gerçek bölgesel ten çeşitliliği kaybolmuş.")
    material_index=surface.get("material")
    require(type(material_index) is int and 0<=material_index<len(doc["materials"]),"Yüz malzemesi eksik.")
    pbr=doc["materials"][material_index].get("pbrMetallicRoughness",{})
    require(pbr.get("metallicFactor")==0 and abs(pbr.get("roughnessFactor",-1)-.60)<.00001
            and "baseColorTexture" not in pbr,"Yüzün yerel ten/PBR bağlantısı değişmiş.")
    targets=surface.get("targets",[])
    require(len(targets)==3,"Üç ayrı düzenlenebilir yüz hedefi gerekli.")
    movement=[]
    for index,target in enumerate(targets[1:]):
        values=list(morph_points(doc,data,target.get("POSITION"),count))
        # Portable conversion is +X,+Z,-Y (Blender local); independent regions move discernibly.
        lengths=[math.sqrt(dx*dx+dy*dy+dz*dz) for dx,dy,dz in values]
        require(all(math.isfinite(n) and n<=.022 for n in lengths) and
                15<=sum(n>.001*scale for n in lengths) and .0032*scale<max(lengths),
                "Yüz hareketi kaybolmuş veya tasarım sınırı dışında.")
        axis=1 if index==0 else 0
        component=[v[axis] for v in values]
        require(max(component)>.003*scale and (index==0 or min(component)<-.003*scale),
                "Yanak yükselmesi veya iki yana çene gerilimi korunumuyor.")
        movement.append(lengths)
    require(any(abs(a-b)>.004*scale for a,b in zip(*movement,strict=True)),
            "Yanak ve çene hedefleri aynı hareket olamaz.")
    for animation in doc.get("animations",[]):
        require(not any(ch.get("target",{}).get("path")=="weights" and
                        nodes[ch["target"]["node"]].get("mesh")==key for ch in animation["channels"]),
                "Yüz işçiliği hedefi kendiliğinden oynatılmaz.")
    inspect_neck_craft(doc,data,nodes,height)
    inspect_smile_attachment(doc,data,nodes,rig,surface,count)
    return PROFILE
