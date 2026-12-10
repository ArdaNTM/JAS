"""Offline material correction for the exact, already reviewed fictional actor.

The two texture atlases are fully opaque. Sorting these two surfaces as
transparent caused geometry to show through the boots and cloth. This never
executes the file and never installs a change into a Blender source or AURA.
"""
from __future__ import annotations

import argparse
from copy import deepcopy
from dataclasses import dataclass
import os
from pathlib import Path
import struct
import tempfile

from derive_story_actor_opaque_skin import (
    AFTER as SOURCE_SHA, FILE, LENGTH, ROLE, _at, _atlas_payload, _color_texture, _compile, opaque_pixel_count,
)
from story_actor_hair_revision_evidence import _decoded
from story_actor_recipe_preflight import ACTOR, digest, directory, encode, equal_hash, linked_scene, need, open_regular
from story_actor_recipe_review_handoff import BROWSER_LEAF, pinned_json
from story_godot_export import StoryExportError

SOURCE_RECEIPT_SHA = "b56ab1adc9b852192cdae232d8a127d21c604b3850594c19a8001791ce754d69"
RESULT_RECEIPT_SHA = "8fcdb61f43f85960cdd5f1195b769f33e2d232056cd2e1607bfcc926ab3ebf3b"
RESULT_LENGTH = 25_025_460
RESULT_SHA = "f3684b516cf5b6858c010ac33497713bd8fb2eaad06aa45d9c561600c8cd72c2"


@dataclass(frozen=True)
class Surface:
    label: str
    mesh: str
    index: int
    width: int
    atlas: str


SURFACES = (
    Surface("Ayakkabı", "shoes04", 0, 1024, "dc3d3c294ba5bf4a47a7840172154ce7ab587ff0737ace0712c4cc310089c232"),
    Surface("Giysi", "female_casualsuit02", 7, 2048, "23bd3c8e4df3993fe3bdb849daba7a4dd0476f3a28fd8402cd28abbb26666f49"),
)


def surface_atlas(doc: dict, binary: memoryview, profile: Surface, alpha_mode: str) -> bytes:
    materials = doc["materials"]
    selected = _at(materials, profile.index)
    name = ROLE + "." + profile.mesh
    need(selected.get("name") == name and sum(m.get("name") == name for m in materials) == 1,
         "Ayakkabı veya giysi malzeme konumu doğrulanamadı.")
    need(selected.get("doubleSided") is True and selected.get("alphaMode") == alpha_mode
         and "alphaCutoff" not in selected and not selected.get("extensions"),
         "Yüzeyin beklenen çizim kipi doğrulanamadı.")
    uses = [(i, m, p) for i, m in enumerate(doc["meshes"]) for p in m["primitives"]
            if p.get("material") == profile.index]
    need(len(uses) == 1, "Malzeme birden çok yüzeyde kullanılamaz.")
    i, mesh, primitive = uses[0]
    need(mesh.get("name") == profile.mesh and len(mesh["primitives"]) == 1
         and sum(n.get("mesh") == i for n in doc["nodes"]) == 1,
         "Yalnız bir sabit yerel ağ seçilebilir.")
    need(not primitive.get("targets") and not any(k.startswith("COLOR_") for k in primitive["attributes"]),
         "Köşe rengi veya mimik içeren yüzey bu düzeltmeye uygun değil.")
    image = _color_texture(doc, selected)
    atlas = _atlas_payload(doc, binary, image)
    need(equal_hash(profile.atlas, digest(atlas)), f"{profile.label} atlasının tam izi eşleşmiyor.")
    return atlas


def compare_clothing_change(before: bytes, after: bytes) -> dict:
    old, source = _decoded(before)
    new, result = _decoded(after)
    need(source == result and linked_scene(old, source) == linked_scene(new, result),
         "Gömülü ağ, hareket veya doku verisi değişti.")
    expected = deepcopy(old)
    evidence = []
    for profile in SURFACES:
        a = surface_atlas(old, source, profile, "BLEND")
        b = surface_atlas(new, result, profile, "OPAQUE")
        need(a == b, "Önceki ve sonraki atlasın baytları farklı.")
        evidence.append({"yuzey": profile.label, "atlas_sha256": profile.atlas,
                         "opak_piksel": opaque_pixel_count(a, profile.width)})
        expected["materials"][profile.index]["alphaMode"] = "OPAQUE"
    need(encode(expected) == encode(new), "İki çizim kipi dışında GLB bildirimi değişti.")
    return {"surum": 1, "karakter": ACTOR, "degismeyen_ikili_bayt": len(source),
            "onceki_sha256": digest(before), "sonraki_sha256": digest(after), "yuzeyler": evidence,
            "uretim_yetkisi": False, "donanim_hizi_olculmedi": True, "blender_kaynagi_degismedi": True}


def derive(raw: bytes) -> tuple[bytes, dict]:
    need(len(raw) == LENGTH and equal_hash(SOURCE_SHA, digest(raw)),
         "Önce doğrulanmış, yalnız cildi opak Derin GLB’si gerekli.")
    # Pin before processing or writing any candidate, then verify the exact
    # readback manifest, every atlas pixel and the unchanged binary section.
    doc, binary = _decoded(raw)
    need(len(SURFACES) == 2 and len({p.index for p in SURFACES}) == 2, "İki ayrık yüzey gerekli.")
    output = deepcopy(doc)
    for profile in SURFACES:
        surface_atlas(doc, binary, profile, "BLEND")
        output["materials"][profile.index]["alphaMode"] = "OPAQUE"
    data = _compile(output, binary)
    need(len(data) == RESULT_LENGTH and equal_hash(RESULT_SHA, digest(data)),
         "Çıktı denetlenen Derin GLB’sinin tam iziyle eşleşmedi.")
    return data, compare_clothing_change(raw, data)


def derive_review_receipt(path: Path) -> bytes:
    _, prior = pinned_json(path, SOURCE_RECEIPT_SHA, BROWSER_LEAF)
    need(prior["karakter"] == ACTOR and prior["dosyalar"]["glb"] ==
         {"bayt": LENGTH, "dosya": FILE, "sha256": SOURCE_SHA},
         "İnceleme belgesi doğrulanmış kaynak GLB’ye ait değil.")
    result = deepcopy(prior)
    result["dosyalar"]["glb"].update(bayt=RESULT_LENGTH, sha256=RESULT_SHA)
    data = encode(result)
    need(equal_hash(RESULT_RECEIPT_SHA, digest(data)), "Yeni inceleme belgesinin tam izi farklı.")
    return data


def write_complete(out: Path, leaf: str, data: bytes, pin: str) -> None:
    fd, temp = tempfile.mkstemp(prefix=".derin-", dir=out)
    staging = Path(temp)
    try:
        with os.fdopen(fd, "wb") as stream:
            need(stream.write(data) == len(data), "GLB yazımı tamamlanmadı.")
            stream.flush()
            os.fsync(stream.fileno())
        actual, _, _ = open_regular(staging, len(data))
        need(equal_hash(actual["sha256"], pin), "Yazılan GLB’nin tam izi doğrulanamadı.")
        # Publish only a complete file and never replace a newly occupied destination.
        os.link(staging, out / leaf, follow_symlinks=False)
    finally:
        staging.unlink(missing_ok=True)


def save_new(source: Path, target: Path, receipt: Path | None = None) -> dict:
    original, out = directory(source.parent), directory(target)
    need(original != out and original not in out.parents and out not in original.parents and source.name == FILE,
         "Sabit adlı girdi ve ayrı bir boş çıktı klasörü gerekli.")
    need(not any(out.iterdir()), "Çıktı klasörü boş olmalı.")
    _, _, raw = open_regular(original / FILE, LENGTH, True)
    changed, report = derive(raw)
    next_receipt = None
    if receipt is not None:
        need(directory(receipt.parent) == original,
             "Önceki inceleme belgesi kaynak GLB ile aynı klasörde olmalı.")
        next_receipt = derive_review_receipt(receipt)
    write_complete(out, FILE, changed, report["sonraki_sha256"])
    if next_receipt is not None:
        write_complete(out, BROWSER_LEAF, next_receipt, RESULT_RECEIPT_SHA)
        report["inceleme_belgesi_sha256"] = RESULT_RECEIPT_SHA
    return report


def main():
    parser = argparse.ArgumentParser(description="Yalnız Derin’in iki opak giysi yüzeyini yerel GLB’ye yaz.")
    parser.add_argument("--onceki", required=True, type=Path)
    parser.add_argument("--cikti-klasoru", required=True, type=Path)
    parser.add_argument("--onceki-inceleme", type=Path)
    args = parser.parse_args()
    try:
        report = save_new(args.onceki, args.cikti_klasoru, args.onceki_inceleme)
    except (ValueError, KeyError, TypeError, IndexError, AttributeError,
            OSError, struct.error, StoryExportError) as err:
        parser.exit(1, f"Yerel giysi çıktısı yazılmadı: {err}\n")
    print(encode(report).decode("utf-8"), end="")


if __name__ == "__main__":
    main()
