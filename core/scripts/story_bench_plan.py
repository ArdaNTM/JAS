"""Reviewed original workshop cabinet and its closed portable geometry."""
from __future__ import annotations

import hashlib
import hmac
import json
import re
import stat

from story_staging_plan import coordinate_match, need, numeric, object_keys, portable_xyz

MAX_BYTES=8192
ID=re.compile(r"[a-z][a-z0-9-]{0,23}\Z")
SHA=re.compile(r"[0-9a-f]{64}\Z")
FINISHES={
    "petrol":(.038,.19,.207),
    "ceviz":(.26,.13,.066),
    "grafit":(.084,.088,.10),
}
RANGES={"x_cm":(55,170),"y_cm":(10,65),"genislik_cm":(100,140),"cekmece_sayisi":(2,3),"acilim_cm":(18,30)}
BODY_PARTS={"side_l","side_r","back","base","top","plinth","mat","rail"}
DRAWER_PARTS={"front","pan","side_l","side_r","back","knob_l","knob_r","handle"}
EXTRAS={"aura_bench_sha256","aura_bench_id","aura_bench_part","aura_bench_slot","aura_bench_drawer"}
DEPTH_CM=48
FLOOR_CM=10


def unique(items):
    result={}
    for key,value in items:
        need(key not in result,"Tezgâh planında yinelenen JSON alanı var.")
        result[key]=value
    return result


def check_bench(job,locations):
    object_keys(job,{"surum","mekan","tezgah"},"Tezgâh planı")
    need(type(job["surum"]) is int and job["surum"]==1,"Tezgâh planı sürümü 1 olmalı.")
    room=job["mekan"]
    need(type(room) is str and sum(r.get("id")==room and r.get("kind")=="workshop" for r in locations)==1,
         "Tezgâh için öyküde var olan bir atölye seç.")
    bench=job["tezgah"]
    object_keys(bench,{"id","renk",*RANGES},"Tezgâh")
    need(type(bench["id"]) is str and ID.fullmatch(bench["id"]),"Tezgâh kimliği 1–24 küçük ASCII harf/rakam/tire olmalı.")
    need(type(bench["renk"]) is str and bench["renk"] in FINISHES,"Tezgâh yüzey rengi geçersiz.")
    numeric(bench,RANGES)
    return job


def plan_bounds(bench):
    x,y=bench["x_cm"],bench["y_cm"]
    inset=bench["genislik_cm"]*.5+18
    return x-inset,x+inset,y-DEPTH_CM*.5-bench["acilim_cm"]-18,y+DEPTH_CM*.5+18


def accept_lamp_clearance(plan,practical=None):
    if not practical or practical["mekan"]!=plan["mekan"]:
        return
    xmin,xmax,ymin,ymax=plan_bounds(plan["tezgah"])
    need(not any(xmin<=lamp["x_cm"]<=xmax and ymin<=lamp["y_cm"]<=ymax for lamp in practical["lambalar"]),
         "Bir lamba, çekmecenin açık dolaşım alanıyla çakışıyor.")


def read_bench(path,locations,*,approved_sha=None):
    if approved_sha is not None:
        need(type(approved_sha) is str and SHA.fullmatch(approved_sha),"Tezgâh onay izi geçersiz.")
    need(stat.S_ISREG(path.stat().st_mode),"Tezgâh planı normal bir dosya olmalı.")
    with path.open("rb") as reader:
        raw=reader.read(MAX_BYTES+1)
    need(1<=len(raw)<=MAX_BYTES,"Tezgâh planı boş veya 8 KiB sınırını aşıyor.")
    digest=hashlib.sha256(raw).hexdigest()
    if approved_sha is not None:
        need(hmac.compare_digest(digest,approved_sha),"Tezgâh onay izi dosyayla eşleşmiyor.")
    try:
        job=json.loads(raw.decode("utf-8-sig"),object_pairs_hook=unique)
    except (UnicodeError,RecursionError):
        raise ValueError("Tezgâh planı UTF-8 JSON biçiminde olmalı.") from None
    return check_bench(job,locations),raw,digest


def origin(bench):
    return bench["x_cm"]/100.,bench["y_cm"]/100.,FLOOR_CM/100.


def drawer_levels(bench):
    step=.62/bench["cekmece_sayisi"]
    return [.17+(i+.5)*step for i in range(bench["cekmece_sayisi"])]


def carries_bench(doc):
    return any(EXTRAS.intersection(n.get("extras",{})) for n in doc.get("nodes",[]))


def verify_bench(doc,location,job,sha):
    """Cross-check actual portable hierarchy, shapes, bounds and finish."""
    nodes=doc["nodes"]
    roots=[(i,n) for i,n in enumerate(nodes) if n.get("extras",{}).get("aura_location_id")==location["id"]]
    need(len(roots)==1 and roots[0][1].get("extras",{}).get("aura_bench_sha256")==sha,
         "Tezgâh kaynak izi sahne köküyle eşleşmiyor.")
    group_index,group=roots[0]
    grouped=doc["scenes"][doc.get("scene",0)].get("nodes")
    need(grouped==[group_index] and not {"matrix","translation","rotation","scale"}.intersection(group)
         and all(group_index not in n.get("children",[]) for n in nodes),
         "Tezgâh etkin sahnenin gerçek koordinatlarına yerleşmeli.")
    data=job["tezgah"]
    anchors=[(i,n) for i,n in enumerate(nodes) if "aura_bench_id" in n.get("extras",{})]
    need(len(anchors)==1,"Sahnede tam bir tezgâh kökü olmalı.")
    root,anchor=anchors[0]
    need(anchor["extras"]["aura_bench_id"]==data["id"] and root in group.get("children",[])
         and coordinate_match(anchor.get("translation"),portable_xyz(origin(data))),
         "Tezgâh konumu onaylanan planla eşleşmiyor.")
    used_parts=set();used_drawers=set()

    def exact_parent(parent,child):
        return all(child not in n.get("children",[]) for i,n in enumerate(nodes) if i!=parent)

    def verify_parts(parts,parent,slot,expected):
        seen={}
        for i in parts:
            need(type(i) is int and 0<=i<len(nodes) and i not in used_parts and exact_parent(parent,i),
                 "Tezgâh parçaları başka işaretlere bağlanamaz.")
            mesh_node=nodes[i];props=mesh_node["extras"];role=props["aura_bench_part"]
            need(role in expected and role not in seen and props.get("aura_bench_slot")==slot,
                 "Tezgâh parçasının gövde/çekmece bağı geçersiz.")
            need(not {"matrix","translation","rotation","scale","skin","children","camera"}.intersection(mesh_node),
                 "Tezgâh parçası tanınmayan yerlere veya işaretlere bağlı.")
            mesh=doc["meshes"][mesh_node["mesh"]]
            primitive=mesh["primitives"]
            need(len(primitive)==1,"Tezgâh parçası bir düzenlenebilir ağ yüzeyi taşımalı.")
            position=doc["accessors"][primitive[0]["attributes"]["POSITION"]]
            need(position.get("type")=="VEC3" and position.get("componentType")==5126 and 8<=position.get("count",0)<=1000,
                 "Tezgâh parçasının gerçek köşeleri eksik.")
            seen[role]=position
            used_parts.add(i)
            if role in {"front","side_l","side_r"}:
                material=doc["materials"][primitive[0]["material"]]
                rgb=material["pbrMetallicRoughness"]["baseColorFactor"]
                need(coordinate_match(rgb,[*FINISHES[data["renk"]],1.]),
                     "Görünen tezgâh kaplaması onaylı renkle eşleşmiyor.")
        need(set(seen)==expected,"Tezgâhta bütün düzenlenebilir sağlam parçalar bulunmalı.")
        return seen

    need(exact_parent(group_index,root) and not {"matrix","rotation","scale","mesh","skin","camera"}.intersection(anchor),
         "Tezgâh kökü tek bir sabit yerleşim taşımalı.")
    children=anchor.get("children",[])
    need(type(children) is list and all(type(i) is int and 0<=i<len(nodes) for i in children)
         and len(children)==len(set(children)),"Tezgâh çocukları geçersiz.")
    body=[i for i in children if "aura_bench_part" in nodes[i].get("extras",{})]
    moving=[i for i in children if "aura_bench_drawer" in nodes[i].get("extras",{})]
    need(len(body)+len(moving)==len(children) and len(moving)==data["cekmece_sayisi"],
         "Tezgâh bağımsız, onaylanan çekmece sayısını taşımıyor.")
    body_mesh=verify_parts(body,root,0,BODY_PARTS)
    top=body_mesh["top"]
    width=top["max"][0]-top["min"][0]
    need(abs(width-data["genislik_cm"]/100.)<.00003,"Tezgâh tablası onaylanan fiziksel genişliği taşımıyor.")
    mounts=[]
    for slot,height in enumerate(drawer_levels(data),1):
        ids=[i for i in moving if nodes[i]["extras"].get("aura_bench_drawer")==slot]
        need(len(ids)==1,"Çekmece kimliği yineleniyor.")
        i=ids[0];drawer=nodes[i]
        need(exact_parent(root,i) and not {"matrix","rotation","scale","mesh","skin","camera"}.intersection(drawer)
             and coordinate_match(drawer.get("translation"),portable_xyz((0,0,height)))
             and drawer["extras"].get("aura_drawer_travel_cm")==data["acilim_cm"],
             "Taşınabilir çekmece kapalı konum ve onaylı açılma mesafesini taşımalı.")
        parts=verify_parts(drawer.get("children",[]),i,slot,DRAWER_PARTS)
        front,handle=parts["front"],parts["handle"]
        # Positive Z is outward on import. The grab bar is genuinely in
        # front of the removable drawer rather than fused with its panel.
        need(handle["min"][2]>front["max"][2] and parts["pan"]["max"][2]<front["max"][2],
             "Çekmece önü, kulpu ve iç tabanı doğru fiziksel sırada değil.")
        used_drawers.add(i)
        mounts.append({"slot":slot,"origin":portable_xyz((0,0,height)),"travel":data["acilim_cm"]/100.})
    need(used_parts=={i for i,n in enumerate(nodes) if "aura_bench_part" in n.get("extras",{})} and
         used_drawers=={i for i,n in enumerate(nodes) if "aura_bench_drawer" in n.get("extras",{})},
         "Taşınabilir tezgâh dışında beklenmedik çekmece parçası var.")
    return {"id":data["id"],"origin":portable_xyz(origin(data)),"drawers":mounts}
