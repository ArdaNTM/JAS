"""Plan one local original fictional cast across independently approved native batches.

This compiles *review files*, never calls Blender, opens Godot, or merges scenes.
"""
from __future__ import annotations

import argparse
from collections import defaultdict
from dataclasses import dataclass
import ctypes
import errno
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import stat
import sys
import tempfile
from typing import Any

from build_story_game_assets_blender import (
    CAST_PACKAGE_BUDGET, CHAR_KEYS, LOCATION_KEYS, STORY_LOCATION_BUDGET, STORY_PLAN_BYTES,
    fields, get_id, parse_story, strict_pairs,
)

# Read and verification ceilings, not authored mode or a global cast count.
REVIEW_SOURCE_BYTES=1_048_576
PROJECT_INDEX_BYTES=REVIEW_SOURCE_BYTES*4
PROJECT_SOURCE="proje-kaynagi-onayli.json"
PROJECT_INDEX="kadro-dizini.json"
SHA=re.compile(r"[a-f0-9]{64}\Z")
PROJECT_KEYS={"surum","title","premise","locations","characters"}


@dataclass(frozen=True)
class Batch:
    ordinal: int
    name: str
    document: dict[str,Any]
    raw: bytes
    digest: str


@dataclass(frozen=True)
class Review:
    raw: bytes
    digest: str
    batches: tuple[Batch,...]
    index: dict[str,Any]
    index_raw: bytes


def sha(raw:bytes)->str:
    return hashlib.sha256(raw).hexdigest()


def encode(value:object)->bytes:
    return (json.dumps(value,ensure_ascii=False,separators=(",",":"),allow_nan=False)+"\n").encode()


def regular(path:Path,limit:int)->bytes:
    file=path.lstat()
    if not stat.S_ISREG(file.st_mode) or not 1<=file.st_size<=limit:
        raise ValueError(f"{path.name}: normal, en çok {limit} baytlık bir dosya olmalı.")
    flags=os.O_RDONLY|getattr(os,"O_BINARY",0)|getattr(os,"O_NOFOLLOW",0)|getattr(os,"O_NONBLOCK",0)
    with os.fdopen(os.open(path,flags),"rb") as reader:
        opened=os.fstat(reader.fileno())
        if (not stat.S_ISREG(opened.st_mode) or
                (opened.st_dev,opened.st_ino,opened.st_size)!=(file.st_dev,file.st_ino,file.st_size)):
            raise ValueError(f"{path.name}: dosya açılırken değişti.")
        content=reader.read(limit+1)
    if not 1<=len(content)<=limit or len(content)!=file.st_size:
        raise ValueError(f"{path.name}: dosya boyutu değişti veya inceleme sınırını aşıyor.")
    return content


def check_approval(raw:bytes,expected:str)->str:
    actual=sha(raw)
    if type(expected) is not str or not SHA.fullmatch(expected) or not hmac.compare_digest(actual,expected):
        raise ValueError("Proje kaynak onayı dosyayla eşleşmiyor; hiçbir paket hazırlanmadı.")
    return actual


def decode(raw:bytes)->dict[str,Any]:
    if not 1<=len(raw)<=REVIEW_SOURCE_BYTES:
        raise ValueError("Proje inceleme dosyası boş veya 1 MiB sınırını aşıyor.")
    try:
        job=json.loads(raw.decode("utf-8-sig"),object_pairs_hook=strict_pairs)
    except (UnicodeError,RecursionError) as error:
        raise ValueError("Proje kaynağı desteklenen UTF-8 JSON biçiminde olmalı.") from error
    fields(job,PROJECT_KEYS)
    if type(job["surum"]) is not int or job["surum"]!=1:
        raise ValueError("Proje kadro sürümü 1 olmalı.")
    if type(job["locations"]) is not list or type(job["characters"]) is not list:
        raise ValueError("Proje oyuncu ve mekân listelerini ayrı taşımalı.")
    if not job["locations"] or not job["characters"]:
        raise ValueError("En az bir özgün karakteri tanımlı bir mekâna yerleştir.")
    return job


def split(raw:bytes)->Review:
    plan=decode(raw)
    by_room:dict[str,dict[str,Any]]={}
    for candidate in plan["locations"]:
        room=fields(candidate,LOCATION_KEYS)
        room_id=get_id(room["id"])
        if room_id in by_room:
            raise ValueError("Proje mekân kimliği yineleniyor.")
        by_room[room_id]=room

    project_people:dict[str,int]={}
    project_room_order={key:i for i,key in enumerate(by_room)}
    characters_by_room:dict[str,list[str]]=defaultdict(list)
    for position,candidate in enumerate(plan["characters"],start=1):
        person=fields(candidate,CHAR_KEYS)
        actor,room=get_id(person["id"]),get_id(person["location"])
        if actor in project_people:
            raise ValueError(f"Proje karakter kimliği yineleniyor: {actor}. Liste kısaltılmadı.")
        if room not in by_room:
            raise ValueError(f"Karakterin mekânı tanımlı değil: {actor} · {room}.")
        project_people[actor]=position
        characters_by_room[room].append(actor)
    if set(by_room)!=set(characters_by_room):
        raise ValueError("Projedeki her mekân en az bir karaktere bağlı olmalı.")

    batches:list[Batch]=[]
    room_batches:dict[str,list[int]]=defaultdict(list)
    actor_records:list[dict[str,Any]]=[]
    selected:list[dict[str,Any]]=[]
    selected_rooms:set[str]=set()

    def document(people:list[dict[str,Any]],rooms:set[str])->dict[str,Any]:
        return {"title":plan["title"],"premise":plan["premise"],
                "locations":[by_room[key] for key in sorted(rooms,key=project_room_order.__getitem__)],
                "characters":list(people)}

    def seal()->None:
        if not selected:
            return
        candidate=document(selected,selected_rooms)
        stock_bytes=encode(candidate)
        # Reuse the actual native validator, including bounds, roles, props,
        # palettes, known layouts and the author-owned location relationship.
        checked=parse_story(stock_bytes)
        if checked!=candidate:
            raise ValueError("Paket metinlerini başta/sonda boşluksuz yaz; onaylı alanlar değiştirilmedi.")
        number=len(batches)+1
        name=f"kadro-{number:04d}.json"
        digest=sha(stock_bytes)
        batches.append(Batch(number,name,candidate,stock_bytes,digest))
        for room in candidate["locations"]:
            room_batches[room["id"]].append(number)
        for actor in selected:
            actor_records.append({"kimlik":actor["id"],"mekan":actor["location"],"paket":number,
                                  "proje_sirasi":project_people[actor["id"]],"varlik_sha256":sha(encode(actor))})
        selected.clear()
        selected_rooms.clear()

    for actor in plan["characters"]:
        room=actor["location"]
        union=selected_rooms|{room}
        if (len(selected)==CAST_PACKAGE_BUDGET or len(union)>STORY_LOCATION_BUDGET
            or len(encode(document([*selected,actor],union)))>STORY_PLAN_BYTES):
            seal()
        selected.append(actor)
        selected_rooms.add(room)
    seal()

    digest=sha(raw)
    index={"surum":1,"profil":"oyku-kadro-paketleri-1","kaynak_sha256":digest,
           "yapim":"yalniz-ayri-yerel-inceleme","karakter_sayisi":len(project_people),
           "mekan_sayisi":len(by_room),"paketler":[
               {"sira":batch.ordinal,"dosya":batch.name,"sha256":batch.digest,
                "karakter_sayisi":len(batch.document["characters"]),
                "mekanlar":[room["id"] for room in batch.document["locations"]]}
               for batch in batches],
           "mekanlar":[{"kimlik":room["id"],"dayanak_sha256":sha(encode(room)),
                       "karakterler":characters_by_room[room["id"]],"paketler":room_batches[room["id"]]}
                      for room in by_room.values()],
           "karakterler":actor_records}
    index_raw=encode(index)
    if len(index_raw)>PROJECT_INDEX_BYTES:
        raise ValueError("Kadro dizini işlem bütçesini aşıyor; çıktı kısaltılmadı.")
    if [a["kimlik"] for a in actor_records]!=list(project_people):
        raise ValueError("İnceleme paketlerinde kayıp, tekrar veya farklı oyuncu sırası oluştu.")
    return Review(raw,digest,tuple(batches),index,index_raw)


def validate_files(review:Review,folder:Path)->None:
    if folder.is_symlink() or not folder.is_dir():
        raise ValueError("Doğrulama yerel normal bir paket dizini gerektirir.")
    expected={PROJECT_SOURCE,PROJECT_INDEX,*(batch.name for batch in review.batches)}
    if {child.name for child in folder.iterdir()}!=expected:
        raise ValueError("Paket dizininde eksik, ek veya yeniden adlandırılmış dosya var.")
    if regular(folder/PROJECT_SOURCE,REVIEW_SOURCE_BYTES)!=review.raw:
        raise ValueError("Onaylı proje kaynak dosyası aynı değil.")
    if regular(folder/PROJECT_INDEX,PROJECT_INDEX_BYTES)!=review.index_raw:
        raise ValueError("Paket dizini onaylı proje sırasıyla eşleşmiyor.")
    for batch in review.batches:
        if regular(folder/batch.name,STORY_PLAN_BYTES)!=batch.raw:
            raise ValueError(f"{batch.name}: dosya içerikleri onaylı paketle eşleşmiyor.")


def _new_output(prepared:Path,target:Path)->None:
    if os.name=="nt":
        # Windows rename does not replace an existing destination.
        try:
            prepared.rename(target)
        except FileExistsError:
            raise ValueError("Mevcut klasörün üzerine yazılmaz.") from None
        return
    libc=ctypes.CDLL(None,use_errno=True)
    if sys.platform=="linux" and hasattr(libc,"renameat2"):
        rename=libc.renameat2
        rename.argtypes=[ctypes.c_int,ctypes.c_char_p,ctypes.c_int,ctypes.c_char_p,ctypes.c_uint]
        rename.restype=ctypes.c_int
        result=rename(-100,os.fsencode(prepared),-100,os.fsencode(target),1)
    elif sys.platform=="darwin" and hasattr(libc,"renamex_np"):
        rename=libc.renamex_np
        rename.argtypes=[ctypes.c_char_p,ctypes.c_char_p,ctypes.c_uint]
        rename.restype=ctypes.c_int
        result=rename(os.fsencode(prepared),os.fsencode(target),4)
    else:
        raise ValueError("Bu dosya sistemi, üzerine yazmadan yerel paket yayınlayamıyor.")
    if result!=0:
        problem=ctypes.get_errno()
        if problem in (errno.EEXIST,errno.ENOTEMPTY):
            raise ValueError("Mevcut klasörün üzerine yazılmaz.")
        raise OSError(problem,"İncelenen yerel paket taşınamadı.")


def write_review(review:Review,out:Path)->None:
    target=out.absolute()
    if target.exists() or target.is_symlink() or not target.parent.is_dir():
        raise ValueError("Üst klasör bulunmalı ve hedef dizin henüz oluşturulmamış olmalı.")
    with tempfile.TemporaryDirectory(prefix=".aura-kadro-inceleme-",dir=target.parent) as temp:
        prepared=Path(temp)/"kadro"
        prepared.mkdir(mode=0o700)
        for name,value in [(PROJECT_SOURCE,review.raw),(PROJECT_INDEX,review.index_raw),
                           *((batch.name,batch.raw) for batch in review.batches)]:
            with (prepared/name).open("xb") as writer:
                writer.write(value)
        validate_files(review,prepared)
        if target.exists() or target.is_symlink():
            raise ValueError("Mevcut klasörün üzerine yazılmaz.")
        _new_output(prepared,target)


def main()->None:
    parser=argparse.ArgumentParser(description="Özgün öykü kadrosunu ayrı yerel üretim onaylarına hazırla.")
    modes=parser.add_subparsers(dest="action",required=True)
    view=modes.add_parser("goster",help="Proje bütçesini, tam kadroyu ve kaynak onay izini göster.")
    view.add_argument("--plan",type=Path,required=True)
    package=modes.add_parser("paketle",help="Yalnız onaylanan planın inceleme paketlerini yaz.")
    package.add_argument("--plan",type=Path,required=True)
    package.add_argument("--onay",required=True)
    package.add_argument("--cikti",type=Path,required=True)
    verify=modes.add_parser("dogrula",help="Kaynak ve her paketin baytlarını yeniden doğrula.")
    verify.add_argument("--plan",type=Path,required=True)
    verify.add_argument("--onay",required=True)
    verify.add_argument("--paketler",type=Path,required=True)
    args=parser.parse_args()
    try:
        raw=regular(args.plan,REVIEW_SOURCE_BYTES)
        if args.action!="goster":
            check_approval(raw,args.onay)
        review=split(raw)
        if args.action=="paketle":
            write_review(review,args.cikti)
        elif args.action=="dogrula":
            validate_files(review,args.paketler)
        if args.action=="goster":
            print(f"Proje kaynak onay izi: {review.digest}")
            print(json.dumps(review.index,ensure_ascii=False,indent=2))
        else:
            print(f"{review.index['karakter_sayisi']} karakter · {len(review.batches)} doğrulanmış inceleme paketi.")
        print("3B üretim veya Godot birleştirmesi yapılmadı; her paket ayrı yerel üretim onayı ister.")
    except (OSError,ValueError,TypeError,KeyError,RecursionError,OverflowError) as error:
        parser.exit(1,f"Proje kadrosu hazırlanamadı: {error}\n")


if __name__=="__main__":
    main()
