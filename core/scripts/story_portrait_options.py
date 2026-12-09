"""Review-only portrait renderer selections bound to two previously approved files."""
from __future__ import annotations

import hashlib
import hmac
import stat
from pathlib import Path

from story_costume_plan import ID, SHA, decode

MAX_BYTES = 8192
SELECTIONS_V1 = ("ayrintili_iris", "yatay_bakis", "kas_mimigi")
SELECTIONS_V2 = (*SELECTIONS_V1, "goz_ifadesi")
SELECTIONS_V3 = (*SELECTIONS_V2, "yuz_isciligi")
RECEIPT_VERSIONS = {1: SELECTIONS_V1, 2: SELECTIONS_V2, 3: SELECTIONS_V3}
FACE_REVIEW_RECORD = "local_face_craft_review"
FACE_OPTIONS_SOURCE = "portre-yuz-secimleri-onayli.json"
FACE_PORTRAIT_SOURCE = "portre-yuz-kaynagi-onayli.json"
BINDINGS = {"surum", "oyku_sha256", "portre_sha256"}


def parse_portrait_options(raw: bytes, portrait: dict, *, story_sha: str,
                           portrait_sha: str, approved_sha: str | None = None):
    if not 1 <= len(raw) <= MAX_BYTES:
        raise ValueError("Portre seçenekleri boş veya 8 KiB sınırını aşıyor.")
    actual = hashlib.sha256(raw).hexdigest()
    if approved_sha is not None and (type(approved_sha) is not str or not SHA.fullmatch(approved_sha) or not hmac.compare_digest(approved_sha,actual)):
        raise ValueError("Portre seçenekleri onay izi dosyayla eşleşmiyor.")
    try:
        job = decode(raw)
    except ValueError as exc:
        raise ValueError(str(exc).replace("Kıyafet", "Portre seçenekleri")) from None
    version = job.get("surum") if type(job) is dict else None
    if type(version) is not int or version not in RECEIPT_VERSIONS:
        raise ValueError("Portre seçeneklerinde Sürüm 1 veya Sürüm 2 ya da Sürüm 3 kullan.")
    groups = RECEIPT_VERSIONS[version]
    if set(job) != BINDINGS.union(groups):
        raise ValueError("Portre seçenekleri yalnız Sürüm 1 veya Sürüm 2 alanlarını ya da tam Sürüm 3 alanlarını içermeli.")
    for key, expected in (("oyku_sha256", story_sha), ("portre_sha256", portrait_sha)):
        if type(job[key]) is not str or not SHA.fullmatch(job[key]) or job[key] != expected:
            raise ValueError("Portre seçenekleri başka bir öyküye veya portre planına ait.")
    authored = {row["karakter"] for row in portrait["portreler"]}
    ordered = {}
    for key in groups:
        ids = job[key]
        if (type(ids) is not list or len(ids) > len(authored)
                or any(type(actor) is not str or not ID.fullmatch(actor) or actor not in authored for actor in ids)
                or len(set(ids)) != len(ids)):
            raise ValueError("Portre seçeneklerinde her gruba bu planda düzenlenmiş farklı karakterler girilmeli.")
        ordered[key] = (tuple(ids) if key=="yuz_isciligi" else
                        tuple(row["karakter"] for row in portrait["portreler"] if row["karakter"] in ids))
    if not any(ordered.values()):
        raise ValueError("Portre seçeneklerinde en az bir karakter seç.")
    if version == 2 and not ordered["goz_ifadesi"]:
        raise ValueError("Sürüm 2 seçeneklerinde göz açıklığı için en az bir karakter seç.")
    if version==3:
        if not ordered["yuz_isciligi"] or portrait["surum"]!=2:
            raise ValueError("Sürüm 3 yalnız onaylı v2 portrelerden seçilen en az bir yüz işçiliği ister.")
        from story_character_face_craft import selected_faces
        selected_faces(ordered["yuz_isciligi"],{row["karakter"]:row for row in portrait["portreler"]})
    if ordered["ayrintili_iris"] and portrait["surum"] != 2:
        raise ValueError("Ayrıntılı iris seçimleri Sürüm 2 portre planı gerektirir.")
    return {"surum": version, "oyku_sha256": story_sha, "portre_sha256": portrait_sha, **ordered}, actual


def read_portrait_options_source(path: Path, portrait: dict, *, story_sha: str,
                                 portrait_sha: str, approved_sha: str | None = None):
    if not stat.S_ISREG(path.lstat().st_mode):
        raise ValueError("Portre seçenekleri normal, yerel bir dosya olmalı.")
    with path.open("rb") as reader:
        raw=reader.read(MAX_BYTES+1)
    job,actual=parse_portrait_options(raw,portrait,story_sha=story_sha,portrait_sha=portrait_sha,approved_sha=approved_sha)
    return job,raw,actual


def read_portrait_options(path: Path, portrait: dict, *, story_sha: str,
                          portrait_sha: str, approved_sha: str | None = None):
    job,_,actual=read_portrait_options_source(path,portrait,story_sha=story_sha,
                                              portrait_sha=portrait_sha,approved_sha=approved_sha)
    return job,actual


def face_review_record(options: dict, sha: str) -> dict:
    if options["surum"]!=3:
        raise ValueError("Yüz işçiliği makbuzu Sürüm 3 olmalı.")
    return {"surum":3,"secenek_sha256":sha,"portre_sha256":options["portre_sha256"],
            "yuz_isciligi":list(options["yuz_isciligi"])}


def check_face_review(meta: dict, options_raw: bytes, portrait_raw: bytes) -> dict:
    """Bind the final manifest to the exact approved compound selection before GLB opens."""
    from story_character_face_craft import PROFILE
    from story_portrait_plan import parse_portraits

    record=meta.get(FACE_REVIEW_RECORD)
    if type(record) is not dict or set(record)!={"surum","secenek_sha256","portre_sha256","yuz_isciligi"}:
        raise ValueError("Yüz işçiliği teslim makbuzu eksik veya geçersiz.")
    portrait_sha=hashlib.sha256(portrait_raw).hexdigest()
    if portrait_sha!=record["portre_sha256"]:
        raise ValueError("Yüz işçiliği için onaylı portre dosyası değişmiş.")
    portrait=parse_portraits(portrait_raw,meta["characters"])
    options,actual=parse_portrait_options(options_raw,portrait,story_sha=meta.get("brief_sha256"),
        portrait_sha=portrait_sha,approved_sha=record["secenek_sha256"])
    if face_review_record(options,actual)!=record:
        raise ValueError("Yüz işçiliği sırası ayrı onaylı seçeneklerle eşleşmiyor.")
    expected_plans={row["karakter"]:{"sha256":portrait_sha,"plan":row} for row in portrait["portreler"]}
    fields={"ayrintili_iris":"local_iris_detail","yatay_bakis":"local_eye_gaze",
            "kas_mimigi":"local_brow_expression","goz_ifadesi":"local_lid_expression",
            "yuz_isciligi":"local_face_craft"}
    if {r["id"]:r["local_portrait_plan"] for r in meta["characters"] if "local_portrait_plan" in r}!=expected_plans:
        raise ValueError("Yerel portreler tam onaylı portre dosyasıyla eşleşmiyor.")
    for option,field in fields.items():
        declared=[r for r in meta["characters"] if field in r]
        if (len(declared)!=len(options[option]) or {r["id"] for r in declared}!=set(options[option])
            or (option=="yuz_isciligi" and any(r[field]!=PROFILE for r in declared))):
            raise ValueError("Üretilen yüz ve portre seçimleri tam ayrı onaylı listeyle eşleşmiyor.")
    return record
