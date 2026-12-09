"""Exact independently approved scenery applied only to existing local story stations."""
from __future__ import annotations

from dataclasses import dataclass
import hmac
from pathlib import Path
import re
import shutil
import struct
import subprocess
from typing import Any

from story_cast_project import encode, regular, sha
from story_godot_export import decode
from story_staging_plan import need, object_keys

PLAN_BYTES=8192
MAX_INSTALLATIONS=6
MAX_GLB=650_000
MAX_SCENE=3_000_000
MAX_BLEND=12_000_000
BASE=Path(__file__).parent
PROFILE="yerel-acilir-defter-1"
ROOM=re.compile(r"[a-z][a-z0-9-]{0,31}\Z")
SHA=re.compile(r"[a-f0-9]{64}\Z")
FINISHES=("ceviz","mese","petrol")
PLAN_NAME="gozlem-dekoru-onayli.json"
META_NAME="gozlem-dekoru-inceleme.json"
FIELDS={"paket","mekan","gozlem","kapak_derece","kaplama"}
APPROVAL_FIELDS={"surum","calisma_sha256","rota_sha256","defterler"}

@dataclass(frozen=True)
class LedgerSelection:
    raw: bytes
    digest: str
    delivery: str
    route: str
    slots: tuple[dict[str,Any],...]

def digest(raw,label):
    need(type(raw) is str and SHA.fullmatch(raw),label+" geçersiz.")
    return raw

def bounded(value,minimum,maximum,label):
    need(type(value) is int and minimum<=value<=maximum,label+" sınır dışında.")
    return value

def matches(left,right,label):
    need(hmac.compare_digest(digest(left,label),digest(right,label)),label+" dosyayla eşleşmiyor.")

def inspect_installations(raw:bytes,data:dict,route_sha:str,onay:str|None=None)->LedgerSelection:
    need(type(raw) is bytes and 1<=len(raw)<=PLAN_BYTES,"Dekor belgesi 8 KiB sınırının dışında.")
    stamp=sha(raw)
    if onay is not None:matches(onay,stamp,"Dekor onay izi")
    need(data.get("surum") in (4,5,6,7),"Fiziksel defter açık sıralı gözlem rotası gerektirir.")
    try:
        job=decode(raw)
    except (UnicodeError,RecursionError) as error:
        raise ValueError("Dekor yalnız geçerli UTF-8 JSON kabul eder.") from error
    object_keys(job,APPROVAL_FIELDS,"Yerel defter dekoru")
    need(type(job["surum"]) is int and job["surum"]==1,"Yerel defter dekoru sürümü yanlış.")
    delivery=data["calisma_sha256"]
    matches(job["calisma_sha256"],delivery,"Özgün teslim izi")
    matches(job["rota_sha256"],route_sha,"Özgün rota izi")
    records=job["defterler"]
    need(type(records) is list and 1<=len(records)<=MAX_INSTALLATIONS,"1–6 ayrı yerel defter gözlemi seç.")
    available={}
    for group in data["ipuclari"]:
        for i,station in enumerate(group["gozlemler"],1):
            if station["tur"]=="defter":available[(group["paket"],group["mekan"],i)]=station
    seen=set()
    selected=[]
    for record in records:
        object_keys(record,FIELDS,"Defter yerleştirmesi")
        pack=bounded(record["paket"],1,9999,"Mekân paketi")
        room=record["mekan"]
        need(type(room) is str and ROOM.fullmatch(room),"Mekân kimliği geçersiz.")
        index=bounded(record["gozlem"],1,3,"Onaylı gözlem sırası")
        angle=bounded(record["kapak_derece"],35,80,"Kapak açısı")
        finish=record["kaplama"]
        need(type(finish) is str and finish in FINISHES,"Kaplama ceviz, meşe veya petrol olmalı.")
        key=(pack,room,index)
        need(key not in seen and key in available,"Aynı dekor yinelenemez ve yalnız bu dilimin gerçek defter gözlemine eklenir.")
        target=available[key]
        selected.append({"paket":pack,"mekan":room,"gozlem":index,"kapak_derece":angle,"kaplama":finish,
                         "ad":target["ad"],"x_cm":target["x_cm"],"derinlik_cm":target["derinlik_cm"]})
        seen.add(key)
    return LedgerSelection(raw,stamp,delivery,route_sha,tuple(selected))

def validate_ledger_glb(binary:bytes)->dict:
    """Accept just the closed mesh profile our one-shot Blender recipe emits."""
    need(len(binary)>=64 and len(binary)<=MAX_GLB,"Dekor GLB boyutu izinli sınırın dışında.")
    magic,rev,length,json_size,json_type=struct.unpack_from("<4sIIII",binary,0)
    need(magic==b"glTF" and rev==2 and length==len(binary) and json_type==0x4E4F534A
         and 60<=json_size<=110000 and json_size%4==0 and 28+json_size<len(binary),
         "Dekor GLB sabit başlığı veya JSON bölümü geçersiz.")
    bin_size,bin_type=struct.unpack_from("<II",binary,20+json_size)
    need(bin_type==0x004E4942 and bin_size%4==0 and bin_size==len(binary)-28-json_size,
         "Dekor GLB tek gömülü geometri bölümü taşımalı.")
    try:
        job=decode(binary[20:20+json_size])
    except (UnicodeError,RecursionError) as error:
        raise ValueError("Dekor GLB JSON bölümü okunamadı.") from error
    object_keys(job,{"asset","scene","scenes","nodes","materials","meshes","accessors","bufferViews","buffers"},"Dekor GLB")
    need(job["asset"].get("version")=="2.0" and type(job["scene"]) is int and job["scene"]==0,
         "Dekor GLB sürümü veya sahne sırası desteklenmiyor.")
    single=job["buffers"]
    need(type(single) is list and len(single)==1,"Dekor bir gömülü geometri tamponu taşımalı.")
    object_keys(single[0],{"byteLength"},"Gömülü GLB tamponu")
    byte_count=single[0]["byteLength"]
    need(type(byte_count) is int and 0<=bin_size-byte_count<4,"GLB tampon uzunluğu eşleşmiyor.")
    for key,min_count,max_count in (("scenes",1,1),("nodes",30,86),("meshes",25,80),
        ("materials",3,12),("accessors",60,300),("bufferViews",60,300)):
        values=job[key]
        need(type(values) is list and min_count<=len(values)<=max_count and all(type(row) is dict for row in values),
             f"Dekor GLB {key} kaynak bütçesi dışında.")
    for field in job["bufferViews"]:
        need(set(field)<={"buffer","byteLength","byteOffset","target"} and field.get("buffer")==0,
             "Dekor GLB ayrı kaynak veya ayrık geometri kullanamaz.")
        size=bounded(field.get("byteLength"),1,byte_count,"Geometri parçası")
        offset=bounded(field.get("byteOffset",0),0,byte_count,"Geometri başlangıcı")
        need(offset+size<=byte_count,"Geometri parçası tek gömülü tamponu aşıyor.")
    for access in job["accessors"]:
        need(set(access)<={"bufferView","componentType","count","max","min","type","byteOffset"}
             and access.get("type") in ("SCALAR","VEC2","VEC3")
             and access.get("componentType") in (5123,5125,5126),"Üretim GLB yalnız kapalı sayısal geometri taşır.")
        count=bounded(access.get("count"),1,25000,"Geometri örneği")
        index=bounded(access.get("bufferView"),0,len(job["bufferViews"])-1,"Geometri görünümü")
        target=job["bufferViews"][index]["byteLength"]
        start=bounded(access.get("byteOffset",0),0,target,"Görünüm başlangıcı")
        components={"SCALAR":1,"VEC2":2,"VEC3":3}[access["type"]]
        element_size=2 if access["componentType"]==5123 else 4
        need(start+count*components*element_size<=target,"Geometri öğeleri onaylı görünümünü aşıyor.")
    for mat in job["materials"]:
        need(set(mat)<={"name","doubleSided","pbrMetallicRoughness"} and type(mat.get("pbrMetallicRoughness")) is dict
             and set(mat["pbrMetallicRoughness"])<={"baseColorFactor","metallicFactor","roughnessFactor"},
             "Defter kaplamaları yalnız yerel renklere bağlı olmalı.")
    for mesh in job["meshes"]:
        need(set(mesh)<={"name","primitives"} and type(mesh.get("primitives")) is list
             and len(mesh["primitives"])==1,"Her defter parçası tek düzenlenebilir yüzey taşımalı.")
        prim=mesh["primitives"][0]
        object_keys(prim,{"attributes","indices","material"},"Defter yüzeyi")
        attrs=prim["attributes"]
        need(type(attrs) is dict and "POSITION" in attrs and set(attrs)<={"POSITION","NORMAL","TEXCOORD_0"},
             "Defter yüzeyinde yalnız konum, normal veya yerel UV bulunabilir.")
        for index in (*attrs.values(),prim["indices"]):
            bounded(index,0,len(job["accessors"])-1,"Defter yüzey verisi")
        bounded(prim["material"],0,len(job["materials"])-1,"Defter yüzey rengi")
    nodes=job["nodes"]
    used=set()
    for node in nodes:
        need(set(node)<={"name","mesh","rotation","translation","scale","children"},
             "Defter sahnesi ek etkin özellik taşıyamaz.")
        if "mesh" in node:bounded(node["mesh"],0,len(job["meshes"])-1,"Defter yüzeyi")
        children=node.get("children",[])
        need(type(children) is list and len(children)<=30,"Defter parça ağacı geçersiz.")
        for child in children:
            bounded(child,0,len(nodes)-1,"Defter alt parçası")
            need(child not in used,"Defter alt parçası birden fazla kez bağlanamaz.")
            used.add(child)
    root=job["scenes"][0]
    need(set(root)<={"name","nodes"} and type(root.get("nodes")) is list and len(root["nodes"])==1,
         "Defter sahnesi tek özgün kök taşımalı.")
    root_id=bounded(root["nodes"][0],0,len(nodes)-1,"Defter kökü")
    visited=set()
    pending=[(root_id,0)]
    while pending:
        parent,depth=pending.pop()
        need(parent not in visited and depth<=6,"Defter parça ağacı tekrar veya aşırı derinlik taşıyor.")
        visited.add(parent)
        pending.extend((child,depth+1) for child in nodes[parent].get("children",[]))
    need(visited==set(range(len(nodes))) and nodes[root_id].get("name")=="GozlemDefteri",
         "Defter parçaları tek özgün köke ait olmalı.")
    return job


def run_tool(cmd:list[str],isolated:Path,timeout:int,*,label="Yerel defter"):
    isolated.mkdir(parents=True,exist_ok=True)
    env={"PATH":str(Path(cmd[0]).parent)+":/usr/bin:/bin","HOME":str(isolated),
         "XDG_DATA_HOME":str(isolated/"data"),"XDG_CONFIG_HOME":str(isolated/"config"),
         "XDG_CACHE_HOME":str(isolated/"cache"),"APPDATA":str(isolated/"appdata"),
         "LOCALAPPDATA":str(isolated/"localappdata")}
    # Windows Blender/Godot may require the existing host's Windows directory;
    # locale/caches remain isolated, no external native plug-in is accepted.
    import os
    if os.name=="nt":
        env.update({key:os.environ[key] for key in ("SYSTEMROOT","WINDIR","COMSPEC") if key in os.environ})
        env["PATH"]=os.pathsep.join((str(Path(cmd[0]).parent),os.path.join(env.get("SYSTEMROOT","C:\\Windows"),"System32")))
    try:
        output=subprocess.run(cmd,capture_output=True,encoding="utf-8",errors="replace",env=env,timeout=timeout)
    except subprocess.TimeoutExpired as error:
        raise ValueError(f"{label} işleme süresi doldu; yarım proje hazırlanmadı.") from error
    need(output.returncode==0 and "SCRIPT ERROR:" not in output.stderr,
         f"{label} işlenemedi: {(output.stdout+output.stderr)[-1800:]}")
    return output.stdout

def materialize_ledgers(selection:LedgerSelection,project:Path,sandbox:Path,godot:str,blender_executable:str):
    # Derive all input/output names from fixed enum and bounded array indexes.
    # No approved artifact includes a user path, shader, mesh or script.
    from story_project_connector import vetted_scene
    blender=shutil.which(blender_executable)
    need(blender,"Fiziksel defter için kurulu yerel Blender gerekli; kurulum yapılmadı.")
    source=project/"dekor-kaynaklari";source.mkdir()
    dest=project/"dekorlar";dest.mkdir()
    records=[]
    for n,item in enumerate(selection.slots,1):
        token=f"defter-{n:02d}"
        records.append({"kimlik":token,**item})
    instruction=sandbox/"guvenli-defter-uretim.json"
    instruction.write_bytes(encode({"defterler":records}))
    result=run_tool([blender,"-b","-t","2","--factory-startup","--disable-autoexec","--python-exit-code","1",
        "--python",str(BASE/"story_observation_installation_blender.py"),"--",str(instruction),str(source)],
        sandbox/"blender-proof",120)
    need("AURA_GOZLEM_DEFTERI_BLEND_OK" in result,"Blender kapak üretim kanıtı eksik.")
    for item in records:
        validate_ledger_glb(regular(source/(item["kimlik"]+".glb"),MAX_GLB))
    result=run_tool([godot,"--headless","--path",str(project),"--script",
        str(BASE/"story_observation_installation_import.gd"),"--",str(len(records))],
        sandbox/"godot-dekor-proof",75)
    need("AURA_GOZLEM_DEFTERI_IMPORT_OK" in result,"Godot bağımsız defter ithalatı eksik.")
    artifacts=[]
    for item in records:
        token=item["kimlik"]
        relative=f"dekorlar/{token}.tscn"
        blend_data=regular(source/(token+".blend"),MAX_BLEND)
        glb=regular(source/(token+".glb"),MAX_GLB)
        scene=regular(project/relative,MAX_SCENE)
        need(blend_data[:7]==b"BLENDER" and glb[:4]==b"glTF","Düzenlenebilir yerel defter dosyaları eksik.")
        vetted_scene(scene,relative,set())
        artifacts.append({**item,"sahne_sha256":sha(scene),"blend_sha256":sha(blend_data),"glb_sha256":sha(glb)})
    (project/PLAN_NAME).write_bytes(selection.raw)
    (project/META_NAME).write_bytes(encode({"surum":1,"profil":PROFILE,"onay_sha256":selection.digest,
        "calisma_sha256":selection.delivery,"rota_sha256":selection.route,"defterler":artifacts}))
    return {"profil":PROFILE,"onay_sha256":selection.digest,"makbuz_sha256":sha((project/META_NAME).read_bytes())}
