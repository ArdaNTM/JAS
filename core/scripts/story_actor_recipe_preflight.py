"""Read-only, fixed-scope verification for a detached fictional portrait pilot.

This module does not run Blender, extract ZIP files, install or enable MPFB,
execute recipes, authorize a provider, or claim that a GLB came from an arbitrary
story. It verifies exact reviewed inputs and inspects a sealed pair of outputs.
"""
from __future__ import annotations

import argparse
from dataclasses import dataclass
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import stat
import struct
import zlib

from build_story_game_assets_blender import parse_story, strict_pairs, STORY_PLAN_BYTES
from story_godot_export import glb_contents, StoryExportError

PROFILE="derin-yerel-portre-kaynaklari-1"
ACTOR="derin-kurgu"
SHA=re.compile(r"[a-f0-9]{64}\Z")
MANIFEST_LIMIT=16_384
ROLE,ARMATURE="Derin • düzenlenebilir insan anatomisi","Derin • oyun iskeleti"
MORPHS=frozenset(("cheekSquintLeft","cheekSquintRight","eyeBlinkLeft","eyeBlinkRight",
                  "jawOpen","mouthSmileLeft","mouthSmileRight"))
MESHES=frozenset((ROLE,"Ayakkabılar","Ayrı göz küreleri","Dil","Dişler ve diş eti","Kaşlar","Kirpikler",
                    "Saha ceketi ve pantolon","Saç — düzenlenebilir kart yüzeyleri"))


@dataclass(frozen=True)
class Pin:
    sha: str
    limit: int


# Only these exact upstream archives and the already reviewed local recipe
# files are recognised. This is data-only provenance, never executable input.
PINS={
    "arsivler":{
        "mpfb.zip":Pin("c075b3e9b94b8e5556a5f03f4653602d02ea306de08126e8f55ed6dee28a2dad",49_000_000),
        "system.zip":Pin("b542127a8e25547c7c29c19f2d1d2adb9a664c80396ecd694095dbc8028a0107",285_000_000),
        "face.zip":Pin("d113107bd7eb59f3af4df6fc0ec29bfcc593f496d0b336aec14f086a80ce7146",300_000),
    },
    "tarif":{
        "recover.py":Pin("f8ac03a946af059b9eeda6b6ad0a7f0c877d11eca9a17298972ef663ab92128b",16_384),
        "build.py":Pin("1a0231f5ce18818616c7420e5abb516cb8bf34480ef28a4b160444898f4b4895",16_384),
        "export.py":Pin("24f119224d634272a298e50e320b26c54727e71dd68cdf6a1b9709a7b80ec9f0",16_384),
        "render.py":Pin("cd05d0eccea44baac6138352f2ffbbf90de295d4f2ed14bb961cf22f95f5daa9",16_384),
        "blender-offline.sh":Pin("05fd155d4045928ad718df1d9e6fb00cda5eedf2bd8c83e054c8c945e6a53fbd",4_096),
    },
}
OUTPUTS={"karakter.blend":55_000_000,"karakter.glb":29_000_000}
KEYS={"surum","profil","karakter","oyku_sha256","kaynaklar","ciktilar","sahne"}


def need(ok,message):
    if not ok: raise ValueError(message)


def encode(value):
    return (json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(",",":"),allow_nan=False)+"\n").encode()


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def equal_hash(left,right):
    return type(left) is str and SHA.fullmatch(left) and type(right) is str and hmac.compare_digest(left,right)


def identity(info):
    return (info.st_dev,info.st_ino,info.st_mode,info.st_size,info.st_mtime_ns,info.st_ctime_ns)


def bare(info):
    return not stat.S_ISLNK(info.st_mode) and not (getattr(info,"st_file_attributes",0)&getattr(stat,"FILE_ATTRIBUTE_REPARSE_POINT",0))


def directory(path:Path)->Path:
    absolute=path.absolute()
    need(".." not in absolute.parts,"Yukarı dizin içeren yol kullanılamaz.")
    for item in reversed((absolute,*absolute.parents)):
        entry=item.lstat()
        need(bare(entry) and stat.S_ISDIR(entry.st_mode),"Yerel kaynak klasörü bağlantı ya da yeniden yönlendirme olamaz.")
    return absolute


def check_entries(top:Path,names):
    need({p.name for p in top.iterdir()}==set(names),
         "Klasörde eksik veya izin listesi dışında öğe var.")


def open_regular(path:Path,limit:int,read_data:bool=False):
    """Digest file once, with bounded size, stable identity, and no link aliases."""
    path=directory(path.parent)/path.name
    original=path.lstat()
    need(bare(original) and stat.S_ISREG(original.st_mode) and original.st_nlink==1 and 0<original.st_size<=limit,
         f"{path.name}: normal, tek bağlantılı ve izinli boyutta bir yerel dosya gerekli.")
    flags=os.O_RDONLY|getattr(os,"O_BINARY",0)|getattr(os,"O_NOFOLLOW",0)|getattr(os,"O_NONBLOCK",0)
    with os.fdopen(os.open(path,flags),"rb") as stream:
        opened=os.fstat(stream.fileno())
        need(identity(opened)==identity(original),f"{path.name}: dosya açılmadan önce değişti.")
        sha=hashlib.sha256()
        total=0
        data=bytearray()
        header=b""
        while True:
            chunk=stream.read(min(1_048_576,limit-total+1))
            if not chunk:break
            if total==0: header=chunk[:16]
            total+=len(chunk)
            need(total<=limit,f"{path.name}: boyut sınırı aşıldı.")
            sha.update(chunk)
            if read_data:data.extend(chunk)
        need(total==original.st_size and identity(os.fstat(stream.fileno()))==identity(original),
             f"{path.name}: okuma sürerken dosya değişti.")
    need(identity(path.lstat())==identity(original),f"{path.name}: dosya okuma sonunda değişti.")
    return {"bayt":total,"sha256":sha.hexdigest()},header,bytes(data)


def collect_sources(path:Path):
    top=directory(path)
    check_entries(top,PINS)
    result={}
    for folder,pins in PINS.items():
        local=directory(top/folder)
        check_entries(local,pins)
        staged={}
        for name,pin in pins.items():
            stamp,header,_=open_regular(local/name,pin.limit)
            need(equal_hash(pin.sha,stamp["sha256"]),f"{name}: sabit kaynak izi farklı.")
            if folder=="arsivler":
                need(header.startswith(b"PK\x03\x04"),f"{name}: beklenen arşiv başlığı yok.")
            staged[name]=stamp
        check_entries(local,pins)
        result[folder]=staged
    check_entries(top,PINS)
    return result


def binary_access(doc,binary):
    """Check declared embedded storage and each real sparse target index."""
    views,access=doc["bufferViews"],doc["accessors"]
    dimensions={"SCALAR":1,"VEC2":2,"VEC3":3,"VEC4":4,"MAT4":16}
    component={5121:"B",5123:"H",5125:"I",5126:"f"}
    for view in views:
        start,size=view.get("byteOffset",0),view.get("byteLength")
        need(type(view.get("buffer")) is int and view["buffer"]==0 and type(start) is int and
             type(size) is int and 0<=start and 1<=size and start+size<=len(binary) and "byteStride" not in view,
             "GLB gömülü veri aralığı sabit profile uymuyor.")
    def span(index,offset,size):
        need(type(index) is int and 0<=index<len(views) and type(offset) is int
             and 0<=offset and 0<size<=views[index]["byteLength"]-offset,
             "GLB erişim alanı gerçek ikili veri sınırını aşıyor.")
        return views[index].get("byteOffset",0)+offset
    for item in access:
        n,kind,vector=(item.get(k) for k in ("count","componentType","type"))
        need(type(n) is int and 1<=n<=300_000 and kind in component and vector in dimensions,
             "GLB nokta/bileşen sayısı geçersiz.")
        width=struct.calcsize("<"+component[kind])*dimensions[vector]
        if "bufferView" in item: span(item["bufferView"],item.get("byteOffset",0),n*width)
        else:need("sparse" in item,"GLB erişim verisi yok.")
        sparse=item.get("sparse")
        if "sparse" in item:
            need(type(sparse) is dict and type(sparse.get("count")) is int and 1<=sparse["count"]<=n
                 and type(sparse.get("indices")) is dict and type(sparse.get("values")) is dict,
                 "Mimik seyrek hedef kaydı geçersiz.")
            c=sparse["count"]
            i,v=sparse["indices"],sparse["values"]
            native_type=i.get("componentType")
            need(native_type in (5121,5123,5125),"Mimik seyrek indis türü geçersiz.")
            f=component[native_type]
            index_data=span(i.get("bufferView"),i.get("byteOffset",0),c*struct.calcsize("<"+f))
            span(v.get("bufferView"),v.get("byteOffset",0),c*width)
            order=struct.unpack_from("<"+f*c,binary,index_data)
            need(order[-1]<n and all(a<b for a,b in zip(order,order[1:])),
                 "Mimik hedefi sırasız veya olmayan bir gerçek noktaya bağlı.")
    for image in doc["images"]:
        storage=image["bufferView"]
        first=span(storage,0,8)
        head=bytes(binary[first:first+8])
        need((image["mimeType"]=="image/png" and head==b"\x89PNG\r\n\x1a\n") or
             (image["mimeType"]=="image/jpeg" and head.startswith(b"\xff\xd8")),
             "Gömülü görsel başlığı dosya türüyle eşleşmiyor.")


def linked_scene(doc,binary):
    """Verify this fixed portable profile's one actual skinned hierarchy."""
    collections=("nodes","skins","meshes","materials","accessors","bufferViews","images","scenes")
    need(all(type(doc.get(key)) is list for key in collections),"GLB zorunlu sahne tabloları eksik.")
    nodes,skins,meshes,materials,access,views,images,scenes=(doc[key] for key in collections)
    need(all(type(x) is dict for group in (nodes,skins,meshes,materials,access,views,images,scenes) for x in group),
         "GLB sahne tablosu biçimi geçersiz.")
    need(len(nodes)==63 and len(skins)==1 and len(meshes)==9 and len(materials)==9 and
         1<=len(images)<=24 and 1<=len(access)<=256 and 1<=len(views)<=256 and len(scenes)==1
         and doc.get("scene")==0 and not doc.get("animations") and not doc.get("cameras"),
         "Bu dosya tek düzenlenebilir Derin oyun sahnesiyle eşleşmiyor.")
    need(doc.get("extensionsUsed",[]) in (["KHR_materials_specular"],
         ["KHR_materials_clearcoat","KHR_materials_specular"]) and not doc.get("extensionsRequired"),
         "Sabit taşınabilir karakter yalnız incelenen iki malzeme profilinden birini taşıyabilir.")
    binary_access(doc,binary)
    index=lambda item,size:type(item) is int and 0<=item<size
    root_list=scenes[0].get("nodes")
    need(type(root_list) is list and len(root_list)==1 and index(root_list[0],len(nodes)),
         "Tek bir sahne kökü gerekli.")
    root=root_list[0]
    need(nodes[root].get("name")==ARMATURE and "mesh" not in nodes[root] and "skin" not in nodes[root],
         "Sabit yerel karakter iskeleti bulunamadı.")
    for node in nodes:
        children=node.get("children",[])
        need(type(children) is list and all(index(child,len(nodes)) for child in children)
             and len(children)==len(set(children)) and "camera" not in node,
             "Sahne bağlantıları geçersiz.")
    seen=set()
    visit=[root]
    while visit:
        child=visit.pop()
        need(child not in seen,"Sahne döngü ya da birden çok ebeveyn içeriyor.")
        seen.add(child);visit.extend(nodes[child].get("children",[]))
    need(len(seen)==63,"Bağımsız ikinci bir karakter veya sahne düğümü var.")
    skeleton=skins[0]
    joints=skeleton.get("joints")
    bind=skeleton.get("inverseBindMatrices")
    need(type(joints) is list and len(joints)==53 and all(index(j,len(nodes)) for j in joints)
         and len(set(joints))==53 and root not in joints
         and index(bind,len(access)) and access[bind].get("type")=="MAT4" and access[bind].get("count")==53,
         "Sabit 53 kemikli taşınabilir iskelet doğrulanamadı.")
    joint_names=[nodes[j].get("name") for j in joints]
    need(all(type(x) is str and re.fullmatch(r"[a-zA-Z0-9_]{1,48}",x) for x in joint_names) and len(set(joint_names))==53,
         "İskelet kimlikleri yinelenmiş veya geçersiz.")
    drawn=[(idx,node) for idx,node in enumerate(nodes) if "mesh" in node]
    need(len(drawn)==9 and all(index(n["mesh"],len(meshes)) and type(n.get("skin")) is int and n["skin"]==0 and
         idx in nodes[root].get("children",[]) for idx,n in drawn)
         and sorted(n["mesh"] for _,n in drawn)==list(range(9))
         and set(n.get("name") for _,n in drawn)==MESHES,
         "Her onaylı özgün ağ aynı tek iskelete bağlı olmalı.")
    body=None
    vertex_count=0
    for _,node in drawn:
        mesh=meshes[node["mesh"]]
        primitives=mesh.get("primitives",[])
        names=mesh.get("extras",{}).get("targetNames",[])
        need(type(primitives) is list and 1<=len(primitives)<=4 and all(type(p) is dict for p in primitives)
             and type(names) is list and all(type(name) is str and name in MORPHS for name in names)
             and len(names)==len(set(names)),
             "Ağ yüzeyleri veya mimik adları izinli profile uymuyor.")
        for primitive in primitives:
            attrs=primitive.get("attributes",{})
            need(type(attrs) is dict and {"POSITION","NORMAL","JOINTS_0","WEIGHTS_0"}<=set(attrs)
                 and all(index(a,len(access)) for a in attrs.values())
                 and index(primitive.get("material"),len(materials)) and primitive.get("mode",4)==4
                 and index(primitive.get("indices"),len(access)),
                 "Üçgen ağ veya ağırlıklı iskelet kanalları eksik.")
            coords=access[attrs["POSITION"]]
            span=coords.get("count")
            need(type(span) is int and 3<=span<=100_000 and coords.get("type")=="VEC3" and
                 all(access[attrs[k]].get("count")==span for k in ("NORMAL","JOINTS_0","WEIGHTS_0")),
                 "Ağ dizileri beklenen nokta sayısını taşımıyor.")
            targets=primitive.get("targets",[])
            need(type(targets) is list and len(targets)==len(names) and all(type(t) is dict and
                 "POSITION" in t and index(t["POSITION"],len(access)) and access[t["POSITION"]].get("count")==span
                 for t in targets),"Taşınabilir mimik verisi konum kanallarını taşımıyor.")
            vertex_count+=span
        if node["name"]==ROLE:
            body=set(names)
            material=materials[primitives[0]["material"]]
            channels=material.get("pbrMetallicRoughness",{})
            need("normalTexture" in material and {"baseColorTexture","metallicRoughnessTexture"}<=set(channels),
                 "Taşınabilir özgün ciltte doku, normal veya pürüz haritası eksik.")
    need(body==MORPHS and 10_000<=vertex_count<=150_000,
         "Ana gövdede yedi ayrı mimik veya beklenen yüzey ağı eksik.")
    return {"ag_sayisi":len(meshes),"kemik_sayisi":len(joints),"mimikler":sorted(body),
            "kemikler":sorted(joint_names),"nokta_kayitlari":vertex_count,"gomulu_doku":len(images)}


def blender_blocks(data):
    header=data[:12]
    need(re.fullmatch(rb"BLENDER[-_][vV][3-9][0-9]{2}",header),
         "Düzenlenebilir sıkıştırılmamış yerel Blender başlığı geçersiz.")
    stride=24 if header[7:8]==b"-" else 20
    endian="<" if header[8:9]==b"v" else ">"
    offset=12
    dna=mesh=objects=False
    for _ in range(1_000_000):
        need(offset+stride<=len(data),"Blender yerel blok başlığı sınır dışında.")
        kind,size=struct.unpack_from(endian+"4sI",data,offset)
        start=offset+stride
        offset=start+size
        need(offset<=len(data),"Blender yerel blok sınırı dosyayı aşıyor.")
        if kind==b"ENDB":
            need(size==0 and offset==len(data) and dna and mesh and objects,
                 "Blender yerel kaynakta düzenlenebilir bloklar eksik.")
            return
        if kind==b"DNA1":
            need(not dna and size>=8 and data[start:start+8]==b"SDNANAME",
                 "Blender düzenleme şeması geçersiz.")
            dna=True
        if kind==b"OB\0\0" and size>0: objects=True
        if kind==b"ME\0\0" and size>0: mesh=True
    raise ValueError("Blender yerel blok sayısı izinli sınırı aşıyor.")


def png_chunks(data):
    need(data.startswith(b"\x89PNG\r\n\x1a\n"),"Görüntü geçerli yerel PNG değil.")
    at=8
    for _ in range(2048):
        need(at+12<=len(data),"Görüntü PNG parçası kesilmiş.")
        size,kind=struct.unpack_from(">I4s",data,at)
        end=at+12+size
        need(end<=len(data) and (zlib.crc32(data[at+4:end-4])&0xffffffff)==struct.unpack_from(">I",data,end-4)[0],
             "Görüntü PNG parça sınırı veya CRC değeri geçersiz.")
        yield kind,data[at+8:end-4],data[at:end]
        if kind==b"IEND":
            need(size==0 and end==len(data),"Görüntü sonundan sonra başka veri var.")
            return
        at=end
    raise ValueError("Görüntü PNG parça sayısı sınır dışında.")


def still_dimensions(data):
    permitted={b"sRGB":1,b"gAMA":4,b"pHYs":9,b"cHRM":32}
    collected=set()
    used=False
    dimensions=None
    for number,(kind,value,_) in enumerate(png_chunks(data)):
        if number==0:
            need(kind==b"IHDR" and len(value)==13,"Görüntü başlığı eksik.")
            w,h,depth,color,compress,filtering,interlaced=struct.unpack(">IIBBBBB",value)
            need(1<=w<=2048 and 1<=h<=2048 and depth==8 and color in (2,6)
                 and (compress,filtering,interlaced)==(0,0,0),
                 "Tarayıcı için tek durağan RGB(A) PNG ve izinli boyut gerekli.")
            dimensions=w,h
        elif kind==b"IDAT":
            need(len(value)>0,"Görüntü boş piksel parçası içeriyor.")
            used=True
        elif kind==b"IEND":
            need(used,"Görüntü piksel bölümü eksik.")
        else:
            need(not used and kind not in collected and permitted.get(kind)==len(value),
                 "Tarayıcı görüntüsü özel üst veri, animasyon veya onaysız PNG parçası içeriyor.")
            collected.add(kind)
    return dimensions


def browser_receipt(inspected,png:Path,approval:str):
    need(png.name=="karakter.png","Tarayıcı görünümü yalnız sabit adlı karakter.png dosyasını alır.")
    stamp,_,raw=open_regular(png,8_000_000,True)
    need(equal_hash(approval,stamp["sha256"]),"Seçili PNG ayrı inceleme iziyle eşleşmiyor.")
    width,height=still_dimensions(raw)
    outputs=inspected["ciktilar"]
    return {"surum":1,"profil":"tek-karakter-yerel-teslim-1","karakter":inspected["karakter"],
            "oyku_sha256":inspected["oyku_sha256"],"dosyalar":{
                "blend":{"dosya":"karakter.blend",**outputs["karakter.blend"]},
                "glb":{"dosya":"karakter.glb",**outputs["karakter.glb"]},
                "goruntu":{"dosya":"karakter.png",**stamp,"genislik":width,"yukseklik":height}}}


def collect_outputs(path:Path):
    top=directory(path)
    check_entries(top,OUTPUTS)
    result={}
    scene=None
    for name,limit in OUTPUTS.items():
        stamp,_,data=open_regular(top/name,limit,True)
        if name.endswith(".blend"):
            blender_blocks(data)
        else:
            doc=glb_contents(data)
            bin_start=28+struct.unpack_from("<I",data,12)[0]
            scene=linked_scene(doc,memoryview(data)[bin_start:])
        result[name]=stamp
    check_entries(top,OUTPUTS)
    return result,scene


def inspect(story:Path,actor:str,source:Path,output:Path):
    need(actor==ACTOR,"Bu pilot yalnız özgün ve tek bir Derin karakteri içindir.")
    source=directory(source);output=directory(output)
    need(source!=output and source not in output.parents and output not in source.parents,
         "Sabit tarif girdisi ve ayrık çıktı farklı klasör ağaçlarında olmalı.")
    stamp,_,raw=open_regular(story,STORY_PLAN_BYTES,True)
    reviewed=parse_story(raw)
    need(len(reviewed["characters"])==1 and reviewed["characters"][0]["id"]==actor
         and reviewed["characters"][0]["name"]=="Derin",
         "Öykü, açıkça seçilen tek karakteri içermeli; başka bir karakter işlenmez.")
    files=collect_sources(source)
    artifacts,scene=collect_outputs(output)
    return {"surum":1,"profil":PROFILE,"karakter":actor,"oyku_sha256":stamp["sha256"],
            "kaynaklar":files,"ciktilar":artifacts,"sahne":scene}


def read_approval(path:Path,approval:str):
    stamp,_,raw=open_regular(path,MANIFEST_LIMIT,True)
    need(equal_hash(approval,stamp["sha256"]),"İnceleme belgesi onay izi kesin dosya baytlarıyla eşleşmiyor.")
    try:value=json.loads(raw.decode("utf-8"),object_pairs_hook=strict_pairs)
    except (UnicodeError,json.JSONDecodeError,RecursionError) as error:
        raise ValueError("İnceleme belgesi geçerli UTF-8 JSON değil.") from error
    need(type(value) is dict and set(value)==KEYS and type(value["surum"]) is int and
         value["surum"]==1 and value["profil"]==PROFILE and value["karakter"]==ACTOR and raw==encode(value),
         "İnceleme belgesi sabit ve kanonik tek karakter profiline uymuyor.")
    return raw,value


def main():
    parser=argparse.ArgumentParser(description="Tek karakterin sabit yerel kaynaklarını ve ayrık Blender/GLB çiftini inceler.")
    modes=parser.add_subparsers(dest="action",required=True)
    for action in ("goster","dogrula","tarayici-belgesi"):
        opts=modes.add_parser(action)
        opts.add_argument("--oyku",type=Path,required=True)
        opts.add_argument("--karakter",required=True)
        opts.add_argument("--kaynak",type=Path,required=True)
        opts.add_argument("--cikti-klasoru",type=Path,required=True)
    for action in ("dogrula","tarayici-belgesi"):
        check=modes.choices[action]
        check.add_argument("--belge",type=Path,required=True)
        check.add_argument("--onay",required=True)
    view=modes.choices["tarayici-belgesi"]
    view.add_argument("--goruntu",type=Path,required=True)
    view.add_argument("--goruntu-onayi",required=True)
    args=parser.parse_args()
    try:
        if args.action!="goster":
            raw,known=read_approval(args.belge,args.onay)
            need(known["karakter"]==args.karakter,"Belge seçilen karaktere ait değil.")
        inspected=inspect(args.oyku,args.karakter,args.kaynak,args.cikti_klasoru)
        encoded=encode(inspected)
        if args.action=="goster":
            print(encoded.decode("utf-8"),end="")
        else:
            need(encoded==raw,"Öykü, sabit kaynak veya ayrık çıktılar incelenen belgeyle eşleşmiyor.")
            if args.action=="tarayici-belgesi":
                png=args.goruntu.absolute()
                source=args.kaynak.absolute()
                detached=args.cikti_klasoru.absolute()
                need(source not in png.parents and detached not in png.parents,
                     "Görüntü sabit tarif veya ayrık çıktının parçası yapılmaz; ayrı inceleme dosyası gerekir.")
                print(json.dumps(browser_receipt(inspected,png,args.goruntu_onayi),ensure_ascii=False,indent=2,allow_nan=False))
                return
            print("Tek karakter yerel kaynak ve ayrık çıktı doğrulaması geçti:",args.onay)
            print("Blender, eklenti veya üretim başlatılmadı. İnceleme üretim yetkisi vermez.")
    except (ValueError,OSError,KeyError,IndexError,TypeError,AttributeError,struct.error,StoryExportError) as error:
        parser.exit(1,f"Tek karakter ön incelemesi tamamlanmadı: {error}\n")


if __name__=="__main__":
    main()
