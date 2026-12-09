"""Approved directional room boundaries; no inferred target or arbitrary asset path."""
from __future__ import annotations

import math
import re

from story_staging_plan import coordinate_match, need, object_keys, portable_xyz

ID=re.compile(r"[a-z][a-z0-9-]{0,23}\Z")
X=(-198,198)
DEPTH=(110,210)
CLUE_CLEARANCE=.60
ENTRY_EXIT_CLEARANCE=.85
HEIGHT=.16
ROLES=("cikis","varis")
PASSAGE_FIELDS={"aura_gate_id","aura_gate_role","aura_gate_room","aura_gate_title","aura_gate_route_sha256"}


def check_passages(raw,steps):
    from story_quest_route_plan import text,option_key
    need(type(raw) is list and len(raw)==len(steps)-1,
         "Her ardışık mekân çifti için tam bir onaylı geçit gerekli.")
    unique=set()
    out=[]
    by_room={}
    for i,edge in enumerate(raw):
        object_keys(edge,{"kimlik","cikis","varis"},"Görev geçidi")
        key=edge["kimlik"]
        need(type(key) is str and ID.fullmatch(key) and key not in unique,
             "Her geçit kısa, benzersiz ve küçük Latin harfli bir kimlik taşımalı.")
        unique.add(key)
        approved={"kimlik":key}
        for offset,role in enumerate(ROLES):
            node=edge[role]
            object_keys(node,{"mekan","ad","x_cm","derinlik_cm"},"Geçit ucu")
            room=node["mekan"]
            need(type(room) is str and room==steps[i+offset]["mekan"],
                 "Geçit yalnız onaylı sıradaki bitişik iki farklı mekânı bağlayabilir.")
            x,d=node["x_cm"],node["derinlik_cm"]
            need(type(x) is int and X[0]<=x<=X[1] and type(d) is int and DEPTH[0]<=d<=DEPTH[1],
                 "Geçit ucu x −198…198 ve derinlik 110…210 cm arasında tam sayı ister.")
            approved[role]={"mekan":room,"ad":text(node["ad"],64,"Geçit ucunun adı"),"x_cm":x,"derinlik_cm":d}
            by_room.setdefault(room,[]).append((x,d))
        need(option_key(approved["cikis"]["ad"])!=option_key(approved["varis"]["ad"]),
             "Aynı bağlantının çıkış ve varış uçlarına farklı adlar ver.")
        out.append(approved)
    for points in by_room.values():
        if len(points)==2:
            need(math.dist(*points)>=100*ENTRY_EXIT_CLEARANCE,
                 "Aynı mekânın giriş ve çıkış uçları arasında en az 85 cm bırak.")
    return out


def ends(plan,room):
    for edge in (plan or {}).get("gecitler",[]):
        for role in ROLES:
            node=edge[role]
            if node["mekan"]==room:
                yield edge["kimlik"],role,node


def coordinates(node):
    return node["x_cm"]/100.,-node["derinlik_cm"]/100.,HEIGHT


def extras_for(key,role,node,sha):
    return {"aura_gate_id":key,"aura_gate_role":role,"aura_gate_room":node["mekan"],
            "aura_gate_title":node["ad"],"aura_gate_route_sha256":sha}


def check_clearance(plan,room,clue):
    for _,_,node in ends(plan,room):
        need(math.dist(coordinates(node)[:2],clue[:2])>=CLUE_CLEARANCE,
             "Her geçit ucuyla gerçek ipucu işareti arasında en az 60 cm bırak.")


def carries_passages(doc):
    return any(PASSAGE_FIELDS.intersection(node.get("extras",{})) for node in doc.get("nodes",[]))


def verify_passages(doc,room,plan,sha,clue):
    expected=list(ends(plan,room))
    nodes=doc["nodes"]
    tagged=[(i,n) for i,n in enumerate(nodes) if PASSAGE_FIELDS.intersection(n.get("extras",{}))]
    need(len(tagged)==len(expected),"Mekânın onaylı geçit ucu sayısı GLB ile eşleşmiyor.")
    if not expected:return []
    roots=[i for i,n in enumerate(nodes) if n.get("extras",{}).get("aura_location_id")==room]
    need(len(roots)==1,"Geçit kökü doğru mekâna bağlı olmalı.")
    root=roots[0];parent=nodes[root]
    need(doc["scenes"][doc.get("scene",0)].get("nodes")==[root] and
         not {"matrix","translation","rotation","scale"}.intersection(parent) and
         all(root not in n.get("children",[]) for n in nodes),
         "Geçit doğrudan onaylı etkin mekânın altına yerleştirilmeli.")
    result=[]
    origin_clue=clue["origin"]
    check_clearance(plan,room,(origin_clue[0],-origin_clue[2],origin_clue[1]))
    for key,role,endpoint in expected:
        wanted=extras_for(key,role,endpoint,sha)
        matched=[(i,n) for i,n in tagged if n.get("extras")==wanted]
        need(len(matched)==1,"Onaylı geçit kimliği, yönü, adı veya kaynak izi eksik.")
        i,node=matched[0]
        origin=portable_xyz(coordinates(endpoint))
        need(i in parent.get("children",[]) and
             all(i not in n.get("children",[]) for j,n in enumerate(nodes) if j!=root) and
             not {"matrix","rotation","scale","mesh","skin","children","camera","extensions"}.intersection(node) and
             coordinate_match(node.get("translation"),origin),
             "Geçit ucu doğru mekânda düzenlenebilir, sabit onaylı konumda olmalı.")
        result.append({"id":key,"role":role,"room":room,"title":endpoint["ad"],"sha256":sha,"origin":origin})
    return result
