"""Exact-byte authoring of original stylized story portraits."""
from __future__ import annotations

import hashlib
from pathlib import Path
from story_costume_plan import COLOR, ID, SHA, decode, linear

MAX_BYTES=8192
FACES={"oval":"oval","koseli":"köşeli","ince":"ince"}
HAIR={"yana-taranmis":"yan","duz-kisa":"kısa","katli":"katlı"}
BROWS=("dogal","duz","kemerli")
FIELDS={"karakter","yuz","sac","kas","sac_rengi","iris_rengi"}


def parse_portraits(raw, characters):
    if not 1<=len(raw)<=MAX_BYTES:
        raise ValueError("Portre planı boş veya 8 KiB sınırını aşıyor.")
    try:
        job=decode(raw)
    except ValueError as exc:
        raise ValueError(str(exc).replace("Kıyafet","Portre")) from None
    if type(job) is not dict or set(job)!={"surum","portreler"} or type(job["surum"]) is not int or job["surum"]!=1:
        raise ValueError("Yalnız sürüm 1 portre planı desteklenir.")
    rows=job["portreler"]
    if type(rows) is not list or not 1<=len(rows)<=10:
        raise ValueError("1–10 özgün karakter portresi düzenlenebilir.")
    cast={r["id"] for r in characters}
    seen=set()
    for part in rows:
        if type(part) is not dict or set(part)!=FIELDS or any(type(value) is not str for value in part.values()):
            raise ValueError("Her portrede yalnız desteklenen altı metin alanı olabilir.")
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
