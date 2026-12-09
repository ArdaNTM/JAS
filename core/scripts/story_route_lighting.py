"""Exact local room-lighting change bound to one approved observation route."""
from __future__ import annotations

from dataclasses import dataclass
import math
from pathlib import Path
import re
import shutil
import struct
from typing import Any

from story_cast_project import encode, regular, sha
from story_godot_export import decode
from story_observation_installation import bounded, matches, run_tool
from story_staging_plan import need, object_keys

PLAN_BYTES=8192
MAX_LIGHT_GLB=16384
MAX_LIGHT_SCENE=50000
MAX_BLEND=12_000_000
PROFILE="yerel-mekan-isigi-1"
PLAN_NAME="sahne-isigi-onayli.json"
META_NAME="sahne-isigi-inceleme.json"
SOURCE_DIR="isik-kaynaklari"
EDITABLE_DIR="isiklar"
BASE=Path(__file__).parent
LIGHT_ID=re.compile(r"[a-z][a-z0-9-]{0,19}\Z")
ROOM_ID=re.compile(r"[a-z][a-z0-9-]{0,31}\Z")
COLOR=re.compile(r"#[a-f0-9]{6}\Z")
VECTOR={"x_cm":(-198,198),"derinlik_cm":(110,250),"yukseklik_cm":(170,245),"menzil_cm":(160,500)}
GLTF_LIGHT="KHR_lights_punctual"
BLENDER_W_TO_GLTF_CD=683/(4*math.pi)
GODOT_LIGHT_SCALE=2500
ROOM_FIELDS={"paket","mekan","gozlem","isiklar"}

@dataclass(frozen=True)
class LightingSelection:
    raw:bytes
    digest:str
    delivery:str
    route:str
    rooms:tuple[dict[str,Any],...]

def phase(value):
    object_keys(value,{"renk","guc"},"Işık durumu")
    tint=value["renk"]
    need(type(tint) is str and COLOR.fullmatch(tint) and tint!="#000000","Işık rengi siyah olmayan küçük harfli #rrggbb olmalı.")
    watts=bounded(value["guc"],12,180,"Blender ışık gücü")
    return {"renk":tint,"guc":watts}

def inspect_lighting(raw:bytes,data:dict,route_sha:str,onay:str|None=None)->LightingSelection:
    need(type(raw) is bytes and 1<=len(raw)<=PLAN_BYTES,"Sahne ışığı planı en çok 8 KiB olmalı.")
    stamp=sha(raw)
    if onay is not None:matches(onay,stamp,"Sahne ışığı onay izi")
    need(data.get("surum") in (4,5,6,7),"Sahne ışığı, yerel gözlemleri olan Sürüm 4–7 rota gerektirir.")
    try:
        job=decode(raw)
    except (UnicodeError,RecursionError) as error:
        raise ValueError("Sahne ışığı planı geçerli UTF-8 JSON olmalı.") from error
    object_keys(job,{"surum","calisma_sha256","rota_sha256","mekanlar"},"Yerel sahne ışığı")
    need(type(job["surum"]) is int and job["surum"]==1,"Yerel sahne ışığı planı sürümü yanlış.")
    delivery=data["calisma_sha256"]
    matches(job["calisma_sha256"],delivery,"Özgün teslim izi")
    matches(job["rota_sha256"],route_sha,"Özgün rota izi")
    raw_rooms=job["mekanlar"]
    need(type(raw_rooms) is list and 1<=len(raw_rooms)<=3,"1–3 ayrı onaylı mekân dilimi seç.")
    known={(item["paket"],item["mekan"]):item["gozlemler"] for item in data["ipuclari"]}
    unique=set()
    scenes=[]
    for spec in raw_rooms:
        object_keys(spec,ROOM_FIELDS,"Işık değişecek mekân")
        pack=bounded(spec["paket"],1,9999,"Mekân paketi")
        room=spec["mekan"]
        need(type(room) is str and ROOM_ID.fullmatch(room),"Kesin mekân kimliği geçersiz.")
        index=bounded(spec["gozlem"],1,3,"Işığı değiştiren gözlem sırası")
        pair=(pack,room)
        need(pair in known and pair not in unique and index<=len(known[pair]),
             "Işık tetikleyicisi bu rotanın gerçek ve yinelenmeyen mekân gözlemine ait olmalı.")
        found=[]
        ids=set()
        lamps=spec["isiklar"]
        need(type(lamps) is list and 1<=len(lamps)<=2,"Mekânda 1–2 gerçek ışık kaynağı tanımla.")
        for raw_lamp in lamps:
            object_keys(raw_lamp,{"id",*VECTOR,"once","sonra"},"Işık konumu ve iki durumu")
            label=raw_lamp["id"]
            need(type(label) is str and LIGHT_ID.fullmatch(label) and label not in ids,
                 "Işık kimliği kısa, küçük ve benzersiz olmalı.")
            overall={name:bounded(raw_lamp[name],*limits,name) for name,limits in VECTOR.items()}
            previous,next_phase=phase(raw_lamp["once"]),phase(raw_lamp["sonra"])
            need(previous!=next_phase,"Her ışığın rengi veya gücü gözlemden sonra değişmeli.")
            need(all(math.hypot(overall["x_cm"]-item["x_cm"],overall["derinlik_cm"]-item["derinlik_cm"])>=60 for item in found),
                 "Aynı mekândaki ışıklar en az 60 cm ayrı olmalı.")
            found.append({"id":label,**overall,"once":previous,"sonra":next_phase})
            ids.add(label)
        scenes.append({"paket":pack,"mekan":room,"gozlem":index,"tetik_adi":known[pair][index-1]["ad"],"isiklar":found})
        unique.add(pair)
    return LightingSelection(raw,stamp,delivery,route_sha,tuple(scenes))

def linear_rgb(value):
    steps=[int(value[n:n+2],16)/255 for n in (1,3,5)]
    return [step/12.92 if step<=.04045 else ((step+.055)/1.055)**2.4 for step in steps]

def near(expected,actual,epsilon=1e-4):
    return type(actual) in (float,int) and math.isfinite(actual) and abs(expected-actual)<=epsilon

def vector_nonextensible(actual,wanted,epsilon=1e-4):
    return type(actual) is list and len(actual)==len(wanted) and all(near(want,seen,epsilon) for seen,want in zip(actual,wanted,strict=True))

def validate_light_glb(raw,lights,state):
    """Recognize only the authored rigid punctual-light schema, no resources."""
    need(type(raw) is bytes and 36<=len(raw)<=MAX_LIGHT_GLB,"Işık GLB dosyası sınır dışında.")
    magic,rev,length,json_size,json_type=struct.unpack_from("<4sIIII",raw,0)
    need(magic==b"glTF" and rev==2 and length==len(raw) and json_type==0x4E4F534A
         and json_size%4==0 and 20+json_size==length,"Işık GLB tek JSON bölümünden oluşmalı.")
    try:
        model=decode(raw[20:])
    except (UnicodeError,RecursionError) as error:
        raise ValueError("Işık GLB bildirimi geçerli JSON olmalı.") from error
    object_keys(model,{"asset","extensionsUsed","extensionsRequired","extensions","scene","scenes","nodes"},"Işık GLB")
    need(type(model["asset"]) is dict and set(model["asset"])<={"generator","version"} and model["asset"].get("version")=="2.0"
         and type(model["scene"]) is int and model["scene"]==0 and model["extensionsUsed"]==[GLTF_LIGHT]
         and model["extensionsRequired"]==[GLTF_LIGHT],"Yalnız glTF 2.0 yerel nokta ışığı profili kullanılabilir.")
    ext=model["extensions"]
    object_keys(ext,{GLTF_LIGHT},"Tek izinli glTF ışık uzantısı")
    object_keys(ext[GLTF_LIGHT],{"lights"},"Paketli nokta ışıkları")
    lights_doc=ext[GLTF_LIGHT]["lights"]
    nodes,scenes=model["nodes"],model["scenes"]
    total=len(lights)
    need(type(lights_doc) is list and len(lights_doc)==total and type(nodes) is list and len(nodes)==total+1 and
         type(scenes) is list and len(scenes)==1,"Normal ışık sahnesi yalnız kendi seçili ışıklarını taşımalı.")
    object_keys(scenes[0],{"name","nodes"},"Işık sahnesi")
    need(scenes[0]["nodes"]==[total],"Işık sahnesi tek düzenlenebilir köke bağlı olmalı.")
    root=nodes[-1]
    object_keys(root,{"children","name"},"Işık kökü")
    need(root["name"]=="AURA_Isik_Duzeni" and root["children"]==list(range(total)),"Işıklar ortak kökte exact sırayla bulunmalı.")
    for i,(shipped,reference) in enumerate(zip(lights_doc,sorted(lights,key=lambda light:light["id"]),strict=True)):
        object_keys(shipped,{"color","intensity","type","range","name"},"GLB nokta ışığı")
        node=nodes[i]
        object_keys(node,{"extensions","name","rotation","translation"},"GLB ışık düğümü")
        ext=node["extensions"]
        object_keys(ext,{GLTF_LIGHT},"Işık bağlantısı")
        object_keys(ext[GLTF_LIGHT],{"light"},"Tek ışık bağlantısı")
        selected=reference[state]
        expected_i=selected["guc"]*BLENDER_W_TO_GLTF_CD
        pos=tuple(reference[k]/100 for k in ("x_cm","yukseklik_cm","derinlik_cm"))
        rotation=(-.70710678,0,0,.70710678)
        need(node["name"]==shipped["name"]==reference["id"] and ext[GLTF_LIGHT]["light"]==i
             and shipped["type"]=="point" and near(reference["menzil_cm"]/100,shipped["range"])
             and near(expected_i,shipped["intensity"],.015)
             and vector_nonextensible(shipped["color"],linear_rgb(selected["renk"]))
             and vector_nonextensible(node["translation"],pos)
             and vector_nonextensible(node["rotation"],rotation),
             "Taşınabilir ışığın gerçek konumu veya gözden geçirilmiş renk/güç durumu farklı.")
    return model

def materialize_lighting(selection,project,sandbox,godot,blender_executable):
    """Write side art and exact receipts only in the new disposable project."""
    from story_project_connector import vetted_scene
    blender=shutil.which(blender_executable)
    need(blender,"Sahne ışığını üretmek için kurulu yerel Blender gerekli; kurulum yapılmadı.")
    source=project/SOURCE_DIR;source.mkdir()
    editor=project/EDITABLE_DIR;editor.mkdir()
    rows=[{"kimlik":f"isik-{i:02d}",**room} for i,room in enumerate(selection.rooms,1)]
    instruction=sandbox/"guvenli-sahne-isigi.json"
    instruction.write_bytes(encode({"mekanlar":rows}))
    output=run_tool([blender,"-b","-t","2","--factory-startup","--disable-autoexec","--python-exit-code","1",
        "--python",str(BASE/"story_route_lighting_blender.py"),"--",str(instruction),str(source)],
        sandbox/"blender-isik",110,label="Sahne ışığı")
    need("AURA_SAHNE_ISIGI_BLEND_OK" in output,"Düzenlenebilir yerel Blender ışık kanıtı eksik.")
    evidence=[]
    for row in rows:
        token=row["kimlik"]
        scene=regular(source/(token+".blend"),MAX_BLEND)
        need(scene[:7]==b"BLENDER","Düzenlenebilir Blender ışık kaynağı eksik.")
        measured={}
        for state in ("once","sonra"):
            binary=regular(source/(token+"-"+state+".glb"),MAX_LIGHT_GLB)
            validate_light_glb(binary,row["isiklar"],state)
            measured[state]={"glb_sha256":sha(binary)}
        need(measured["once"]!=measured["sonra"],"Gözlemden önce ve sonraki gerçek ışık GLB'leri aynı.")
        evidence.append({**row,"blend_sha256":sha(scene),"dosyalar":measured})
    transient=source/"uretim-taslagi.json"
    transient.write_bytes(instruction.read_bytes())
    output=run_tool([godot,"--headless","--path",str(project),"--script",str(BASE/"story_route_lighting_import.gd"),
                     "--",str(len(rows))],sandbox/"godot-isik",75,label="Sahne ışığı")
    transient.unlink()
    need("AURA_SAHNE_ISIGI_IMPORT_OK" in output,"Normal Godot ışık ithalatı eksik.")
    for row in evidence:
        token=row["kimlik"]
        for state in ("once","sonra"):
            relative=f"{EDITABLE_DIR}/{token}-{state}.tscn"
            art=regular(project/relative,MAX_LIGHT_SCENE)
            vetted_scene(art,relative,set())
            row["dosyalar"][state]["tscn_sha256"]=sha(art)
    (project/PLAN_NAME).write_bytes(selection.raw)
    (project/META_NAME).write_bytes(encode({"surum":1,"profil":PROFILE,"onay_sha256":selection.digest,
        "calisma_sha256":selection.delivery,"rota_sha256":selection.route,"mekanlar":evidence}))
    return {"profil":PROFILE,"onay_sha256":selection.digest,"makbuz_sha256":sha((project/META_NAME).read_bytes())}
