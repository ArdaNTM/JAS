"""Non-rigid editable left/right brow expressions for generated civilian portraits."""
from __future__ import annotations

import math

from story_character_gaze import require, vec3

BROW_PROFILE = "kas-kavis-1"
BROW_TARGETS = ("Kaş çatma", "Kaş kavisleme")


def select_brow_cast(ids, cast):
    selection = set(ids)
    if len(selection) != len(ids) or not selection <= {actor["id"] for actor in cast}:
        raise ValueError("Kaş mimikleri için öyküdeki farklı karakter kimliklerini seç.")
    return selection


def brow_point(p, center, width, sign, name, front):
    """Medial knit vs a raised middle; maintain depth relative to the face loft."""
    x,y,z=p
    t=max(0.,min(1.,.5+.5*sign*(x-center)/width))
    if name == BROW_TARGETS[0]:
        inner=(1.-t)**1.85
        xx=x-sign*.0017*inner
        zz=z-.0037*inner+.00065*math.sin(math.pi*t)
    elif name == BROW_TARGETS[1]:
        bell=math.sin(math.pi*t)**1.25
        xx=x+sign*.00065*bell
        zz=z+.00075+.0041*bell
    else:
        raise ValueError("Bilinmeyen kaş mimiği.")
    return xx,y+front(xx,zz)-front(x,z),zz


def has_brow_expression(doc):
    return any("aura_brow_expression" in node.get("extras",{}) for node in doc.get("nodes",[])) or any(
        name in BROW_TARGETS for mesh in doc.get("meshes",[])
        for name in mesh.get("extras",{}).get("targetNames",[]))


def inspect_brows(doc, binary, nodes, rig, declared):
    brows=[node for node in nodes if node.get("extras",{}).get("aura_portrait_part")=="brow"
           and node.get("extras",{}).get("aura_brow_expression")==BROW_PROFILE]
    require(declared==rig.get("aura_brow_expression")==BROW_PROFILE and len(brows)==2
            and {n["extras"].get("aura_face_side") for n in brows}=={"L","R"},
            "İki ayrı işaretli kaş ağı gerekli.")
    mesh_ids={n.get("mesh") for n in brows}
    require(len(mesh_ids)==2 and mesh_ids=={i for i,mesh in enumerate(doc["meshes"])
            if set(BROW_TARGETS).intersection(mesh.get("extras",{}).get("targetNames",[]))},
            "Mimik hedefleri yalnız seçili iki kaş ağında olabilir.")
    for animation in doc.get("animations",[]):
        for channel in animation["channels"]:
            target=channel["target"]
            if target.get("path")=="weights":
                key=target.get("node")
                require(type(key) is int and 0<=key<len(nodes) and nodes[key].get("mesh") not in mesh_ids,
                        "Kaş hedefleri onaysız klip ağırlıklarıyla sürülemez.")
    for node in brows:
        index=node.get("mesh")
        require(node.get("skin")==0 and type(index) is int and 0<=index<len(doc["meshes"])
                and node.get("weights",[0,0,0])==[0,0,0], "Kaş iskeletli ve nötr olmalı.")
        mesh=doc["meshes"][index]
        prims=mesh.get("primitives",[])
        require(mesh.get("extras",{}).get("targetNames")==["Kaş kaldır",*BROW_TARGETS]
                and mesh.get("weights")==[0,0,0] and len(prims)==1,
                "Bağımsız iki hedef ve eski kaldırma mimiği gerekli.")
        prim=prims[0]
        base=prim["attributes"]["POSITION"]; accessors=doc["accessors"]
        require(type(base) is int and 0<=base<len(accessors),"Kaş temel ağı geçersiz.")
        count=accessors[base]["count"]
        targets=prim.get("targets",[])
        require(len(targets)==3,"Kaş ağı gerçek mimik yer değiştirmeleri taşımalı.")
        for i in (1,2):
            # Portable glTF stores Blender height delta in Y; lateral is X.
            ys=[]
            xs=[]
            for x,y,z in vec3(doc,binary,targets[i].get("POSITION"),count):
                require(all(math.isfinite(v) for v in (x,y,z))
                        and abs(x)<.005 and abs(y)<.014 and abs(z)<.016,"Kaş yer değiştirmesi sınır dışında.")
                xs.append(x);ys.append(y)
            require(max(ys)-min(ys)>.004,"Kaş yalnız ötelememeli; gerçek kavis değişmeli.")
            if i==1:
                require(min(ys)<-.004 and max(ys)>-.00005 and max(xs)-min(xs)>.002,
                        "Çatma mimiği kaşın iç uçlarını indirmeli ve yaklaştırmalı.")
            else:
                require(min(ys)>.0005 and max(ys)>.006,
                        "Kavis mimiği kaş gövdesini kaldırmalı.")
    return True
