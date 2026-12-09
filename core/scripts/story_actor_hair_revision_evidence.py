"""Compare two explicitly pinned Derin exports; never open Blender or Godot.

The initial hair-root fitting profile permits one bounded POSITION change in
the existing hair mesh. It does not interpret camera, human quality, lineage or
Blender material contents, write files, or grant production permission.
"""
from __future__ import annotations

import argparse
from dataclasses import dataclass
import math
from pathlib import Path
import struct

from build_story_game_assets_blender import parse_story, STORY_PLAN_BYTES
from story_actor_recipe_preflight import (
    ACTOR, OUTPUTS, blender_blocks, digest, directory, encode, equal_hash, glb_contents,
    linked_scene, need, open_regular, still_dimensions,
)
from story_actor_recipe_review_handoff import BROWSER_LEAF, pinned_json, pixel_signature
from story_godot_export import StoryExportError

HAIR_NODE = "Saç — düzenlenebilir kart yüzeyleri"
PROFILE = "derin-sac-koku-konum-farki-1"
PNG_LIMIT = 8_000_000
MAX_DELTA_METRES = .003
MAX_MOVED_FRACTION = .30


@dataclass(frozen=True)
class Positions:
    index: int
    start: int
    stop: int
    count: int


@dataclass(frozen=True)
class Delivery:
    receipt: str
    png: bytes
    glb: bytes
    metadata: dict
    dimensions: dict


def _bounds(points):
    return [min(p[axis] for p in points) for axis in range(3)], [
        max(p[axis] for p in points) for axis in range(3)
    ]


def _decoded(glb):
    doc = glb_contents(glb)
    start = 28 + struct.unpack_from("<I", glb, 12)[0]
    return doc, memoryview(glb)[start:]


def _hair_positions(doc, binary):
    nodes, meshes = doc["nodes"], doc["meshes"]
    matches = [node for node in nodes if node.get("name") == HAIR_NODE and "mesh" in node]
    need(len(matches) == 1, "Tek bir seçili saç ağı gerekli.")
    mesh_index = matches[0]["mesh"]
    hair = meshes[mesh_index]["primitives"]
    need(len(hair) == 1,
         "Saç kökü profili tek yüzeyle sınırlı.")
    index = hair[0]["attributes"]["POSITION"]
    target = doc["accessors"][index]
    names = {"componentType", "type", "count", "bufferView", "min", "max"}
    need(set(target) == names and target["componentType"] == 5126 and target["type"] == "VEC3",
         "Saç konumu yalın, kaymasız 32 bit üçlü olmak zorunda.")
    count = target["count"]
    view_index = target["bufferView"]
    view = doc["bufferViews"][view_index]
    need(set(view) == {"buffer", "byteLength", "byteOffset", "target"} and view["target"] == 34962
         and view["buffer"] == 0 and view["byteLength"] == count * 12,
         "Saç konumu kendisine ayrılmış tek ikili alanı kaplamalı.")
    start, stop = view["byteOffset"], view["byteOffset"] + view["byteLength"]
    need(0 <= start < stop <= len(binary) and not start % 4 and type(count) is int and 3 <= count <= 100_000,
         "Saç konumları dosya sınırlarının dışında.")
    # No alias may reinterpret a changed byte as joints, textures, normals or
    # a morph. Exact comparison of everything else is only meaningful then.
    for i, item in enumerate(doc["bufferViews"]):
        if i != view_index:
            head = item.get("byteOffset", 0)
            need(head >= stop or head + item["byteLength"] <= start,
                 "Saç konum alanı başka ikili alanla örtüşemez.")
    for i, item in enumerate(doc["accessors"]):
        if i == index:
            continue
        need(item.get("bufferView") != view_index and not any(
            row.get("bufferView") == view_index for row in item.get("sparse", {}).values() if type(row) is dict
        ), "Saç konum alanı başka erişim dizisine bağlanamaz.")
    for image in doc["images"]:
        need(image.get("bufferView") != view_index, "Saç konum alanına doku bağlanamaz.")
    for skin in doc["skins"]:
        need(skin.get("inverseBindMatrices") != index, "Saç konumu kemik matrisi olamaz.")
    for m, mesh in enumerate(meshes):
        for primitive in mesh["primitives"]:
            for name, reference in primitive["attributes"].items():
                if reference == index:
                    need((m, name) == (mesh_index, "POSITION"), "Saç konumuna başka bir yüzey kanalı bağlanamaz.")
            need(primitive.get("indices") != index and
                 all(index not in morph.values() for morph in primitive.get("targets", [])),
                 "Saç konumuna indis veya mimik bağlanamaz.")
    return Positions(index, start, stop, count)


def _without_position_bounds(doc, index):
    return {**doc, "accessors": [
        {key: value for key, value in item.items() if key not in {"min", "max"}} if i == index else item
        for i, item in enumerate(doc["accessors"])
    ]}


def _position_delta(before, after, region, old, new):
    chunk = slice(region.start, region.stop)
    one = list(struct.iter_unpack("<fff", before[chunk]))
    two = list(struct.iter_unpack("<fff", after[chunk]))
    need(len(one) == len(two) == region.count and all(
        math.isfinite(value) and abs(value) <= 5 for point in one + two for value in point
    ), "Saç konumu sayıları sonlu ve yerel karakter ölçeğinde olmalı.")
    for positions, metadata in ((one, old), (two, new)):
        low, high = _bounds(positions)
        need(metadata["min"] == low and metadata["max"] == high,
             "Bildirilen saç sınırları gerçek noktalardan hesaplanmalı.")
    distances = [math.dist(old, new) for old, new in zip(one, two)]
    moved = [d for d in distances if d > 0]
    need(0 < len(moved) <= region.count * MAX_MOVED_FRACTION,
         "Hiç nokta değişmedi veya küçük saç kökü düzeltmesi sınırı aşıldı.")
    need(max(moved) <= MAX_DELTA_METRES, "Saç kökü noktasında üç milimetre sınırı aşıldı.")
    return {
        "konum_erisim_indisi": region.index,
        "konumlar": region.count,
        "tasinan_konumlar": len(moved),
        "azami_hareket_mm": round(max(moved) * 1000, 6),
        "korunan_ikili_bayt": len(before) - (region.stop - region.start),
    }


def compare_embedded_positions(first, second):
    old_doc, old_bin = _decoded(first)
    new_doc, new_bin = _decoded(second)
    old_scene = linked_scene(old_doc, old_bin)
    new_scene = linked_scene(new_doc, new_bin)
    need(old_scene == new_scene and len(old_bin) == len(new_bin), "İskelet, ağ veya gömülü veri düzeni değişti.")
    old_region, new_region = _hair_positions(old_doc, old_bin), _hair_positions(new_doc, new_bin)
    need(old_region == new_region, "Saç konum alanı veya nokta sayısı değişti.")
    index, start, stop = old_region.index, old_region.start, old_region.stop
    need(encode(_without_position_bounds(old_doc, index)) == encode(_without_position_bounds(new_doc, index)),
         "Saç konumu sınırları dışında GLB sahne bildirimi değişti.")
    need(old_bin[:start] == new_bin[:start] and old_bin[stop:] == new_bin[stop:],
         "Saç konumu dışındaki ikili GLB verisi değişti.")
    return _position_delta(old_bin, new_bin, old_region, old_doc["accessors"][index], new_doc["accessors"][index])


def read_delivery(root, pin, story):
    root = directory(root)
    _, browser = pinned_json(root / BROWSER_LEAF, pin, BROWSER_LEAF)
    story_stamp, _, raw_story = open_regular(root / "oyku.json", STORY_PLAN_BYTES, True)
    need(equal_hash(story, story_stamp["sha256"]), "Teslim seçili öykü iziyle eşleşmiyor.")
    selected = parse_story(raw_story)
    people = selected["characters"]
    need(len(people) == 1 and people[0]["id"] == ACTOR and people[0]["name"] == "Derin",
         "Bu inceleme yalnız tek, özgün Derin rolüne ait.")
    blend_stamp, _, blend = open_regular(root / "karakter.blend", OUTPUTS["karakter.blend"], True)
    blender_blocks(blend)
    del blend
    glb_stamp, _, glb = open_regular(root / "karakter.glb", OUTPUTS["karakter.glb"], True)
    png_stamp, _, png = open_regular(root / "karakter.png", PNG_LIMIT, True)
    width, height = still_dimensions(png)
    expected = {"surum": 1, "profil": "tek-karakter-yerel-teslim-1", "karakter": ACTOR,
                "oyku_sha256": story, "dosyalar": {
                    "blend": {"dosya": "karakter.blend", **blend_stamp},
                    "glb": {"dosya": "karakter.glb", **glb_stamp},
                    "goruntu": {"dosya": "karakter.png", **png_stamp, "genislik": width, "yukseklik": height},
                }}
    need(encode(browser) == encode(expected), "Sabit teslim dosyaları kayıtlı bildirimdeki izlerle eşleşmiyor.")
    return Delivery(pin, png, glb, expected["dosyalar"], {"genislik": width, "yukseklik": height})


def compare_deliveries(old, new, old_pin, new_pin, story):
    old, new = directory(old), directory(new)
    need(old != new and old not in new.parents and new not in old.parents,
         "Önceki ve sonraki teslimler birbirinden ayrı olmalı.")
    need(not equal_hash(old_pin, new_pin), "Teslim bildirimlerinin ayrı kayıtlı izleri gerekli.")
    previous, current = read_delivery(old, old_pin, story), read_delivery(new, new_pin, story)
    need(previous.dimensions == current.dimensions, "Önceki ve sonraki PNG ölçüleri farklı.")
    need(digest(previous.png) != digest(current.png) and pixel_signature(previous.png) != pixel_signature(current.png),
         "Yerel sürüm görüntüleri aynı. Ayrı ve görünür bir sonuç gerekli.")
    difference = compare_embedded_positions(previous.glb, current.glb)
    return {
        "surum": 1, "profil": PROFILE, "karakter": ACTOR, "oyku_sha256": story,
        "onceki": {"bildirim_sha256": previous.receipt, "dosyalar": previous.metadata},
        "sonraki": {"bildirim_sha256": current.receipt, "dosyalar": current.metadata},
        "glb_konum_farki": difference, "goruntu_olculeri": previous.dimensions,
        "blender_izleri_bildirimlerle_eslesti": True, "blender_icerigi_karsilastirilmadi": True,
        "kamera_ve_kalite_dogrulanmadi": True, "uretim_yetkisi": False,
    }


def main():
    parser = argparse.ArgumentParser(description="Tek Derin saç kökü düzeltmesinin ayrık GLB konum kanıtı.")
    parser.add_argument("--onceki", required=True, type=Path)
    parser.add_argument("--sonraki", required=True, type=Path)
    parser.add_argument("--onceki-iz", required=True)
    parser.add_argument("--sonraki-iz", required=True)
    parser.add_argument("--oyku-iz", required=True)
    args = parser.parse_args()
    try:
        value = compare_deliveries(args.onceki, args.sonraki, args.onceki_iz, args.sonraki_iz, args.oyku_iz)
        print(encode(value).decode("utf-8"), end="")
    except (ValueError, OSError, KeyError, IndexError, TypeError, AttributeError, struct.error, StoryExportError) as error:
        parser.exit(1, f"Yerel saç düzeltmesi karşılaştırılmadı: {error}\n")


if __name__ == "__main__":
    main()
