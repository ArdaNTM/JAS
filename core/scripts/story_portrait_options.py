"""Review-only portrait renderer selections bound to two previously approved files."""
from __future__ import annotations

import hashlib
from pathlib import Path

from story_costume_plan import ID, SHA, decode

MAX_BYTES = 8192
SELECTIONS_V1 = ("ayrintili_iris", "yatay_bakis", "kas_mimigi")
SELECTIONS_V2 = (*SELECTIONS_V1, "goz_ifadesi")
RECEIPT_VERSIONS = {1: SELECTIONS_V1, 2: SELECTIONS_V2}
BINDINGS = {"surum", "oyku_sha256", "portre_sha256"}


def read_portrait_options(path: Path, portrait: dict, *, story_sha: str,
                          portrait_sha: str, approved_sha: str | None = None):
    with path.open("rb") as reader:
        raw = reader.read(MAX_BYTES + 1)
    if not 1 <= len(raw) <= MAX_BYTES:
        raise ValueError("Portre seçenekleri boş veya 8 KiB sınırını aşıyor.")
    actual = hashlib.sha256(raw).hexdigest()
    if approved_sha is not None and (type(approved_sha) is not str or not SHA.fullmatch(approved_sha) or approved_sha != actual):
        raise ValueError("Portre seçenekleri onay izi dosyayla eşleşmiyor.")
    try:
        job = decode(raw)
    except ValueError as exc:
        raise ValueError(str(exc).replace("Kıyafet", "Portre seçenekleri")) from None
    version = job.get("surum") if type(job) is dict else None
    if type(version) is not int or version not in RECEIPT_VERSIONS:
        raise ValueError("Portre seçeneklerinde Sürüm 1 veya Sürüm 2 kullan.")
    groups = RECEIPT_VERSIONS[version]
    if set(job) != BINDINGS.union(groups):
        raise ValueError("Portre seçenekleri yalnız desteklenen Sürüm 1 veya Sürüm 2 alanlarını içermeli.")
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
        ordered[key] = tuple(row["karakter"] for row in portrait["portreler"] if row["karakter"] in ids)
    if not any(ordered.values()):
        raise ValueError("Portre seçeneklerinde en az bir karakter seç.")
    if version == 2 and not ordered["goz_ifadesi"]:
        raise ValueError("Sürüm 2 seçeneklerinde göz açıklığı için en az bir karakter seç.")
    if ordered["ayrintili_iris"] and portrait["surum"] != 2:
        raise ValueError("Ayrıntılı iris seçimleri Sürüm 2 portre planı gerektirir.")
    return {"surum": version, "oyku_sha256": story_sha, "portre_sha256": portrait_sha, **ordered}, actual
