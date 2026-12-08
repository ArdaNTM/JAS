"""Approved, bounded modular rear-wall furnishing for an original workshop."""
from __future__ import annotations

import hashlib
import hmac
import json
import re
import stat

from story_bench_plan import FINISHES
from story_staging_plan import coordinate_match, need, numeric, object_keys, portable_xyz

MAX_BYTES=8192
ID=re.compile(r"[a-z][a-z0-9-]{0,23}\Z")
SHA=re.compile(r"[0-9a-f]{64}\Z")
RANGES={"x_cm":(-160,-115),"genislik_cm":(135,180),"alt_cm":(120,145)}
MODULES=("saklama","dosya","acik")
WALL_Y=2.30
TRAVEL=.18
FRAME={"rear","left","right","crown","tray","lip"}
MODULE_PARTS={
    "saklama":{"shelf","divider_l","divider_r"},
    "dosya":{"shelf","divider_l","divider_r","file_a","file_b","file_c"},
    "acik":{"shelf","divider_l","divider_r","spool_l","spool_r"},
}
BIN_PARTS={"bottom","front","back","side_l","side_r","grip_l","grip_r","handle"}
FIELDS={"aura_wall_rack_id","aura_wall_rack_sha256","aura_rack_module","aura_rack_piece","aura_rack_bin"}


def unique(items):
    result={}
    for key,value in items:
        need(key not in result,"Duvar rafı planında yinelenen JSON alanı var.")
        result[key]=value
    return result


def check_rack(job,locations):
    object_keys(job,{"surum","mekan","raf"},"Duvar rafı planı")
    need(type(job["surum"]) is int and job["surum"]==1,"Duvar rafı planı sürümü 1 olmalı.")
    room=job["mekan"]
    need(type(room) is str and sum(r.get("id")==room and r.get("kind")=="workshop" for r in locations)==1,
         "Duvar rafı için öyküde var olan bir atölye seç.")
    rack=job["raf"]
    object_keys(rack,{"id","renk","moduller",*RANGES},"Duvar rafı")
    need(type(rack["id"]) is str and ID.fullmatch(rack["id"]),"Raf kimliği 1–24 küçük ASCII harf/rakam/tire olmalı.")
    need(type(rack["renk"]) is str and rack["renk"] in FINISHES,"Raf yüzey rengi geçersiz.")
    numeric(rack,RANGES)
    modules=rack["moduller"]
    need(type(modules) is list and 2<=len(modules)<=3 and
         all(type(m) is str and m in MODULES for m in modules) and "saklama" in modules,
         "İki veya üç geçerli modül ve en az bir saklama kutusu seç.")
    return job


def read_rack(path,locations,*,approved_sha=None):
    if approved_sha is not None:
        need(type(approved_sha) is str and SHA.fullmatch(approved_sha),"Duvar rafı onay izi geçersiz.")
    need(stat.S_ISREG(path.stat().st_mode),"Duvar rafı planı normal bir dosya olmalı.")
    with path.open("rb") as reader:
        raw=reader.read(MAX_BYTES+1)
    need(1<=len(raw)<=MAX_BYTES,"Duvar rafı planı boş veya 8 KiB sınırını aşıyor.")
    digest=hashlib.sha256(raw).hexdigest()
    if approved_sha is not None:
        need(hmac.compare_digest(digest,approved_sha),"Duvar rafı onay izi dosyayla eşleşmiyor.")
    try:
        job=json.loads(raw.decode("utf-8-sig"),object_pairs_hook=unique)
    except (UnicodeError,RecursionError):
        raise ValueError("Duvar rafı planı UTF-8 JSON biçiminde olmalı.") from None
    return check_rack(job,locations),raw,digest


def rack_origin(rack):
    return rack["x_cm"]/100.,WALL_Y,rack["alt_cm"]/100.


def module_positions(rack):
    total=rack["genislik_cm"]/100.-.092
    width=total/len(rack["moduller"])
    return [(kind,-total/2.+(i+.5)*width,width) for i,kind in enumerate(rack["moduller"])]


def carries_rack(doc):
    return any(FIELDS.intersection(n.get("extras",{})) for n in doc.get("nodes",[]))


def verify_rack(doc,location,job,sha):
    """Match the actual portable parentage, visual geometry and closed kit."""
    nodes=doc["nodes"]
    groups=[(i,n) for i,n in enumerate(nodes) if n.get("extras",{}).get("aura_location_id")==location["id"]]
    need(len(groups)==1 and groups[0][1].get("extras",{}).get("aura_wall_rack_sha256")==sha,
         "Duvar rafı kaynak izi sahne köküyle eşleşmiyor.")
    root,group=groups[0]
    need(doc["scenes"][doc.get("scene",0)].get("nodes")==[root] and
         not {"matrix","translation","rotation","scale"}.intersection(group) and
         all(root not in n.get("children",[]) for n in nodes),"Duvar rafı etkin sahnenin gerçek duvarına bağlı olmalı.")
    data=job["raf"]
    anchors=[(i,n) for i,n in enumerate(nodes) if "aura_wall_rack_id" in n.get("extras",{})]
    need(len(anchors)==1,"Sahnede tam bir modüler duvar rafı olmalı.")
    rack_i,rack=anchors[0]
    forbidden={"matrix","rotation","scale","mesh","skin","camera","extensions"}
    used={"aura_rack_piece":set(),"aura_rack_module":set(),"aura_rack_bin":set()}

    def children(parent):
        refs=nodes[parent].get("children",[])
        need(type(refs) is list and all(type(i) is int and 0<=i<len(nodes) for i in refs)
             and len(set(refs))==len(refs),"Duvar rafı çocuk işaretleri geçersiz.")
        need(all(c not in n.get("children",[]) for c in refs for j,n in enumerate(nodes) if j!=parent),
             "Bir duvar rafı parçası başka bir işarete de bağlanamaz.")
        return refs

    def anchor(index,expected):
        n=nodes[index]
        need(not forbidden.intersection(n) and coordinate_match(n.get("translation",[0,0,0]),portable_xyz(expected)),
             "Duvar rafı yerleşim noktası onaylanan gerçek konumla eşleşmiyor.")

    def parts(indices,expected,slot,subset=False):
        result={}
        for i in indices:
            n=nodes[i];extra=n.get("extras",{})
            role=extra.get("aura_rack_piece")
            if role is None and subset:continue
            need(role in expected and role not in result and extra.get("aura_rack_slot")==slot and
                 not {"matrix","translation","rotation","scale","children","camera","skin"}.intersection(n),
                 "Duvar rafı parçası bilinen yüzeye ve modüle bağlı olmalı.")
            prim=doc["meshes"][n["mesh"]]["primitives"]
            need(len(prim)==1,"Raf parçaları tek düzenlenebilir yüzeye sahip olmalı.")
            position=doc["accessors"][prim[0]["attributes"]["POSITION"]]
            need(position.get("componentType")==5126 and position.get("type")=="VEC3" and 8<=position.get("count",0)<=1000,
                 "Raf parçasının gerçek köşe geometrisi eksik.")
            result[role]=position
            used["aura_rack_piece"].add(i)
            if role in {"rear","divider_l","divider_r","front"}:
                material=doc["materials"][prim[0]["material"]]
                need(coordinate_match(material["pbrMetallicRoughness"]["baseColorFactor"],[*FINISHES[data["renk"]],1.]),
                     "Görünen raf kaplaması onaylı renkle eşleşmiyor.")
        need(set(result)==expected,"Modülde tüm ayrılabilir raf parçaları bulunmalı.")
        return result

    need(rack["extras"]["aura_wall_rack_id"]==data["id"] and rack_i in children(root),
         "Duvar rafı sabit atölye panosuna bağlı değil.")
    anchor(rack_i,rack_origin(data))
    rack_children=children(rack_i)
    frame=parts(rack_children,FRAME,0,True)
    modules=[i for i in rack_children if "aura_rack_module" in nodes[i].get("extras",{})]
    need(len(rack_children)==len(frame)+len(modules) and len(modules)==len(data["moduller"]),
         "Duvar rafı gerçek modül sayısını taşımıyor.")
    tray=frame["tray"];depth=tray["max"][2]-tray["min"][2]
    need(abs(tray["max"][0]-tray["min"][0]-data["genislik_cm"]/100.)<.00003 and abs(depth-.32)<.00003,
         "Raf tablasının gerçek genişliği veya derinliği onaylı ölçüyle uyuşmuyor.")
    report=[]
    for slot,(kind,x,_) in enumerate(module_positions(data),1):
        ids=[i for i in modules if nodes[i]["extras"].get("aura_rack_slot")==slot]
        need(len(ids)==1 and nodes[ids[0]]["extras"].get("aura_rack_module")==kind,
             "Taşınabilir raf modülü sırayı veya türü kaybetti.")
        module=ids[0]
        anchor(module,(x,0,0))
        used["aura_rack_module"].add(module)
        inner=children(module)
        static=parts(inner,MODULE_PARTS[kind],slot,True)
        bins=[i for i in inner if nodes[i].get("extras",{}).get("aura_rack_bin")==slot]
        need(len(bins)==(1 if kind=="saklama" else 0) and len(inner)==len(static)+len(bins),
             "Yalnız saklama modülünde bir kapalı çıkarılabilir kutu olmalı.")
        for index in bins:
            anchor(index,(0,-.153,.14))
            need(nodes[index]["extras"].get("aura_rack_travel_cm")==18,"Saklama kutusu doğrulanmış hareket mesafesini taşımalı.")
            panel=parts(children(index),BIN_PARTS,slot)
            need(panel["handle"]["min"][2]>panel["front"]["max"][2],"Kutu tutamağı gerçek ön panelin dışında olmalı.")
            used["aura_rack_bin"].add(index)
        report.append({"slot":slot,"kind":kind,"origin":portable_xyz((x,0,0)),"movable":bool(bins)})
    for key,expected in used.items():
        need(expected=={i for i,n in enumerate(nodes) if key in n.get("extras",{})},
             "Modüler raf dışında onaysız parça veya bağlantı var.")
    return {"id":data["id"],"origin":portable_xyz(rack_origin(data)),"modules":report,"travel":TRAVEL}
