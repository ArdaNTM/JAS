"""Review-only portrait renderer selections bound to two previously approved files."""
from __future__ import annotations

import hashlib
from pathlib import Path

from story_costume_plan import ID, SHA, decode

MAX_BYTES = 4096
KEYS = ("ayrintili_iris", "yatay_bakis", "kas_mimigi")
FIELDS = {"surum", "oyku_sha256", "portre_sha256", *KEYS}


def read_portrait_options(path: Path, portrait: dict, *, story_sha: str,
                          portrait_sha: str, approved_sha: str | None = None):
    with path.open("rb") as reader:
        raw = reader.read(MAX_BYTES + 1)
    if not 1 <= len(raw) <= MAX_BYTES:
        raise ValueError("Portre seçenekleri boş veya 4 KiB sınırını aşıyor.")
    actual = hashlib.sha256(raw).hexdigest()
    if approved_sha is not None and (type(approved_sha) is not str or not SHA.fullmatch(approved_sha) or approved_sha != actual):
        raise ValueError("Portre seçenekleri onay izi dosyayla eşleşmiyor.")
    try:
        job = decode(raw)
    except ValueError as exc:
        raise ValueError(str(exc).replace("Kıyafet", "Portre seçenekleri")) from None
    if type(job) is not dict or set(job) != FIELDS or type(job["surum"]) is not int or job["surum"] != 1:
        raise ValueError("Portre seçenekleri yalnız desteklenen Sürüm 1 alanlarını içermeli.")
    for key, expected in (("oyku_sha256", story_sha), ("portre_sha256", portrait_sha)):
        if type(job[key]) is not str or not SHA.fullmatch(job[key]) or job[key] != expected:
            raise ValueError("Portre seçenekleri başka bir öyküye veya portre planına ait.")
    authored = {row["karakter"] for row in portrait["portreler"]}
    ordered = {}
    for key in KEYS:
        ids = job[key]
        if (type(ids) is not list or len(ids) > 10
                or any(type(actor) is not str or not ID.fullmatch(actor) or actor not in authored for actor in ids)
                or len(set(ids)) != len(ids)):
            raise ValueError("Portre seçeneklerinde her gruba bu planda düzenlenmiş farklı karakterler girilmeli.")
        ordered[key] = tuple(row["karakter"] for row in portrait["portreler"] if row["karakter"] in ids)
    if not any(ordered.values()):
        raise ValueError("Portre seçeneklerinde en az bir karakter seç.")
    if ordered["ayrintili_iris"] and portrait["surum"] != 2:
        raise ValueError("Ayrıntılı iris seçimleri Sürüm 2 portre planı gerektirir.")
    return {"surum": 1, "oyku_sha256": story_sha, "portre_sha256": portrait_sha, **ordered}, actual
