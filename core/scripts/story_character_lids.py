"""Portable upper/lower eyelid expression with fitted, shared aperture seams."""
from __future__ import annotations

import math
import struct

from story_character_gaze import require, vec3

LID_PROFILE="goz-acikligi-1"
LID_TARGETS=("Göz kısma", "Gözü geniş açma")
LID_ROLES={"upper":"lid","lower":"lid","sclera":"eye","lash":"lash"}


def select_lid_cast(ids, cast):
    selection=set(ids)
    if len(selection)!=len(ids) or not selection<={actor["id"] for actor in cast}:
        raise ValueError("Göz açıklığı için öyküdeki farklı karakter kimliklerini seç.")
    return selection


def aperture_motion(u,z,low,high,role,target):
    """Metre-proportional deltas; fixed corners, no float at the lid/sclera seam."""
    shape=max(0.,1.-u*u)**.74
    if target==LID_TARGETS[0]:
        upper,lower=-.0038*shape,.0022*shape
        forward=-.0047*shape**.5
    elif target==LID_TARGETS[1]:
        upper,lower=.0032*shape,-.00165*shape
        forward=0.
    else:
        raise ValueError("Bilinmeyen göz açıklığı.")
    if role=="sclera":
        t=max(0.,min(1.,(z-low)/max(.000001,high-low)))
        return 0.,lower+(upper-lower)*t
    if role=="lash":
        return forward,upper
    edge=high if role=="upper" else low
    span=(.006 if role=="upper" else .0045)*(.16+.84*shape)
    amt=max(0.,1.-abs(z-edge)/span)
    amt=amt*amt*(3.-2.*amt)
    # The squint ribbon must actually cover the front curvature of the iris.
    # Preserve a wider occlusion cushion, tapered into the old skin at the
    # edge of the ribbon, instead of matching the steeper motion falloff.
    cover=min(1.,amt*3.2)
    return forward*cover,(upper if role=="upper" else lower)*amt


def has_lid_expression(doc):
    return any("aura_lid_expression" in n.get("extras",{}) for n in doc.get("nodes",[])) or any(
        name in LID_TARGETS for mesh in doc.get("meshes",[]) for name in mesh.get("extras",{}).get("targetNames",[]))



def morph_points(doc,data,index,count):
    """Blender emits sparse zero-base stock eyelid deltas at fixed corners."""
    accessors=doc["accessors"]
    require(type(index) is int and 0<=index<len(accessors),"Göz hedef dizisi geçersiz.")
    entry=accessors[index]
    if "sparse" not in entry:
        return vec3(doc,data,index,count)
    require(set(entry)<={"componentType","count","max","min","sparse","type"} and
            entry.get("type")=="VEC3" and entry.get("componentType")==5126 and
            type(count) is int and entry.get("count")==count and 1<=count<=1200,
            "Yoğun olmayan göz hedefi yalnız sınırlı sıfır tabanlı VEC3 olabilir.")
    sparse=entry["sparse"]
    n=sparse.get("count")
    require(set(sparse)=={"count","indices","values"} and type(n) is int and 1<=n<=count,
            "Yoğun olmayan göz hedefi sayısı geçersiz.")
    pointers=sparse["indices"];vectors=sparse["values"]
    kind=pointers.get("componentType")
    require(kind in (5121,5123) and set(pointers)<={"bufferView","byteOffset","componentType"}
            and set(vectors)<={"bufferView","byteOffset"},"Göz hedefi sıralı küçük yerel diziler içermeli.")
    def area(field,size,alignment):
        views=doc["bufferViews"];key=field.get("bufferView")
        require(type(key) is int and 0<=key<len(views),"Göz hedef ağı adresi geçersiz.")
        view=views[key]
        start,offset,length=view.get("byteOffset",0),field.get("byteOffset",0),view.get("byteLength")
        require(view.get("buffer")==0 and "byteStride" not in view and
                all(type(v) is int and v>=0 for v in (start,offset,length)) and
                (start+offset)%alignment==0 and offset+size<=length and start+length<=len(data),
                "Göz hedef ağı paket sınırları dışında.")
        return memoryview(data)[start+offset:start+offset+size]
    size=1 if kind==5121 else 2
    indices=struct.iter_unpack("<B" if size==1 else "<H",area(pointers,n*size,size))
    values=struct.iter_unpack("<fff",area(vectors,n*12,4))
    points=[(0.,0.,0.)]*count
    previous=-1
    for (i,),value in zip(indices,values,strict=True):
        require(previous<i<count,"Göz hedef dizini sıralı ve benzersiz olmalı.")
        points[i]=value
        previous=i
    return points


def inspect_lids(doc,binary,nodes,rig,declared):
    relevant=[n for n in nodes if n.get("extras",{}).get("aura_lid_expression")==LID_PROFILE and "mesh" in n]
    sides={(n["extras"].get("aura_face_side"),n["extras"].get("aura_lid_role"),n["extras"].get("aura_portrait_part"))
           for n in relevant}
    require(declared==rig.get("aura_lid_expression")==LID_PROFILE and len(relevant)==8 and
            sides=={(side,role,part) for side in "LR" for role,part in LID_ROLES.items()},
            "İki gözde üst/alt göz kapağı, kirpik ve göz akı ayrı ayrı gerekli.")
    mesh_ids={n.get("mesh") for n in relevant}
    require(len(mesh_ids)==8 and mesh_ids=={i for i,mesh in enumerate(doc["meshes"])
            if set(LID_TARGETS).intersection(mesh.get("extras",{}).get("targetNames",[]))},
            "Göz açıklığı yalnız sekiz seçili yüzeyde olabilir.")
    for animation in doc.get("animations",[]):
        for channel in animation["channels"]:
            target=channel["target"]
            if target.get("path")=="weights":
                key=target.get("node")
                require(type(key) is int and 0<=key<len(nodes) and nodes[key].get("mesh") not in mesh_ids,
                        "Göz açıklığı onaysız klip ağırlıklarıyla sürülemez.")
    for node in relevant:
        index=node.get("mesh")
        require(node.get("skin")==0 and type(index) is int and 0<=index<len(doc["meshes"]) and
                node.get("weights",[0,0,0])==[0,0,0],"Göz açıklığı ağı başa bağlı ve nötr olmalı.")
        mesh=doc["meshes"][index];prims=mesh.get("primitives",[])
        require(mesh.get("extras",{}).get("targetNames")==["Göz kapama",*LID_TARGETS] and
                mesh.get("weights")==[0,0,0] and len(prims)==1,"Ayrı kırpma ve açıklık hedefleri gerekli.")
        prim=prims[0];base=prim["attributes"]["POSITION"];accessors=doc["accessors"]
        require(type(base) is int and 0<=base<len(accessors),"Göz temel ağı geçersiz.")
        count=accessors[base]["count"];targets=prim.get("targets",[])
        require(len(targets)==3,"Üç ayrı düzenlenebilir göz hedefi gerekli.")
        role=node["extras"]["aura_lid_role"]
        for i in (1,2):
            ys=[]
            for x,y,z in morph_points(doc,binary,targets[i].get("POSITION"),count):
                require(all(math.isfinite(v) for v in (x,y,z)) and abs(x)<.000003 and
                        abs(y)<.010 and (-.000003<=z<.0095 if i==1 else abs(z)<.000003),
                        "Göz açıklığı yer değiştirmesi sınır dışında.")
                ys.append(y)
            rise=role=="lower" if i==1 else role in ("upper","lash")
            if role=="sclera":
                require(min(ys)<-.0017 and max(ys)>.0017,"Göz akı iki yönde açılmalı ve kısılmalı.")
            elif rise:
                require(max(ys)>.0017 and min(ys)>-.000003,"Göz kapağı gereken yöne açılmıyor.")
            else:
                require(min(ys)<-.0017 and max(ys)<.000003,"Göz kapağı gereken yöne kısılmıyor.")
    return True
