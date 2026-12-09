"""Reviewed offline sequence of short objectives and clues, not an action graph."""
from __future__ import annotations

import hashlib
import hmac
import json
import re
import stat
import unicodedata

from story_staging_plan import coordinate_match, need, object_keys, portable_xyz

MAX_BYTES=8192
V3_APPROVED_SOURCE="gorev-rotasi-onayli.json"
SHA=re.compile(r"[a-f0-9]{64}\Z")
ROUTE_FIELDS={"aura_route_source","aura_route_step","aura_route_actor","aura_route_player","aura_route_dialogue"}
X_MIN=-2.25
X_MAX=2.25
DEPTH_MIN=1.02
DEPTH_MAX=2.22
TARGET_HEIGHT=.16


def unique(items):
    node={}
    for key,value in items:
        need(key not in node,"Görev rotasında yinelenen JSON alanı var.")
        node[key]=value
    return node


def text(value,max_length,label):
    need(type(value) is str and 1<=len(value.strip())<=max_length and
         not any(unicodedata.category(c) in {"Cc","Cf","Cs","Zl","Zp"} for c in value),
         f"{label} dolu ve en çok {max_length} karakterlik düz metin olmalı.")
    return value.strip()


def option_key(value):
    return unicodedata.normalize("NFC",value).translate(str.maketrans({"I":"ı","İ":"i"})).lower()


def check_dialogue(value, actor):
    if value is None:
        return None
    need(actor is not None, "Sohbet adımı için bu mekânda bir görev rehberi seçilmeli.")
    object_keys(value,{"soru","secenekler","dogru","yanit"},"Rehber sohbeti")
    options=value["secenekler"]
    need(type(options) is list and len(options)==2,"Rehber sohbeti tam iki seçenek içermeli.")
    choices=[text(option,100,"Sohbet seçeneği") for option in options]
    need(option_key(choices[0])!=option_key(choices[1]),"Sohbet seçenekleri birbirinden farklı olmalı.")
    correct=value["dogru"]
    need(type(correct) is int and correct in (0,1),"Doğru seçenek 0 veya 1 olmalı.")
    return {"soru":text(value["soru"],140,"Rehberin sorusu"),"secenekler":choices,
            "dogru":correct,"yanit":text(value["yanit"],200,"Rehberin yanıtı")}


def check_route(job,locations,characters):
    need(type(job) is dict and type(job.get("surum")) is int and job["surum"] in (1,2,3,4),
         "Görev rotası sürümü 1, 2, 3 veya 4 olmalı.")
    keys={"surum","ad","adimlar"}
    if job["surum"]>=2:keys.add("oyuncu")
    if job["surum"]==4:keys.add("gecitler")
    object_keys(job,keys,"Görev rotası")
    title=text(job["ad"],64,"Rota adı")
    locs={row["id"] for row in locations}
    cast={row["id"]:row["location"] for row in characters}
    playable=job.get("oyuncu")
    if job["surum"]>=2:
        need(type(playable) is str and playable in cast,"Oynanabilir kişi öykünün mevcut bir karakteri olmalı.")
    steps=job["adimlar"]
    need(type(steps) is list and 2<=len(steps)<=3,"Görev rotası iki veya üç mekân içermeli.")
    seen=set()
    out=[]
    step_keys={"mekan","hedef","ipucu","karakter"}
    has_dialogue=job["surum"]>=3
    if has_dialogue:step_keys.add("sohbet")
    for step in steps:
        object_keys(step,step_keys,"Görev adımı")
        room=step["mekan"]
        key=step["karakter"]
        need(type(room) is str and room in locs and room not in seen,
             "Öyküde yer alan her mekân rotada yalnız bir kez kullanılabilir.")
        need(key is None or (type(key) is str and cast.get(key)==room),
             "İsteğe bağlı karakter seçilen mekânda yer almalı.")
        need(playable is None or playable!=key,"Oynanabilir kişi kendi görev rehberi olamaz.")
        seen.add(room)
        out.append({"mekan":room,"hedef":text(step["hedef"],140,"Hedef"),
                    "ipucu":text(step["ipucu"],200,"İpucu"),"karakter":key})
        if has_dialogue:out[-1]["sohbet"]=check_dialogue(step["sohbet"],key)
    if job["surum"]==3:
        need(any(row["sohbet"] is not None for row in out),"Rotada en az bir rehber sohbeti olmalı.")
    plan={"surum":job["surum"],"ad":title,"adimlar":out}
    if playable is not None:plan["oyuncu"]=playable
    if job["surum"]==4:
        from story_quest_passage_plan import check_passages
        plan["gecitler"]=check_passages(job["gecitler"],out)
    return plan


def route_from_bytes(raw,locations,characters,*,approved_sha=None):
    if approved_sha is not None:
        need(type(approved_sha) is str and SHA.fullmatch(approved_sha),"Görev rotası onay izi geçersiz.")
    need(1<=len(raw)<=MAX_BYTES,"Görev rotası planı boş veya 8 KiB sınırını aşıyor.")
    digest=hashlib.sha256(raw).hexdigest()
    if approved_sha is not None:
        need(hmac.compare_digest(digest,approved_sha),"Görev rotası onay izi dosyayla eşleşmiyor.")
    try:
        job=json.loads(raw.decode("utf-8-sig"),object_pairs_hook=unique)
    except (UnicodeError,RecursionError):
        raise ValueError("Görev rotası UTF-8 JSON biçiminde olmalı.") from None
    return check_route(job,locations,characters),raw,digest


def read_route(path,locations,characters,*,approved_sha=None):
    need(stat.S_ISREG(path.stat().st_mode),"Görev rotası normal bir dosya olmalı.")
    with path.open("rb") as reader:
        raw=reader.read(MAX_BYTES+1)
    return route_from_bytes(raw,locations,characters,approved_sha=approved_sha)


def marker_position(step,cast_ids,staging=None,*,expanded=False):
    actor=step["karakter"]
    if actor is None:
        return (.36,-1.62,TARGET_HEIGHT)
    need(actor in cast_ids,"Görev karakteri bu sahneye yerleştirilmemiş.")
    if staging:
        authored=next(row for row in staging["oyuncular"] if row["karakter"]==actor)
        x=authored["x_cm"]/100.
        y=authored["y_cm"]/100.
    else:
        from build_story_game_assets_blender import cast_anchor
        x,y,_=cast_anchor(cast_ids.index(actor),len(cast_ids),expanded)
    if expanded:
        reach_x=min(X_MAX-.16,max(X_MIN+.16,x))
        reach_y=-max(DEPTH_MIN+.32,min(DEPTH_MAX-.06,-y+.34))
        need((x-reach_x)**2+(y-reach_y)**2<=.52**2,
             "Bu rehber görev koridoruna uzak. Öndeki bir oyuncuyu seç veya uygun bir mizansen kullan.")

    return (min(X_MAX-.16,max(X_MIN+.16,x)), -max(DEPTH_MIN+.32,min(DEPTH_MAX-.06,-y+.34)),TARGET_HEIGHT)


def check_route_positions(plan,characters,staging=None,*,expanded=False):
    if not plan or not (expanded or plan.get("surum")==4):
        return
    from story_staging_plan import staged_rooms
    from story_quest_passage_plan import check_clearance
    places={s["mekan"]:s for s in staged_rooms(staging)}
    for step in plan["adimlar"]:
        actor_ids=[actor["id"] for actor in characters if actor["location"]==step["mekan"]]
        clue=marker_position(step,actor_ids,places.get(step["mekan"]),expanded=expanded)
        if plan.get("surum")==4:check_clearance(plan,step["mekan"],clue)


def route_record(plan,sha):
    return {"sha256":sha,"plan":plan} if plan else None


def carries_route(nodes):
    return any(ROUTE_FIELDS.intersection(node.get("extras",{})) for node in nodes)


def verify_route_marker(doc,row,step,index,sha,cast_ids,staging=None,player=None,*,expanded=False):
    nodes=doc["nodes"]
    roots=[i for i,n in enumerate(nodes) if n.get("extras",{}).get("aura_location_id")==row["id"]]
    need(len(roots)==1,"Görev işaretinin mekân kökü geçersiz.")
    root=roots[0];group=nodes[root]
    need(doc["scenes"][doc.get("scene",0)].get("nodes")==[root] and
         not {"matrix","translation","rotation","scale"}.intersection(group) and
         all(root not in n.get("children",[]) for n in nodes),"Görev işareti etkin mekânın gerçek yerleşimine bağlanmalı.")
    marks=[(i,n) for i,n in enumerate(nodes) if ROUTE_FIELDS.intersection(n.get("extras",{}))]
    need(len(marks)==1,"Her görev mekânı tek bir onaylı ipucu işareti taşımalı.")
    mark,node=marks[0]
    extra=node.get("extras",{})
    origin=portable_xyz(marker_position(step,cast_ids,staging,expanded=expanded))
    traits={"aura_route_step":index,"aura_route_actor":step["karakter"] or "","aura_route_source":sha}
    if player is not None:traits["aura_route_player"]=player
    if step.get("sohbet") is not None:traits["aura_route_dialogue"]=True
    need(mark in group.get("children",[]) and
         all(mark not in n.get("children",[]) for j,n in enumerate(nodes) if j!=root) and
         not {"matrix","rotation","scale","mesh","skin","children","camera","extensions"}.intersection(node) and
         coordinate_match(node.get("translation"),origin) and
         extra==traits and
         type(extra["aura_route_step"]) is int and
         ("aura_route_dialogue" not in traits or extra["aura_route_dialogue"] is True),
         "GLB ipucu işareti onaylı konum, sıra veya kaynakla eşleşmiyor.")
    marker={"index":index,"character":step["karakter"] or "","sha256":sha,"origin":origin}
    if player is not None:marker["player"]=player
    if step.get("sohbet") is not None:marker["dialogue"]=True
    return marker
