"""Non-rigid editable left/right brow expressions for generated civilian portraits."""
from __future__ import annotations

import math

from story_character_gaze import require, vec3
from character_brow_craft import COLUMNS, ROWS, PROFILE as CONTOUR, TAG as CONTOUR_TAG, ROUGHNESS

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
    return any({"aura_brow_expression",CONTOUR_TAG}.intersection(node.get("extras",{})) for node in doc.get("nodes",[])) or any(
        name in BROW_TARGETS for mesh in doc.get("meshes",[])
        for name in mesh.get("extras",{}).get("targetNames",[]))


def inspect_contour(doc,binary,node,surface,count,base):
    # Caller already verified a single skinned and neutral surface with
    # precisely the three historical morph targets.
    from story_character_face_craft import embedded_colors
    minimum=COLUMNS*len(ROWS)*2
    require(type(count) is int and minimum<=count<=780,"Kaşın kapalı lif ağı bütçe dışında.")
    attributes=surface["attributes"]
    require(surface.get("mode",4)==4 and {"JOINTS_0","WEIGHTS_0"}<=set(attributes),
            "Kaş lif ağı tek kemikli üçgen yüzey olmalı.")
    positions=list(vec3(doc,binary,base,count))
    axes=tuple(zip(*positions,strict=True))
    require(all(math.isfinite(v) for position in positions for v in position) and
            .026<max(axes[0])-min(axes[0])<.10 and .004<max(axes[1])-min(axes[1])<.035,
            "Kaşın gerçek kavis yüksekliği veya genişliği geçersiz.")
    # Every transverse front row has an independent thin rear at the same
    # X/Z. Verify this physical shell, not just an extrusion label.
    twins={}
    for x,y,z in positions:
        twins.setdefault((x,y),set()).add(z)
    spread=[max(z)-min(z) for z in twins.values()]
    require(len(twins)==minimum//2 and all(.00165<depth<.0048 for depth in spread),
            "Kaş açık düz yüzey veya yüzle ilgisiz taşan bir kütle olamaz.")
    colors=embedded_colors(doc,binary,attributes.get("COLOR_0"),count)
    require(len({tuple(round(v,3) for v in rgb) for rgb in colors})>=23 and
            max(c[0] for c in colors)-min(c[0] for c in colors)>.019,
            "Gerçek bölgesel kaş pigmenti eksik.")
    material=surface.get("material")
    require(type(material) is int and 0<=material<len(doc["materials"]),"Kaş malzemesi eksik.")
    pbr=doc["materials"][material].get("pbrMetallicRoughness",{})
    require(pbr.get("metallicFactor")==0 and abs(pbr.get("roughnessFactor",-1)-ROUGHNESS)<.00001
            and "baseColorTexture" not in pbr and not doc["materials"][material].get("alphaMode"),
            "Kaş alfasız gömülü pigment kullanmalı.")
    raise_values=list(vec3(doc,binary,surface["targets"][0].get("POSITION"),count))
    require(all(abs(x)<.000001 and .0045<y<.011 and abs(z)<.016 for x,y,z in raise_values) and
            max(z for _,_,z in raise_values)-min(z for _,_,z in raise_values)>.0005,
            "Kaş kaldırma alın hareketini takip etmeli, düz bir parça gibi kaymamalı.")


def inspect_brows(doc, binary, nodes, rig, declared):
    brows=[node for node in nodes if node.get("extras",{}).get("aura_portrait_part")=="brow"
           and node.get("extras",{}).get("aura_brow_expression")==BROW_PROFILE]
    require(declared==rig.get("aura_brow_expression")==BROW_PROFILE and len(brows)==2
            and {n["extras"].get("aura_face_side") for n in brows}=={"L","R"},
            "İki ayrı işaretli kaş ağı gerekli.")
    sculpted=[node for node in nodes if CONTOUR_TAG in node.get("extras",{})]
    if sculpted:
        require(rig.get("aura_face_craft")=="ten-mimik-1" and sculpted==brows and
                all(node["extras"].get(CONTOUR_TAG)==CONTOUR for node in sculpted),
                "İşlenmiş iki kaşın hem kaş hem yüz cila onayı gerekli.")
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
        if sculpted:inspect_contour(doc,binary,node,prim,count,base)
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
