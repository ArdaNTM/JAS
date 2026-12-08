"""Exact-byte authoring contract for original AURA story costumes."""
from __future__ import annotations

import hashlib
import json
import re

MAX_BYTES=12_288
SHA=re.compile(r"[0-9a-f]{64}\Z")
ID=re.compile(r"[a-z][a-z0-9-]{0,31}\Z")
COLOR=re.compile(r"#[0-9A-F]{6}\Z")
GARMENTS=("saha-ceketi","atolye-onlugu","gozlem-pelerini")
FINISH={"kanvas":(.82,.89),"kece":(.96,.96),"mumlu-kumas":(.56,.71)}
STITCHES=("yalin","cift-dikis","baklava")
FIELDS={"karakter","kiyafet","kumas","ana_renk","ayrinti_rengi","desen"}


def pairs(items):
    result={}
    for key,value in items:
        if key in result:
            raise ValueError("Kıyafet planında yinelenen alan var.")
        result[key]=value
    return result


def decode(raw):
    try:
        return json.loads(raw.decode("utf-8-sig"),object_pairs_hook=pairs,
                          parse_constant=lambda _: invalid())
    except (UnicodeError, RecursionError, json.JSONDecodeError):
        raise ValueError("Kıyafet planı geçerli UTF-8 JSON biçiminde olmalı.") from None


def invalid():
    raise ValueError("Kıyafet planında geçersiz sayı var.")


def srgb(code):
    return tuple(int(code[i:i+2],16) for i in (1,3,5))


def linear(code):
    def channel(component):
        value=component/255
        return value/12.92 if value<=.04045 else ((value+.055)/1.055)**2.4
    return tuple(channel(value) for value in srgb(code))+(1.,)


def parse_costume(raw, characters):
    if not 1<=len(raw)<=MAX_BYTES:
        raise ValueError("Kıyafet dosyası boş veya 12 KiB sınırını aşıyor.")
    plan=decode(raw)
    if type(plan) is not dict or set(plan)!={"surum","kiyafetler"} or type(plan["surum"]) is not int or plan["surum"]!=1:
        raise ValueError("Kıyafet planı sürüm 1 olmalı ve desteklenen alanları içermeli.")
    rows=plan["kiyafetler"]
    if type(rows) is not list or not 1<=len(rows)<=10:
        raise ValueError("Bir planda 1–10 karakter kıyafeti düzenlenebilir.")
    ids={row["id"] for row in characters}
    seen=set()
    for part in rows:
        if type(part) is not dict or set(part)!=FIELDS or any(type(value) is not str for value in part.values()):
            raise ValueError("Her kıyafetin altı desteklenen metin alanı olmalı.")
        character=part["karakter"]
        if not ID.fullmatch(character) or character not in ids or character in seen:
            raise ValueError("Her kıyafet öyküde bulunan farklı bir karaktere ait olmalı.")
        seen.add(character)
        if part["kiyafet"] not in GARMENTS or part["kumas"] not in FINISH or part["desen"] not in STITCHES:
            raise ValueError("Kıyafet biçimi, kumaş veya dikiş deseni desteklenmiyor.")
        base,accent=part["ana_renk"],part["ayrinti_rengi"]
        if not COLOR.fullmatch(base) or not COLOR.fullmatch(accent):
            raise ValueError("Renkleri #093A54 gibi altı haneli büyük harfli kodla belirt.")
        if sum(abs(a-b) for a,b in zip(srgb(base),srgb(accent),strict=True))<72 and part["desen"]!="yalin":
            raise ValueError("Görünür bir dikiş için ana ve ayrıntı renklerini birbirinden ayır.")
    return plan


def read_costume(path, characters, *, approved_sha=None):
    if approved_sha is not None and (type(approved_sha) is not str or not SHA.fullmatch(approved_sha)):
        raise ValueError("Kıyafet onay izi geçersiz.")
    with path.open("rb") as reader:
        raw=reader.read(MAX_BYTES+1)
    job=parse_costume(raw,characters)
    sha=hashlib.sha256(raw).hexdigest()
    if approved_sha is not None and sha!=approved_sha:
        raise ValueError("Kıyafet onay izi dosyayla eşleşmiyor. Son değişiklikleri tekrar incele.")
    return job,raw,sha
