"""Exact, local, hand-authored Turkish stylized speech mouth pose timeline."""
from __future__ import annotations

import hashlib
from pathlib import Path

from story_costume_plan import SHA, decode

MAX_BYTES=8192
FPS=24
CLIP_NAME="Diyalog"
REST="dinlen"
POSES={"a":"A · Açık","e":"E · Geniş","i":"İ · Dar","o":"O · Yuvarlak","u":"U · Büzük","m":"M · Dudak kapanışı"}
PARTS=("lip-upper","lip-lower","lip-seam")
LABELS={REST:"Dinlenme",**POSES}


def need(condition,message):
    if not condition:raise ValueError(message)


def parse_dialogue(raw,characters):
    need(1<=len(raw)<=MAX_BYTES,"Diyalog planı boş veya 8 KiB sınırını aşıyor.")
    try:
        job=decode(raw)
    except ValueError as exc:
        raise ValueError(str(exc).replace("Kıyafet","Diyalog")) from None
    need(type(job) is dict and set(job)=={"surum","karakter","kareler"} and type(job["surum"]) is int and job["surum"]==1,
         "Diyalog planı yalnız sürüm, karakter ve kareleri içerir.")
    actor=job["karakter"]
    need(type(actor) is str and actor in {row["id"] for row in characters},"Diyalog için öyküdeki karakteri seç.")
    rows=job["kareler"]
    need(type(rows) is list and 4<=len(rows)<=48,"4–48 ağız anahtarı tanımla.")
    previous=0
    used=set()
    for row in rows:
        need(type(row) is dict and set(row)=={"kare","agiz"},"Ağız anahtarı yalnız kare ve biçim alır.")
        frame,pose=row["kare"],row["agiz"]
        need(type(frame) is int and previous<frame<=241,"Kareler 1–241 arasında artan tam sayılar olmalı.")
        need(type(pose) is str and pose in LABELS,"Ağız biçimi: dinlen, a, e, i, o, u veya m.")
        previous=frame
        used.add(pose)
    need(rows[0]=={"kare":1,"agiz":REST} and rows[-1]["agiz"]==REST and rows[-1]["kare"]>=13 and len(used)>=3,
         "İlk ve son anahtar dinlenme olmalı; en az iki farklı konuşma biçimi ve 13 kare gerekli.")
    return job


def read_dialogue(path:Path,characters,*,approved_sha=None):
    if approved_sha is not None:
        need(type(approved_sha) is str and SHA.fullmatch(approved_sha),"Diyalog onay izi geçersiz.")
    with path.open("rb") as stream: raw=stream.read(MAX_BYTES+1)
    job=parse_dialogue(raw,characters)
    sha=hashlib.sha256(raw).hexdigest()
    if approved_sha is not None:need(sha==approved_sha,"Diyalog onay izi dosyayla eşleşmiyor.")
    return job,raw,sha
