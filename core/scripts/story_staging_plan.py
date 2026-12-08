"""Reviewed original stage blocking and fixed review shot for one story location."""
from __future__ import annotations

import hashlib
import hmac
import json
import math
import re
import stat

MAX_BYTES=8192
SHA=re.compile(r"[a-f0-9]{64}\Z")
FLOOR_CM=10
CUT_FPS=24
FINAL_SHOT_FRAMES=48
MAX_MONTAGE_FRAMES=720
MAX_MONTAGE_SHOTS=8
POSITION_FIELDS=("x_cm","y_cm","z_cm")
TARGET_FIELDS=("hedef_x_cm","hedef_y_cm","hedef_z_cm")
ACTOR_LIMITS={"x_cm":(-210,210),"y_cm":(-210,-105),"yon":(-180,180)}
CAMERA_LIMITS={"x_cm":(-250,250),"y_cm":(-850,-355),"z_cm":(125,375),
               "hedef_x_cm":(-180,180),"hedef_y_cm":(-210,-105),"hedef_z_cm":(80,145),"aci":(34,58)}
SHOT_ROLES={"kamera":POSITION_FIELDS,"hedef":TARGET_FIELDS}


def need(condition,message):
    if not condition:raise ValueError(message)


def object_keys(value,keys,label):
    need(type(value) is dict and set(value)==set(keys),f"{label} alanları: "+", ".join(sorted(keys)))


def unique_pairs(items):
    result={}
    for key,value in items:
        need(key not in result,"Mizansende yinelenen JSON alanı var.")
        result[key]=value
    return result


def numeric(record,ranges):
    for key,(low,high) in ranges.items():
        value=record[key]
        need(type(value) is int and low<=value<=high,f"{key}, {low}–{high} arasında tam sayı olmalı.")


def cross(a,b):
    return (a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0])


def unit(v):
    magnitude=math.hypot(*v)
    return tuple(a/magnitude for a in v)


def dot(a,b):
    return sum(x*y for x,y in zip(a,b,strict=True))


def camera_point(record, fields):
    return tuple(record[k]/100. for k in fields)


def portable_xyz(v):
    x,y,z=v
    return [x,z,-y]


def footprint(camera, position, radius, height):
    eye=camera_point(camera,POSITION_FIELDS)
    center=camera_point(camera,TARGET_FIELDS)
    forward=unit(tuple(b-a for a,b in zip(eye,center,strict=True)))
    right=unit(cross(forward,(0.,0.,1.)))
    up=cross(right,forward)
    tangent=math.tan(math.radians(camera["aci"])*.5)
    x,y=position
    # A conservative actor prism within a 4:3 review plate, with title margin.
    for u in (-radius,radius):
        for v in (-radius,radius):
            for z in (FLOOR_CM/100., FLOOR_CM/100.+height):
                ray=(x+u-eye[0],y+v-eye[1],z-eye[2])
                depth=dot(ray,forward)
                if (depth<=.35 or abs(dot(ray,right))>.84*depth*tangent*(4./3.)
                    or abs(dot(ray,up))>.80*depth*tangent):
                    return False
    return True


def parse_staging(raw,locations,characters):
    need(1<=len(raw)<=MAX_BYTES,"Mizansen planı boş veya 8 KiB sınırını aşıyor.")
    try:
        job=json.loads(raw.decode("utf-8-sig"),object_pairs_hook=unique_pairs)
    except (UnicodeError,RecursionError):
        raise ValueError("Mizansen planı UTF-8 JSON biçiminde olmalı.") from None
    return check_montage(job,locations,characters) if type(job) is dict and job.get("surum")==3 else check_staging(job,locations,characters)


def staged_rooms(plan):
    if not plan:return []
    return plan["sahneler"] if plan["surum"]==3 else [plan]


def room_windows(plans):
    """Absolute inclusive frame windows for already validated room programs."""
    first=1
    windows=[]
    for plan in plans:
        last=first+final_frame(plan)-1
        windows.append({"id":plan["mekan"],"first":first,"last":last})
        first=last+1
    return windows


def check_montage(job,locations,characters):
    object_keys(job,{"surum","sahneler"},"Öykü kurgusu")
    need(type(job["surum"]) is int and job["surum"]==3,"Öykü kurgusu sürümü 3 olmalı.")
    rooms=job["sahneler"]
    need(type(rooms) is list and 2<=len(rooms)<=3,"Kurgu iki veya üç farklı mekân içermeli.")
    for plan in rooms:check_staging(plan,locations,characters)
    need(len({p["mekan"] for p in rooms})==len(rooms),"Aynı mekân kurguda ikinci kez kullanılamaz.")
    need(sum(len(shots(p)) for p in rooms)<=MAX_MONTAGE_SHOTS,"Kurgu en çok sekiz sabit kamera planı içerebilir.")
    need(room_windows(rooms)[-1]["last"]<=MAX_MONTAGE_FRAMES,"Kurgu toplam 720 kareyi aşamaz.")
    return job


def montage_record(plan,sha):
    if not plan or plan["surum"]!=3:return None
    return {"sha256":sha,"rooms":room_windows(staged_rooms(plan))}



def shots(plan):
    return plan["kesmeler"] if plan["surum"]==2 else [{"kare":1,"kamera":plan["kamera"]}]


def shot_role(index,role):
    return role if index==0 else f"{index}:{role}"


def final_frame(plan):
    return shots(plan)[-1]["kare"]+FINAL_SHOT_FRAMES-1


def check_staging(job,locations,characters):
    need(type(job) is dict and type(job.get("surum")) is int and job["surum"] in (1,2),
         "Mizansen sürümü 1 veya 2 olmalı.")
    keys={"surum","mekan","oyuncular","kamera"}
    if job["surum"]==2:keys.add("kesmeler")
    object_keys(job,keys,"Mizansen")
    room=job["mekan"]
    need(type(room) is str and any(loc["id"]==room for loc in locations),"Öyküde var olan bir mizansen mekânı seç.")
    expected={actor["id"]:actor for actor in characters if actor["location"]==room}
    actors=job["oyuncular"]
    need(type(actors) is list and 1<=len(actors)<=10 and len(actors)==len(expected),
         "Mizansen, mekânın bütün oyuncularını birer kez içermeli.")
    camera=job["kamera"]
    object_keys(camera,CAMERA_LIMITS,"Kamera")
    numeric(camera,CAMERA_LIMITS)
    if job["surum"]==2:
        cuts=job["kesmeler"]
        need(type(cuts) is list and 2<=len(cuts)<=4,"Mizansende 2–4 kamera kesmesi gerekli.")
        previous=-23
        for index,cut in enumerate(cuts):
            object_keys(cut,{"kare","kamera"},"Kamera kesmesi")
            time=cut["kare"]
            need(type(time) is int and (time==1 if index==0 else previous+24<=time<=241),
                 "İlk kesme kare 1 olmalı; sonraki kesmeler en az 24 kare arayla ve en çok kare 241.")
            previous=time
            object_keys(cut["kamera"],CAMERA_LIMITS,"Kesme kamerası")
            numeric(cut["kamera"],CAMERA_LIMITS)
        need(cuts[0]["kamera"]==camera,"İlk kesme varsayılan mizansen kamerasıyla aynı olmalı.")
        need(all(cuts[i]["kamera"]!=cuts[i-1]["kamera"] for i in range(1,len(cuts))),
             "Ardışık kesmeler aynı kareyi gösteremez.")
    placed=[];seen=set()
    for actor in actors:
        object_keys(actor,{"karakter",*ACTOR_LIMITS},"Oyuncu sahne konumu")
        key=actor["karakter"]
        need(type(key) is str and key in expected and key not in seen,
             "Her oyuncu bu mekâna ait olmalı ve bir kez yerleştirilmeli.")
        numeric(actor,ACTOR_LIMITS)
        x,y=actor["x_cm"],actor["y_cm"]
        need(all((x-u)**2+(y-v)**2>=75**2 for u,v in placed),"Oyuncular arasında en az 75 cm bırak.")
        body=expected[key]
        for field,low,high in (("shoulders",.1,.5),("height",1.,2.5)):
            value=body[field]
            need(type(value) in (float,int) and math.isfinite(value) and low<=value<=high,
                 "Mizansen oyuncu beden ölçüsü geçersiz.")
        radius=max(.32,body["shoulders"]+.09)
        for cut in shots(job):
            need(footprint(cut["kamera"],(x/100.,y/100.),radius,body["height"]),
                 f"{key} kamera çerçevesine sığmıyor (kare {cut['kare']}); kamerayı geri al veya açıyı büyüt.")
        placed.append((x,y));seen.add(key)
    return job


def read_staging(path, locations, characters, *, approved_sha=None):
    if approved_sha is not None:
        need(type(approved_sha) is str and SHA.fullmatch(approved_sha),"Mizansen onay izi geçersiz.")
    need(stat.S_ISREG(path.stat().st_mode),"Mizansen planı normal bir dosya olmalı.")
    with path.open("rb") as reader:
        raw=reader.read(MAX_BYTES+1)
    digest=hashlib.sha256(raw).hexdigest()
    if approved_sha is not None:
        need(hmac.compare_digest(digest,approved_sha),"Mizansen onay izi dosyayla eşleşmiyor.")
    return parse_staging(raw,locations,characters),raw,digest


def coordinate_match(value,expected):
    return type(value) is list and len(value)==len(expected) and all(
        type(a) in (float,int) and math.isfinite(a) and abs(a-b)<.00001
        for a,b in zip(value,expected,strict=True))


def inspect_stage(doc,location,stage,sha,ordinal=None):
    """Match the reviewed marker transforms, not only stage extras."""
    nodes=doc["nodes"]
    roots=[(i,n) for i,n in enumerate(nodes) if n.get("extras",{}).get("aura_location_id")==location["id"]]
    need(len(roots)==1 and roots[0][1].get("extras",{}).get("aura_staging_sha256")==sha,
         "Sahne kökü ile mizansen onay izi eşleşmiyor.")
    group_index,group=roots[0]
    extra=group.get("extras",{})
    if ordinal is None:
        need("aura_staging_sequence" not in extra,"Yerel mizansen izinsiz kurgu sırası taşıyamaz.")
    else:
        need(type(extra.get("aura_staging_sequence")) is int and extra["aura_staging_sequence"]==ordinal,
             "GLB, onaylanan kurgu sırasıyla eşleşmiyor.")
    scenes=doc["scenes"]
    index=doc.get("scene",0)
    need(type(index) is int and 0<=index<len(scenes) and scenes[index].get("nodes")==[group_index],
         "Mizansen kökü etkin GLB sahnesinin tek kökü olmalı.")
    need(not any(group_index in n.get("children",[]) for n in nodes),
         "Mizansen kökü başka bir dönüşümün çocuğu olamaz.")
    for field in ("matrix","translation","rotation","scale"):
        need(field not in group,"Mizansen mekânı kökte dönüşüm içeremez.")
    indices=group.get("children",[])
    need(type(indices) is list and all(type(i) is int and 0<=i<len(nodes) for i in indices) and
         len(indices)==len(set(indices)), "Mizansen işaretleri mekânın benzersiz doğrudan çocukları olmalı.")
    children={i:id(nodes[i]) for i in indices}
    child_ids=set(children.values())
    actor_nodes=[n for n in nodes if "aura_actor_facing" in n.get("extras",{})]
    need(len(actor_nodes)==len(stage["oyuncular"]) and
         {n["extras"].get("aura_character_id") for n in actor_nodes}=={a["karakter"] for a in stage["oyuncular"]},
         "GLB, onaylanan oyuncu mizanseninin tamamını taşımıyor.")
    for actor in stage["oyuncular"]:
        node=next(n for n in actor_nodes if n["extras"]["aura_character_id"]==actor["karakter"])
        angle=math.radians(actor["yon"])*.5
        rotation=[0.,math.sin(angle),0.,math.cos(angle)]
        actual=node.get("rotation",[0.,0.,0.,1.])
        need(id(node) in child_ids and node["extras"]["aura_actor_facing"]==actor["yon"] and
             not set(node).intersection({"matrix","mesh","skin","scale","children","camera"}) and
             coordinate_match(node.get("translation"),portable_xyz((actor["x_cm"]/100.,actor["y_cm"]/100.,FLOOR_CM/100.))) and
             (coordinate_match(actual,rotation) or coordinate_match(actual,[-v for v in rotation])),
             "GLB oyuncu konumu veya yönü onaylanan mizansenden farklı.")
    planned_cuts=shots(stage)
    expected={shot_role(i,role):(cut,fields) for i,cut in enumerate(planned_cuts) for role,fields in SHOT_ROLES.items()}
    camera_nodes=[n for n in nodes if "aura_stage_shot" in n.get("extras",{})]
    need(len(camera_nodes)==len(expected) and {n["extras"]["aura_stage_shot"] for n in camera_nodes}==set(expected),
         "Her onaylı kare için iki benzersiz kamera işareti gerekli.")
    for node in camera_nodes:
        extra=node["extras"]
        cut,fields=expected[extra["aura_stage_shot"]]
        need(id(node) in child_ids and not set(node).intersection({"matrix","mesh","skin","scale","rotation","children","camera"}) and
             coordinate_match(node.get("translation"),portable_xyz(camera_point(cut["kamera"],fields))) and
             extra.get("aura_stage_fov")==cut["kamera"]["aci"],
             "GLB kare kaynağı incelenen kamera işaretinden farklı.")
        if stage["surum"]==2:
            need(type(extra.get("aura_stage_frame")) is int and extra["aura_stage_frame"]==cut["kare"],
                 "GLB kamera kesmesi onaylı kareyle eşleşmiyor.")
        else:
            need("aura_stage_frame" not in extra,"Sabit kamera izinsiz zaman çizgisi taşıyamaz.")

def carries_stage(nodes):
    return any({"aura_staging_sha256","aura_staging_sequence","aura_actor_facing","aura_stage_shot","aura_stage_frame"}.intersection(n.get("extras",{}))
               for n in nodes)
