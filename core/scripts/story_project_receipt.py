"""Portable integrity proof for an original, still-unedited Godot studio export.

Receipt validation is offline, asks for the exact saved receipt digest, reads
only the closed generated file set, and never opens Godot or project scripts.
"""
from __future__ import annotations

import hashlib
import hmac
import os
from pathlib import Path, PurePosixPath
import re
import stat

from story_cast_project import encode, regular, sha
from story_godot_export import decode

RECEIPT_NAME = "aura-proje-dosyalari.json"
PROVENANCE_NAME = "aura-proje-aktarim-kaynagi.json"
MAX_RECEIPT = 600_000
MAX_ASSET = 24_000_000
MAX_TOTAL = 250_000_000
DIGEST = re.compile(r"[0-9a-f]{64}\Z")
ACTOR = re.compile(r"[a-z][a-z0-9-]{0,31}\Z")
SCENE = re.compile(r"p[0-9]{4}-[a-z][a-z0-9-]{0,31}\Z")
EXTRA_SUPPORT = (("quest_passages.gd",),
    ("quest_passages.gd","portrait_light_study.gd","portrait_studio_controls.gd"))
SUPPORT = (
    "project.godot", "review.tscn", "review.gd", "portrait_review.gd",
    "staging.gd", "practical_lights.gd", "workbench.gd", "wall_rack.gd",
    "quest_route.gd", "quest_route_review.gd", "quest_actor.gd",
    "aura-story.json", "godot-aktarim.json", PROVENANCE_NAME,
)


def _mapping(value: object, label: str) -> dict:
    if type(value) is not dict:
        raise ValueError(f"{label} JSON nesnesi değil.")
    return value


def _rows(value: object, label: str) -> list:
    if type(value) is not list or not value:
        raise ValueError(f"{label} beklenen dolu liste değil.")
    return value


def _digest(value: object) -> str:
    if type(value) is not str or DIGEST.fullmatch(value) is None:
        raise ValueError("Godot teslim izlerinden biri geçersiz.")
    return value


def _safe_asset(root: Path, relative: str) -> Path:
    path = root
    for part in PurePosixPath(relative).parts:
        path /= part
        try:
            if path.is_symlink() or (hasattr(path,"is_junction") and path.is_junction()):
                raise ValueError("Makbuzdaki dosya bağımsız, normal bir dosya olmalı.")
        except OSError as error:
            raise ValueError("Makbuzdaki dosya yolu incelenemedi.") from error
    return path


def _hash_file(path: Path) -> tuple[str,int]:
    before=path.lstat()
    if not stat.S_ISREG(before.st_mode) or not 1<=before.st_size<=MAX_ASSET:
        raise ValueError("Teslimdeki dosya normal bir dosya değil veya boyut sınırını aştı.")
    flags=os.O_RDONLY|getattr(os,"O_BINARY",0)|getattr(os,"O_NOFOLLOW",0)|getattr(os,"O_NONBLOCK",0)
    with os.fdopen(os.open(path,flags),"rb") as stream:
        opened=os.fstat(stream.fileno())
        if not stat.S_ISREG(opened.st_mode) or _identity(before)!=_identity(opened):
            raise ValueError("Teslimdeki dosya açılmadan önce değişti.")
        digest=hashlib.sha256()
        total=0
        while piece:=stream.read(1_048_576):
            total+=len(piece)
            if total>before.st_size:
                raise ValueError("Teslimdeki dosya incelenirken değişti.")
            digest.update(piece)
        if total!=before.st_size or _identity(before)!=_identity(os.fstat(stream.fileno())):
            raise ValueError("Teslimdeki dosya incelenirken değişti.")
    return digest.hexdigest(),total


def _identity(status: os.stat_result) -> tuple[int,int,int,int,int]:
    return status.st_dev,status.st_ino,status.st_size,status.st_mtime_ns,status.st_ctime_ns


def _ids(rows:list,key:str,pattern:re.Pattern) -> list[str]:
    result=[]
    found=set()
    for entry in rows:
        identity=_mapping(entry,"Godot varlığı").get(key)
        if type(identity) is not str or not pattern.fullmatch(identity) or identity in found:
            raise ValueError("Yinelenen veya desteklenmeyen Godot varlık kimliği.")
        found.add(identity)
        result.append(identity)
    return result


def _flatten_digest(provenance: dict, key: str) -> list[str]:
    order=[]
    selected=_rows(provenance.get("paketler"),"Proje paketleri")
    for pos,value in enumerate(selected,start=1):
        batch=_mapping(value,"Üretim paketi")
        if type(batch.get("sira")) is not int or batch.get("sira")!=pos:
            raise ValueError("Üretim paketi sırası değişti.")
        _digest(batch.get("plan_sha256"))
        _digest(batch.get("paket_sha256"))
        order.extend(_rows(batch.get(key),"Üretim paketi varlıkları"))
    return order


def inventory(root: Path) -> dict:
    if not root.is_dir() or root.is_symlink() or (hasattr(root,"is_junction") and root.is_junction()):
        raise ValueError("Teslim doğrulaması doğrudan yerel Godot klasörü ister.")
    metadata=_mapping(decode(regular(_safe_asset(root,"aura-story.json"),MAX_RECEIPT)),"Proje bildirimi")
    provenance=_mapping(decode(regular(_safe_asset(root,PROVENANCE_NAME),MAX_RECEIPT)),"Üretim dayanağı")
    if (provenance.get("surum") != 1 or provenance.get("profil") != "yerel-kadro-birlesik-inceleme-1"
        or provenance.get("sahneler_ayri") is not True):
        raise ValueError("Ayrı makbuzlu yerel proje dayanakları eksik.")
    provenance_sha=sha(encode(provenance))
    if not hmac.compare_digest(_digest(metadata.get("manifest_sha256")),provenance_sha):
        raise ValueError("Godot bildirimi aynı onaylı proje dayanağına ait değil.")
    actors=_ids(_rows(metadata.get("characters"),"Karakterler"),"id",ACTOR)
    variants=_ids(_rows(metadata.get("locations"),"Mekân dilimleri"),"scene_id",SCENE)
    if actors!=_flatten_digest(provenance,"karakterler") or variants!=_flatten_digest(provenance,"sahneler"):
        raise ValueError("Godot sahnelerinin sırası veya kimliği onaylı kadrodan farklı.")
    extras=metadata.get("portable_tools",[])
    if type(extras) is not list or (("portable_tools" in metadata) and tuple(extras) not in EXTRA_SUPPORT):
        raise ValueError("Godot inceleme araçları tanınan teslim kümesiyle eşleşmiyor.")
    # Older saved receipts remain valid, but merely deleting the metadata tag
    # cannot suppress known shipped assets from verification.
    added=set(extras)
    for group in EXTRA_SUPPORT:
        for name in group:
            item=_safe_asset(root,name)
            if (item.exists() or item.is_symlink()) and name not in added:
                raise ValueError("Yeni Godot inceleme dosyası makbuzdan çıkarılamaz.")
    files:dict[str,dict]={}
    names=[*SUPPORT,*extras,*(f"karakterler/{x}.tscn" for x in actors),*(f"mekanlar/{x}.tscn" for x in variants)]
    total=0
    for name in sorted(names):
        digest,size=_hash_file(_safe_asset(root,name))
        total+=size
        if total>MAX_TOTAL:
            raise ValueError("Godot teslim bütünlüğü için dosya bütçesi aşıldı.")
        files[name]={"sha256":digest,"bayt":size}
    version=2 if extras else 1
    record={
        "surum":version, "profil":f"yerel-godot-teslim-{version}", "proje_sha256":_digest(provenance.get("proje_sha256")),
        "dizin_sha256":_digest(provenance.get("dizin_sha256")), "kaynak_kaydi_sha256":provenance_sha,
        "karakter_sayisi":len(actors),"sahne_sayisi":len(variants),"dosyalar":files,
    }
    if extras:record["ek_kaynaklar"]=extras
    return record


def write_project_receipt(root:Path)->str:
    proof=encode(inventory(root))
    if len(proof)>MAX_RECEIPT:
        raise ValueError("Teslim makbuzu dosya bütçesi aşıldı.")
    with (root/RECEIPT_NAME).open("xb") as writer:
        writer.write(proof)
    return sha(proof)


def verify_project_receipt(root:Path,approved:str)->dict:
    if not root.is_dir() or root.is_symlink() or (hasattr(root,"is_junction") and root.is_junction()):
        raise ValueError("Teslim doğrulaması doğrudan yerel Godot klasörü ister.")
    raw=regular(_safe_asset(root,RECEIPT_NAME),MAX_RECEIPT)
    if not hmac.compare_digest(_digest(approved),sha(raw)):
        raise ValueError("Teslim makbuzu onaylanan iz ile eşleşmiyor.")
    expected=inventory(root)
    if encode(expected)!=raw:
        raise ValueError("Godot projesindeki dosyalar seçilen orijinal makbuzla artık eşleşmiyor.")
    return expected
