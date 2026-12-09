"""Exact-byte authoring of original stylized story portraits."""
from __future__ import annotations

import hashlib
from pathlib import Path
from build_story_game_assets_blender import CAST_PACKAGE_BUDGET
from story_costume_plan import COLOR, ID, SHA, decode, linear

MAX_BYTES=16_384
FACES={"oval":"oval","koseli":"köşeli","ince":"ince"}
HAIR={"yana-taranmis":"yan","duz-kisa":"kısa","katli":"katlı"}
BROWS=("dogal","duz","kemerli")
FIELDS={"karakter","yuz","sac","kas","sac_rengi","iris_rengi"}
CRAFT_FIELDS={"sac_dokusu","sac_ayrimi","sac_hacmi"}
HAIR_TEXTURES={"duz","dalgali","kivircik"}
HAIR_PARTS={"orta","sol","sag"}
HAIR_VOLUMES={85,95,105,115,125}


def parse_portraits(raw, characters):
    if not 1<=len(raw)<=MAX_BYTES:
        raise ValueError("Portre planı boş veya 16 KiB sınırını aşıyor.")
    try:
        job=decode(raw)
    except ValueError as exc:
        raise ValueError(str(exc).replace("Kıyafet","Portre")) from None
    if type(job) is not dict or set(job)!={"surum","portreler"} or type(job["surum"]) is not int or job["surum"] not in (1,2):
        raise ValueError("Portre planı sürüm 1 veya 2 olmalı.")
    rows=job["portreler"]
    cast={r["id"] for r in characters}
    if type(rows) is not list or not 1<=len(rows)<=min(len(cast),CAST_PACKAGE_BUDGET):
        raise ValueError("Bu paketteki her özgün karakter için en çok bir portre düzenlenebilir.")
    seen=set()
    for part in rows:
        authored=job["surum"]==2
        if type(part) is not dict or set(part)!=(FIELDS|CRAFT_FIELDS if authored else FIELDS) or any(type(part[field]) is not str for field in FIELDS):
            raise ValueError("Her portre yalnız sürümündeki desteklenen alanları içerir.")
        if authored and (type(part["sac_dokusu"]) is not str or part["sac_dokusu"] not in HAIR_TEXTURES
                         or type(part["sac_ayrimi"]) is not str or part["sac_ayrimi"] not in HAIR_PARTS
                         or type(part["sac_hacmi"]) is not int or part["sac_hacmi"] not in HAIR_VOLUMES):
            raise ValueError("Saç dokusu düz/dalgalı/kıvırcık, ayrım orta/sol/sağ, hacim 85–125 (10 adımlı) olmalı.")
        who=part["karakter"]
        if not ID.fullmatch(who) or who not in cast or who in seen:
            raise ValueError("Her portre öyküde bulunan farklı bir karaktere ait olmalı.")
        seen.add(who)
        if part["yuz"] not in FACES or part["sac"] not in HAIR or part["kas"] not in BROWS:
            raise ValueError("Yüz, saç kesimi veya kaş biçimi desteklenmiyor.")
        if not all(COLOR.fullmatch(part[field]) for field in ("sac_rengi","iris_rengi")):
            raise ValueError("Saç ve iris renklerini #093A54 gibi altı haneli büyük harfli kodla belirt.")
        if sum(linear(part["iris_rengi"])[:3])>1.82:
            raise ValueError("İris için daha koyu bir renk seç; göz bebeği belirgin kalmalı.")
    return job


def read_portraits(path:Path, characters, *, approved_sha=None):
    if approved_sha is not None and (type(approved_sha) is not str or not SHA.fullmatch(approved_sha)):
        raise ValueError("Portre onay izi geçersiz.")
    with path.open("rb") as reader:
        raw=reader.read(MAX_BYTES+1)
    job=parse_portraits(raw,characters)
    sha=hashlib.sha256(raw).hexdigest()
    if approved_sha is not None and approved_sha!=sha:
        raise ValueError("Portre onay izi dosyayla eşleşmiyor. Son değişiklikleri tekrar incele.")
    return job,raw,sha
