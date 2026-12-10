"""One pinned, offline Derin GLB repair. Never broadens renderer transparency policy.

Only the already-verified oral-refinement export may enter the writer. It
finds one skin material, audits the actual embedded base color atlas and
vertex/factor alpha, then derives a new GLB with one property changed.
No scene permissions, renderer invocation, internet, or model execution.
"""
from __future__ import annotations

import argparse
from copy import deepcopy
import os
from pathlib import Path
import struct

from story_actor_hair_revision_evidence import _decoded
from story_actor_recipe_preflight import (
    ACTOR, digest, directory, encode, equal_hash, linked_scene, need, open_regular, png_chunks, still_dimensions,
)
from story_actor_recipe_review_handoff import bounded_still_rows
from story_godot_export import StoryExportError

BEFORE = "d5ef9a3f16a4955348fc1b8e2cd1deea82f55bc5cda5181a1c34fd0166efd87d"
AFTER = "e9caf34b7294d3da7a7be23a7d1a83a82f3d9d818496c2b7670d087f526a664d"
ATLAS = "39c505ca224387bef0b20cd2bf513c3997c27c7e7434447228c9991b87cb8d01"
LENGTH = 25_025_456
ROLE = "Derin • düzenlenebilir insan anatomisi"
FILE = "karakter.glb"


def _at(rows, index):
    need(type(index) is int and 0 <= index < len(rows), "Yerel cilt indisi sınır dışında.")
    return rows[index]


def _color_texture(doc, material):
    channels = material["pbrMetallicRoughness"]
    factor = channels.get("baseColorFactor", [1, 1, 1, 1])
    need(type(factor) is list and len(factor) == 4 and type(factor[3]) in (int, float)
         and factor[3] == 1, "Cilt malzeme katsayısı saydamlık içeriyor.")
    base = channels["baseColorTexture"]
    need(set(base) <= {"index", "texCoord"} and base.get("texCoord", 0) in (0, 1),
         "Cilt dokusu ayrık, gömülü bir renk kanalı olmalı.")
    texture = _at(doc["textures"], base["index"])
    need(set(texture) <= {"source", "sampler", "name"}, "Ek doku yolu kullanılamaz.")
    return _at(doc["images"], texture["source"])


def _atlas_payload(doc, binary, image):
    need(image.get("mimeType") == "image/png" and "uri" not in image, "Cilt atlası yerel PNG olarak gömülü olmalı.")
    view = _at(doc["bufferViews"], image["bufferView"])
    start = view.get("byteOffset", 0)
    size = view["byteLength"]
    need(set(view) <= {"buffer", "byteLength", "byteOffset"} and view["buffer"] == 0
         and type(start) is int and type(size) is int and 0 <= start < start + size <= len(binary)
         and size <= 9_000_000, "Gömülü cilt atlası sınır dışında.")
    return bytes(binary[start:start + size])


def opaque_pixel_count(embedded: bytes, dimension: int = 2048):
    # The exact RGB atlas carries only an optional suggested background
    # and modification time. Neither affects alpha. Drop them only in the
    # temporary diagnostic decode; the delivered atlas bytes never change.
    kept = [embedded[:8]]
    omitted = set()
    started = False
    for kind, body, original in png_chunks(embedded):
        if kind in (b"bKGD", b"tIME"):
            need(kind not in omitted and not started and len(body) == {b"bKGD":6,b"tIME":7}[kind],
                 "Atlasın arka plan veya zaman alanı beklenen biçimde değil.")
            omitted.add(kind)
        else:
            kept.append(original)
        if kind == b"IDAT":
            started = True
    local = b"".join(kept)
    width, height = still_dimensions(local)
    need(dimension in (1024, 2048) and width == height == dimension,
         f"Atlas kaydedilen {dimension} piksel ölçüsünde olmalı.")
    count = 0
    for row, channels in bounded_still_rows(local):
        if channels == 4:
            need(row[3::4].count(255) == width, "Cilt atlasında saydam veya yarı saydam piksel var.")
        count += len(row) // channels
    need(count == width * height, "Cilt atlasının bütün satırları çözülemedi.")
    return count


def _skin_slot(doc, binary):
    nodes = doc["nodes"]
    matches = [node for node in nodes if node.get("name") == ROLE and "mesh" in node]
    need(len(matches) == 1 and not doc.get("animations"), "Yalnız sabit tek Derin kapsamı kullanılabilir.")
    mi = matches[0]["mesh"]
    need(sum(node.get("mesh") == mi for node in nodes) == 1, "Ağız ve cilt ağı bir defa bağlanmalı.")
    mesh = _at(doc["meshes"], mi)
    need(len(mesh["primitives"]) == 1, "Cilt yalnız bilinen tek yüzeye bağlı olmalı.")
    primitive = mesh["primitives"][0]
    need(not any(key.startswith("COLOR_") for key in primitive["attributes"]),
         "Köşe rengi içeren ağ bu saydamlık düzeltmesine uygun değil.")
    slot = primitive["material"]
    need(sum(p.get("material") == slot for m in doc["meshes"] for p in m["primitives"]) == 1,
         "Cilt malzemesi başka bir yüzeyle paylaşılamaz.")
    material = _at(doc["materials"], slot)
    need(material["name"] == ROLE + ".body" and material.get("doubleSided") is True
         and material.get("alphaMode") in ("BLEND", "OPAQUE")
         and "alphaCutoff" not in material, "Cildin yerel çizim kipi beklenen biçimde değil.")
    embedded = _atlas_payload(doc, binary, _color_texture(doc, material))
    return slot, embedded


def _compile(doc, binary):
    normalized = json_text(doc)
    normalized += b" " * (-len(normalized) % 4)
    return (struct.pack("<4sIII4s", b"glTF", 2, 28 + len(normalized) + len(binary), len(normalized), b"JSON")
            + normalized + struct.pack("<I4s", len(binary), b"BIN\0") + bytes(binary))


def json_text(doc):
    # Retain exact exporter float values and ordering. The fixture's output
    # bytes have an independent SHA pin, not merely a structural comparison.
    import json
    return json.dumps(doc, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")


def compare_skin_change(before, after):
    old, source = _decoded(before)
    new, result = _decoded(after)
    need(source == result and linked_scene(old, source) == linked_scene(new, result),
         "Saydamlık dışında gömülü ağ, doku veya hareket verisi değişti.")
    a, first = _skin_slot(old, source)
    b, next_image = _skin_slot(new, result)
    need(a == b and first == next_image, "Cilt atlası veya malzeme konumu değişti.")
    need(old["materials"][a]["alphaMode"] == "BLEND" and new["materials"][b]["alphaMode"] == "OPAQUE",
         "Yalnız seçilen cilt BLEND’den OPAQUE’a geçebilir.")
    edited = deepcopy(old)
    edited["materials"][a]["alphaMode"] = "OPAQUE"
    need(encode(edited) == encode(new), "Cilt çizim kipi dışında GLB bildirimi değişti.")
    need(equal_hash(ATLAS, digest(first)), "Cilt atlasının tam izi eşleşmiyor.")
    count = opaque_pixel_count(first)
    return {"surum": 1, "karakter": ACTOR, "opak_atlas_pikselleri": count, "degismeyen_ikili_bayt": len(source),
            "onceki_sha256": digest(before), "sonraki_sha256": digest(after), "atlas_sha256": digest(first),
            "uretim_yetkisi": False, "donanim_hizi_olculmedi": True}


def derive(raw):
    need(len(raw) == LENGTH and equal_hash(BEFORE, digest(raw)), "Önce güvenilen önceki Derin GLB’si gerekli.")
    doc, binary = _decoded(raw)
    slot, _ = _skin_slot(doc, binary)
    need(doc["materials"][slot]["alphaMode"] == "BLEND", "Önceki malzemenin çizim kipi farklı.")
    changed = deepcopy(doc)
    changed["materials"][slot]["alphaMode"] = "OPAQUE"
    result = _compile(changed, binary)
    need(equal_hash(AFTER, digest(result)), "Çıktı denetlenen yeni Derin GLB’sinin tam iziyle eşleşmedi.")
    return result, compare_skin_change(raw, result)


def save_new(source: Path, target: Path):
    original, out = directory(source.parent), directory(target)
    need(original != out and original not in out.parents and out not in original.parents and source.name == FILE,
         "Sabit adlı girdi ve ayrı bir boş çıktı klasörü gerekli.")
    need(not any(out.iterdir()), "Çıktı klasörü boş olmalı.")
    _, _, raw = open_regular(original / FILE, LENGTH, True)
    changed, report = derive(raw)
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_BINARY", 0)
    with os.fdopen(os.open(out / FILE, flags, 0o600), "wb") as stream:
        stream.write(changed)
    return report


def main():
    parser = argparse.ArgumentParser(description="Yalnız tek Derin cilt malzemesinin opak çizimi.")
    parser.add_argument("--onceki", required=True, type=Path)
    parser.add_argument("--cikti-klasoru", required=True, type=Path)
    args = parser.parse_args()
    try:
        report = save_new(args.onceki, args.cikti_klasoru)
    except (ValueError, KeyError, TypeError, IndexError, AttributeError,
            OSError, struct.error, StoryExportError) as err:
        parser.exit(1, f"Yerel cilt çıktısı yazılmadı: {err}\n")
    print(encode(report).decode("utf-8"), end="")


if __name__ == "__main__":
    main()
