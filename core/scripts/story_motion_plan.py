"""Reviewed numeric bone poses for a single existing story character."""
from __future__ import annotations

import hashlib
import json
import math
import re

MAX_BYTES=16384
CLIPS=("Selamlama","Bekleme","Adım")
ID=re.compile(r"[a-z][a-z0-9-]{0,31}\Z")
SHA=re.compile(r"[a-f0-9]{64}\Z")
RANGES={"kok":(29,40,29),"govde":(45,50,45),"boyun":(32,43,32),"bas":(45,62,43)}
for side in ("R","L"):
    RANGES.update({
        f"ustKol.{side}":(150,105,155),f"onKol.{side}":(145,60,145),f"el.{side}":(78,66,74),
        f"ustBacak.{side}":(112,60,86),f"altBacak.{side}":(145,27,42),f"ayak.{side}":(68,39,44),
    })


def pairs(items):
    node={}
    for key,value in items:
        if key in node:
            raise ValueError("Hareket planında yinelenen alan var.")
        node[key]=value
    return node


def shape(value,keys):
    if type(value) is not dict or set(value)!=keys:
        raise ValueError("Hareket planı alanları: "+", ".join(sorted(keys)))


def angle(value,bound):
    if type(value) not in (int,float) or not -bound <= value <= bound or not math.isfinite(value):
        raise ValueError("Eklem açısı izin verilen derece aralığını aşıyor.")
    return float(value)


def parse_motion(raw, characters):
    if not 1<=len(raw)<=MAX_BYTES:
        raise ValueError("Hareket planı boş veya 16 KiB sınırını aşıyor.")
    try:
        job=json.loads(raw.decode("utf-8-sig"),object_pairs_hook=pairs)
    except (UnicodeError,RecursionError):
        raise ValueError("Hareket planı UTF-8 JSON biçiminde olmalı.") from None
    shape(job,{"karakter","klip","kareler"})
    target=job["karakter"]
    if type(target) is not str or not ID.fullmatch(target) or not any(c["id"]==target for c in characters):
        raise ValueError("Öyküde bulunan karakter kimliğini belirt.")
    clip=job["klip"]
    if type(clip) is not str or clip not in CLIPS:
        raise ValueError("Klip Selamlama, Bekleme veya Adım olmalı.")
    frames=job["kareler"]
    if type(frames) is not list or not 3<=len(frames)<=12:
        raise ValueError("Hareket için 3–12 ana kare gerekli.")
    keys=None
    positions=[]
    last=0
    has_motion=False
    for i,frame in enumerate(frames):
        shape(frame,{"kare","kemikler"})
        tick=frame["kare"]
        if type(tick) is not int or (i==0 and tick!=1) or not last<tick<=144:
            raise ValueError("Kareler 1 ile başlayıp 144'e kadar artan tam sayılar olmalı.")
        bones=frame["kemikler"]
        if type(bones) is not dict or not 1<=len(bones)<=len(RANGES) or not set(bones)<=RANGES.keys():
            raise ValueError("Bir veya daha fazla desteklenen gövde/uzuv kemiğini belirt.")
        if keys is None:
            keys=set(bones)
        if set(bones)!=keys:
            raise ValueError("Her kare aynı kemikleri içermeli.")
        checked={}
        for bone,values in bones.items():
            if type(values) is not list or len(values)!=3:
                raise ValueError("Her kemik için X, Y, Z açılarını derece olarak yaz.")
            checked[bone]=[angle(value,bound) for value,bound in zip(values,RANGES[bone],strict=True)]
        moving=any(abs(a)>1e-6 for values in checked.values() for a in values)
        if moving and i in {0,len(frames)-1}:
            raise ValueError("Döngü için ilk ve son ana kare nötr (0, 0, 0) olmalı.")
        has_motion=has_motion or moving
        positions.append({"kare":tick,"kemikler":checked})
        last=tick
    if not has_motion:
        raise ValueError("Ana kareler görünür bir hareket içermiyor.")
    return {"karakter":target,"klip":clip,"kareler":positions}


def read_motion(path, characters, *, approved_sha=None):
    if approved_sha is not None and (type(approved_sha) is not str or not SHA.fullmatch(approved_sha)):
        raise ValueError("Hareket onay izi geçersiz.")
    with path.open("rb") as reader:
        raw=reader.read(MAX_BYTES+1)
    movement=parse_motion(raw,characters)
    sha=hashlib.sha256(raw).hexdigest()
    if approved_sha is not None and approved_sha!=sha:
        raise ValueError("Hareket onay izi dosyayla eşleşmiyor. Son değişiklikleri gösterip tekrar onayla.")
    return movement,raw,sha


def action_data(motion):
    frames=motion["kareler"]
    return (tuple(f["kare"] for f in frames),
            {bone:tuple(tuple(f["kemikler"][bone]) for f in frames) for bone in frames[0]["kemikler"]})
