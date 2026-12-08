"""Reviewable bounded planting data used by the local story art compiler."""
from __future__ import annotations

import hashlib
import json
import math
import re

MAX_BYTES = 8192
ID = re.compile(r"[a-z][a-z0-9-]{0,31}\Z")
SPECIES = ("koku-otu", "al-yaprak")
BEDS = ("sol", "sag")
ROOT_FIELDS = {"mekan", "sulama_yolu", "bitkiler"}
PLANT_FIELDS = {"id", "yatak", "tur", "x_cm", "y_cm", "boy_cm"}


def distinct_pairs(pairs):
    out = {}
    for key, value in pairs:
        if key in out:
            raise ValueError("Bahçe planında yinelenen alan var.")
        out[key] = value
    return out


def fields(obj, names):
    if type(obj) is not dict or set(obj) != names:
        raise ValueError(f"Bahçe alanları şunlar olmalı: {', '.join(sorted(names))}.")


def ident(value):
    if type(value) is not str or not ID.fullmatch(value):
        raise ValueError("Bahçe kimliğinde küçük Latin harfi, sayı ve kısa çizgi kullan.")
    return value


def bounded(value, lo, hi):
    if type(value) not in (int,float) or not lo <= value <= hi or not math.isfinite(value):
        raise ValueError(f"Bahçe ölçüsü {lo}–{hi} cm aralığında olmalı.")
    return float(value)


def parse_garden(raw, locations):
    if not 1 <= len(raw) <= MAX_BYTES:
        raise ValueError("Bahçe planı boş veya 8 KiB sınırını aşıyor.")
    try:
        body=json.loads(raw.decode("utf-8-sig"), object_pairs_hook=distinct_pairs)
    except (UnicodeError, RecursionError):
        raise ValueError("Bahçe planı UTF-8 JSON biçiminde olmalı.") from None
    fields(body,ROOT_FIELDS)
    dest=ident(body["mekan"])
    if not any(loc["id"]==dest and loc["kind"]=="roof" for loc in locations):
        raise ValueError("Bahçe planında öyküde tanımlanmış bir çatı kimliği kullan.")
    if type(body["sulama_yolu"]) is not bool:
        raise ValueError("Sulama yolu true veya false olmalı.")
    rows=body["bitkiler"]
    if type(rows) is not list or not 1 <= len(rows) <= 12:
        raise ValueError("Bahçe planı 1–12 bitki içermeli.")
    result=[]
    seen=set()
    for row in rows:
        fields(row,PLANT_FIELDS)
        key=ident(row["id"])
        bed=row["yatak"]
        species=row["tur"]
        if key in seen or type(bed) is not str or bed not in BEDS or type(species) is not str or species not in SPECIES:
            raise ValueError("Bitki kimliği benzersiz olmalı; yatak ve tür desteklenmeli.")
        seen.add(key)
        coords=(bounded(row["x_cm"],-64,64),bounded(row["y_cm"],20,60))
        if any(other["yatak"]==bed and math.dist(coords,(other["x_cm"],other["y_cm"]))<24 for other in result):
            raise ValueError("Aynı yataktaki bitki kökleri arasında en az 24 cm olmalı.")
        result.append({"id":key,"yatak":bed,"tur":species,"x_cm":coords[0],"y_cm":coords[1],
                       "boy_cm":bounded(row["boy_cm"],16,54)})
    return {"mekan":dest,"sulama_yolu":body["sulama_yolu"],"bitkiler":result}


def read_garden(path, locations, *, approved_sha=None):
    with path.open("rb") as reader:
        raw=reader.read(MAX_BYTES+1)
    garden=parse_garden(raw,locations)
    sha=hashlib.sha256(raw).hexdigest()
    if approved_sha is not None and approved_sha!=sha:
        raise ValueError("Bahçe onay izi dosyayla eşleşmiyor. Son değişiklikleri gösterip tekrar onayla.")
    return garden,raw,sha
