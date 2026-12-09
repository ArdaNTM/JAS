"""Portable, private validation of the authored cartilage in a generated GLB."""
from __future__ import annotations

import math
import struct

from character_ear_craft import ANCHORS, PARTS, PROFILE, TAG, Profile, landmarks, shell, topology
from story_character_gaze import require, vec3


def _index_triangles(doc, data, index, vertices):
    rows=doc["accessors"]
    require(type(index) is int and 0<=index<len(rows),"Kulak ağı üçgen dizisi eksik.")
    entry=rows[index]
    kind=entry.get("componentType")
    fmt={5121:"B",5123:"H",5125:"I"}.get(kind)
    view_index=entry.get("bufferView")
    views=doc["bufferViews"]
    count=entry.get("count")
    require(fmt and entry.get("type")=="SCALAR" and not entry.get("normalized",False) and
            "sparse" not in entry and type(view_index) is int and 0<=view_index<len(views) and
            type(count) is int and 3<=count<=4800 and count%3==0,
            "Kulak ağı sınırlı, gömülü üçgen dizisi olmalı.")
    view=views[view_index]
    begin,offset,length=view.get("byteOffset",0),entry.get("byteOffset",0),view.get("byteLength")
    width=struct.calcsize("<"+fmt)
    require(view.get("buffer")==0 and "byteStride" not in view and
            all(type(value) is int and value>=0 for value in (begin,offset,length)) and
            (begin+offset)%width==0 and offset+count*width<=length and begin+length<=len(data),
            "Kulak üçgenleri dosya sınırları dışında.")
    values=struct.iter_unpack("<"+fmt*3,
        memoryview(data)[begin+offset:begin+offset+count*width])
    result=list(values)
    require(all(all(0<=i<vertices for i in row) for row in result),"Kulak üçgeni tanımsız bir noktaya bağlı.")
    return result


def _attribute_rows(doc, data, index, vertices, formats):
    entries=doc["accessors"]
    require(type(index) is int and 0<=index<len(entries),"Kulak iskelet dizisi eksik.")
    entry=entries[index]
    kind=entry.get("componentType")
    fmt=formats.get(kind)
    views=doc["bufferViews"]; key=entry.get("bufferView")
    require(fmt and entry.get("type")=="VEC4" and entry.get("count")==vertices and
            "sparse" not in entry and not entry.get("normalized",False) and
            type(key) is int and 0<=key<len(views),"Kulak iskelet dizisi sabit dört yerel değerden oluşmalı.")
    view=views[key]
    start,offset,length=view.get("byteOffset",0),entry.get("byteOffset",0),view.get("byteLength")
    step=struct.calcsize("<"+fmt*4)
    require(view.get("buffer")==0 and "byteStride" not in view and
        all(type(v) is int and v>=0 for v in (start,offset,length)) and
        (start+offset)%struct.calcsize("<"+fmt)==0 and offset+vertices*step<=length and start+length<=len(data),
        "Kulak iskelet dizisi dosya sınırları dışında.")
    return struct.iter_unpack("<"+fmt*4,memoryview(data)[start+offset:start+offset+vertices*step])


def _head_binding(doc,data,attrs,vertices):
    skins=doc.get("skins",[])
    require(len(skins)==1 and "joints" in skins[0],"Kulak yalnız seçili portre iskeletine bağlı olmalı.")
    joint_ids=skins[0]["joints"];nodes=doc["nodes"]
    require(type(joint_ids) is list and 1<=len(joint_ids)<=128 and
            all(type(n) is int and 0<=n<len(nodes) for n in joint_ids),"Kulak iskelet bağlantısı tanımsız.")
    heads=[index for index,joint in enumerate(joint_ids) if nodes[joint].get("name")=="bas"]
    require(len(heads)==1,"Kulak için tek bir baş kemiği gerekli.")
    names=_attribute_rows(doc,data,attrs.get("JOINTS_0"),vertices,{5121:"B",5123:"H"})
    loads=_attribute_rows(doc,data,attrs.get("WEIGHTS_0"),vertices,{5126:"f"})
    for ids,weights in zip(names,loads,strict=True):
        require(all(0<=idx<len(joint_ids) for idx in ids) and
                all(math.isfinite(value) and 0.<=value<=1. for value in weights),
                "Kulak ağırlıkları geçerli kemiklere ait olmalı.")
        visible=[(idx,value) for idx,value in zip(ids,weights,strict=True) if value>1e-6]
        require(len(visible)==1 and visible[0][0]==heads[0] and abs(visible[0][1]-1.)<1.e-6,
                "Her kulak noktası tek bütünüyle baş kemiğini izlemeli.")


def _world(point,height):
    x,y,z=point
    # Positive X, positive vertical Y and forward Z; glTF swizzle rotates, not mirrors.
    return x*height,(z+.922)*height,-y*height


def _sample_bins(points):
    grid={}
    for point in points:
        key=tuple(math.floor(coordinate*100_000) for coordinate in point)
        grid.setdefault(key,[]).append(point)
    return grid


def _on_shell(reference,grid,tol=.0000031):
    center=tuple(math.floor(coordinate*100_000) for coordinate in reference)
    for dx in (-1,0,1):
        for dy in (-1,0,1):
            for dz in (-1,0,1):
                for actual in grid.get((center[0]+dx,center[1]+dy,center[2]+dz),()):
                    if math.dist(reference,actual)<=tol:
                        return True
    return False


def plain_pigment_material(material):
    """The authored opaque linear palette is the entire diffuse color.

    The default omitted glTF factor and the explicit neutral factor are
    equivalent. A tinted or image-derived base would multiply the approved
    palette a second time when the native player enables its vertex field.
    """
    require(isinstance(material,dict) and material.get("alphaMode","OPAQUE")=="OPAQUE",
            "Kulak pigmenti opak yerel PBR yüzeyine bağlı olmalı.")
    pbr=material.get("pbrMetallicRoughness")
    require(isinstance(pbr,dict),"Kulak kıkırdak malzemesi eksik.")
    roughness=pbr.get("roughnessFactor")
    require(type(roughness) in (int,float) and math.isfinite(roughness) and
            abs(roughness-.67)<1e-5 and pbr.get("metallicFactor")==0 and
            "baseColorTexture" not in pbr,"Kulak malzemesi yalnız yerel nokta boyası ve mat yüzey olmalı.")
    tint=pbr.get("baseColorFactor",[1.,1.,1.,1.])
    require(type(tint) is list and len(tint)==4 and
            all(type(value) in (int,float) and value==1. for value in tint),
            "Kulak nokta boyasına ikinci bir temel renk eklenemez.")


def inspect_ear_pair(doc,data,nodes,rig,height,head_width):
    """Treat archival v2 face packages without the newer sculpt as unchanged."""
    from story_character_face_craft import embedded_colors

    marked=[node for node in nodes if TAG in node.get("extras",{}) or ANCHORS in node.get("extras",{})]
    if not marked and TAG not in rig:
        return None
    ear_nodes=[node for node in nodes if node.get("extras",{}).get("aura_portrait_part") in PARTS]
    rigid=[node for node in marked if node.get("extras",{}).get("aura_role")=="character-rig"]
    require(len(marked)==3 and rig.get(TAG)==PROFILE and len(rigid)==1 and
            rigid[0]["extras"] is rig and ANCHORS not in rig and len(ear_nodes)==2,
            "Kulak işçiliği yalnız seçili baş ve iki kapalı kıkırdak ağına ait olmalı.")
    side_modes={}
    used=set()
    for node in ear_nodes:
        key=node.get("mesh")
        metadata=node["extras"]
        side=metadata.get("aura_face_side")
        sign={"L":-1,"R":1}.get(side)
        require(node in marked and metadata.get(TAG)==PROFILE and metadata.get("aura_portrait_part")=="ear"
                and sign in (-1,1) and side not in side_modes and type(key) is int and key not in used
                and 0<=key<len(doc["meshes"]) and node.get("skin")==0,
                "Kulak kıkırdağı iki ayrı baş-kemiği ağına bağlanmalı.")
        used.add(key)
        profile=Profile.from_setting(metadata.get(ANCHORS))
        require(abs(profile.center_x-head_width/2)<=.009,"Kulak kökü kendi portre kabuğuna yakın olmalı.")
        spec,faces=shell(profile,sign)
        primitive=doc["meshes"][key].get("primitives",[])
        require(len(primitive)==1 and primitive[0].get("mode",4)==4 and not primitive[0].get("targets"),
                "Kulak tek kapalı, yerel kıkırdak yüzeyi olmalı.")
        surface=primitive[0]
        attrs=surface["attributes"]
        require({"POSITION","NORMAL","COLOR_0","JOINTS_0","WEIGHTS_0"}<=attrs.keys(),
                "Kulak rengi, yüzey normali ve baş ağırlıkları gömülü olmalı.")
        position=attrs["POSITION"]
        entries=doc["accessors"]
        require(type(position) is int and 0<=position<len(entries),"Kulak ağı konum dizisi geçersiz.")
        count=entries[position]["count"]
        require(type(count) is int and len(spec)<=count<=2000,"Kulak ağı düzenlenebilir nokta sınırında olmalı.")
        _head_binding(doc,data,attrs,count)
        points=list(vec3(doc,data,position,count))
        triangles=_index_triangles(doc,data,surface.get("indices"),count)
        welded,triangles_count,volume=topology(points,triangles)
        require(welded==len(spec) and triangles_count==sum(len(row)-2 for row in faces),
                "Kulak kabuğunun fiziksel ağ yoğunluğu veya sürekliliği değişmiş.")
        grid=_sample_bins(points)
        require(all(_on_shell(_world(item.coord,height),grid) for item in spec),
                "Kulak kıvrımı, derinliği, çıkıntısı veya gerçek kabuk konumu uyuşmuyor.")
        root_samples=landmarks(profile,sign)
        relief=(root_samples["kivrim"][0]-root_samples["canak"][0])*sign*height
        require(relief>.0039*height and volume>3.e-6*height**3,"Kulak çanağı gerçek oyuk ve yeterli kapalı hacim taşımalı.")
        colors=embedded_colors(doc,data,attrs["COLOR_0"],count)
        require(len({tuple(round(a,3) for a in c) for c in colors})>=23 and
                max(c[0] for c in colors)-min(c[0] for c in colors)>.017,"Kulak yerel nokta pigmenti eksik.")
        material=surface.get("material")
        require(type(material) is int and 0<=material<len(doc["materials"]),"Kulak kıkırdak malzemesi eksik.")
        plain_pigment_material(doc["materials"][material])
        side_modes[side]={"vertices":welded,"triangles":triangles_count,"volume_cm3":volume*1e6,
                          "relief_mm":relief*1000}
    require(set(side_modes)=={"L","R"},"Her iki gerçek kulak kabuğu bulunmalı.")
    return side_modes
