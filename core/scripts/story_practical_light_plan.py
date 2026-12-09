"""Approved decorative luminaires for one existing original story location."""
from __future__ import annotations

import hashlib
import hmac
import json
import re
import stat

from story_staging_plan import coordinate_match, need, object_keys, numeric, portable_xyz

MAX_BYTES=8192
LIGHT_ID=re.compile(r"[a-z][a-z0-9-]{0,23}\Z")
SHA=re.compile(r"[0-9a-f]{64}\Z")
# Linear material emission color. Godot receives a matching display-space tint.
PALETTE={
    "kehribar":((.98,.44,.17),"#fdaf72"),
    "gunisigi":((.98,.89,.76),"#fdf2e2"),
    "ayisigi":((.28,.56,.98),"#90c5fd"),
}
LIMITS={"x_cm":(-220,220),"y_cm":(-90,120),"yukseklik_cm":(145,245),"guc":(55,240),"menzil_cm":(180,500)}
# Generated fixture geometry spans approximately 40 cm laterally,
# so these keep-outs are larger than the fixed bench/planter footprints.
KEEP_OUTS={
    "entry":((105,220,80,120),),
    "workshop":((-220,-26,-24,120),(105,220,83,120)),
    "roof":((-220,-65,-47,120),(65,220,-47,120)),
}
LUMINAIRE_PARTS={"base","stem","arm","shade","diffuser"}
EXTRAS={"aura_light_plan_sha256","aura_practical_light_id","aura_practical_part"}


def unique(items):
    result={}
    for key,value in items:
        need(key not in result,"Işık planında yinelenen JSON alanı var.")
        result[key]=value
    return result


def check_lights(plan,locations):
    object_keys(plan,{"surum","mekan","lambalar"},"Işık planı")
    need(type(plan["surum"]) is int and plan["surum"]==1,"Işık planı sürümü 1 olmalı.")
    room=plan["mekan"]
    need(type(room) is str,"Öyküde bir ışık mekânı seç.")
    locations=[item for item in locations if item.get("id")==room and item.get("kind") in KEEP_OUTS]
    need(len(locations)==1,"Öyküde bulunan bir ışık mekânı seç.")
    limits=KEEP_OUTS[locations[0]["kind"]]
    fixtures=plan["lambalar"]
    need(type(fixtures) is list and 1<=len(fixtures)<=4,"Bir ile dört lamba yerleştir.")
    located={}
    for lamp in fixtures:
        object_keys(lamp,{"id","renk",*LIMITS},"Lamba")
        code=lamp["id"]
        need(type(code) is str and LIGHT_ID.fullmatch(code) and code not in located,
             "Lamba kimliği benzersiz ve 1–24 küçük ASCII harf/rakam/tire olmalı.")
        need(type(lamp["renk"]) is str and lamp["renk"] in PALETTE,"Lamba rengi geçersiz.")
        numeric(lamp,LIMITS)
        x,y=lamp["x_cm"],lamp["y_cm"]
        need(not any(a<=x<=b and c<=y<=d for a,b,c,d in limits),"Lamba sabit mekân donatısıyla çakışıyor.")
        need(all((x-u)**2+(y-v)**2>=90**2 for u,v in located.values()),"Lambalar arasında en az 90 cm bırak.")
        located[code]=(x,y)
    return plan


def read_lights(path,locations,*,approved_sha=None):
    if approved_sha is not None:
        need(type(approved_sha) is str and SHA.fullmatch(approved_sha),"Işık onay izi geçersiz.")
    need(stat.S_ISREG(path.stat().st_mode),"Işık planı normal bir dosya olmalı.")
    with path.open("rb") as reader:
        raw=reader.read(MAX_BYTES+1)
    need(1<=len(raw)<=MAX_BYTES,"Işık planı boş veya 8 KiB sınırını aşıyor.")
    digest=hashlib.sha256(raw).hexdigest()
    if approved_sha is not None:
        need(hmac.compare_digest(digest,approved_sha),"Işık onay izi dosyayla eşleşmiyor.")
    try:
        job=json.loads(raw.decode("utf-8-sig"),object_pairs_hook=unique)
    except (UnicodeError,RecursionError):
        raise ValueError("Işık planı UTF-8 JSON biçiminde olmalı.") from None
    return check_lights(job,locations),raw,digest


def placement(plan,cast,stage=None,*,expanded=False):
    if stage:
        markers=[(a["x_cm"],a["y_cm"]) for a in stage["oyuncular"]]
    else:
        from build_story_game_assets_blender import cast_anchor
        markers=[(round(x*100),round(y*100)) for x,y,_ in
                 (cast_anchor(i,len(cast),expanded) for i in range(len(cast)))]
    for light in plan["lambalar"]:
        x,y=light["x_cm"],light["y_cm"]
        need(all((x-u)**2+(y-v)**2>=60**2 for u,v in markers),"Lamba ile oyuncu işareti arasında en az 60 cm bırak.")


def bulb_origin(lamp):
    return (lamp["x_cm"]/100.+.245,lamp["y_cm"]/100.,lamp["yukseklik_cm"]/100.-.12)


def carries_lights(doc):
    return any(EXTRAS.intersection(n.get("extras",{})) for n in doc.get("nodes",[]))


def verify_lights(doc,location,plan,sha):
    """Match the actual scene hierarchy, geometry, embedded emission and portable positions."""
    nodes=doc["nodes"]
    groups=[(i,n) for i,n in enumerate(nodes) if n.get("extras",{}).get("aura_location_id")==location["id"]]
    need(len(groups)==1 and groups[0][1].get("extras",{}).get("aura_light_plan_sha256")==sha,
         "Lamba kaynağı ile mekân onay izi eşleşmiyor.")
    root,group=groups[0];scene=doc["scenes"][doc.get("scene",0)]
    need(scene.get("nodes")==[root] and not {"matrix","translation","rotation","scale"}.intersection(group),
         "Onaylı ışıklar etkin mekânın değişmez köküne bağlanmalı.")
    need(not any(root in n.get("children",[]) for n in nodes),"Işık mekânı ek bir objeye bağlanamaz.")
    markers=[(i,n) for i,n in enumerate(nodes) if "aura_practical_light_id" in n.get("extras",{})]
    need(len(markers)==len(plan["lambalar"]) and
         {n["extras"]["aura_practical_light_id"] for _,n in markers}=={l["id"] for l in plan["lambalar"]},
         "GLB, tüm onaylı lamba işaretlerini taşımıyor.")
    used_parts=set()
    report=[]
    for lamp in plan["lambalar"]:
        index,node=next((i,n) for i,n in markers if n["extras"]["aura_practical_light_id"]==lamp["id"])
        keys=node["extras"]
        origin=portable_xyz(bulb_origin(lamp))
        need(index in group.get("children",[]) and not {"matrix","rotation","scale","mesh","skin","extensions"}.intersection(node)
             and not any(index in n.get("children",[]) for j,n in enumerate(nodes) if j!=root)
             and coordinate_match(node.get("translation"),origin) and
             {k:keys.get("aura_light_"+k) for k in ("renk","guc","menzil_cm")}=={k:lamp[k] for k in ("renk","guc","menzil_cm")},
             "GLB lamba işareti gerçek konum veya onaylı ayarlarla eşleşmiyor.")
        children=node.get("children",[])
        need(type(children) is list and len(children)==len(LUMINAIRE_PARTS) and
             all(type(i) is int and 0<=i<len(nodes) for i in children) and len(set(children))==len(children),
             "Lamba, ayrılabilir beş gerçek gövde parçası taşımalı.")
        parts={nodes[i].get("extras",{}).get("aura_practical_part"):(i,nodes[i]) for i in children}
        need(set(parts)==LUMINAIRE_PARTS and not set(children)&used_parts,
             "Lamba gövde parçaları yinelenemez veya başka lambaya bağlanamaz.")
        used_parts.update(children)
        for key,(child,part) in parts.items():
            need(not any(child in n.get("children",[]) for j,n in enumerate(nodes) if j!=index),
                 "Bir lamba parçası yalnız bir işaretin çocuğu olmalı.")
            mesh_id=part.get("mesh")
            need(type(mesh_id) is int and 0<=mesh_id<len(doc["meshes"]),"Lamba parçasında gerçek ağ yok.")
            mesh=doc["meshes"][mesh_id]
            prim=mesh["primitives"]
            need(type(prim) is list and len(prim)==1,"Lamba parçaları tek yüzeyli taşınmalı.")
            pos=doc["accessors"][prim[0]["attributes"]["POSITION"]]
            need(pos.get("type")=="VEC3" and pos.get("componentType")==5126 and 8<=pos.get("count",0)<=1000,
                 "Lamba ağ parçası desteklenen geometriyi taşımıyor.")
            material=doc["materials"][prim[0]["material"]]
            light_color=PALETTE[lamp["renk"]][0]
            if key=="diffuser":
                need(coordinate_match(material.get("emissiveFactor"),light_color),
                     "Işık dağıtıcı yüzeyi onaylı rengi gerçekten yaymıyor.")
            else:
                need(not any(material.get("emissiveFactor",[0,0,0])),
                     "Yalnız ışık dağıtıcı yüzeyi ışıldamalı.")
        report.append({**lamp,"origin":origin,"color":PALETTE[lamp["renk"]][1]})
    need(used_parts=={i for i,n in enumerate(nodes) if "aura_practical_part" in n.get("extras",{})},
         "Lamba parçaları onaylı işaretler dışında bulunamaz.")
    return report
