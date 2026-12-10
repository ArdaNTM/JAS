"""Read-only scope gate for one Derin oral jaw refinement.

The neutral still must retain the same pixels. An independent native
expression still must be bound to each exact delivery and differ visibly.
The GLB gate recognizes only known jaw POSITION/NORMAL windows and unchanged
indices, rig, neutral mesh, textures, and non-jaw morphs. It does not infer a
camera match, geometry self-intersection, natural appearance, or permission.
"""
from __future__ import annotations

import argparse
from dataclasses import dataclass
import math
from pathlib import Path
import struct

from story_actor_hair_revision_evidence import PNG_LIMIT, _decoded, read_delivery
from story_actor_recipe_preflight import (
    ACTOR, digest, directory, encode, equal_hash, linked_scene, need, open_regular, still_dimensions,
)
from story_actor_recipe_review_handoff import pinned_json, pixel_signature
from story_godot_export import StoryExportError

EXPRESSION = "ifade.png"
EXPRESSION_RECEIPT = "aura-karakter-ifade-inceleme.json"
PROFILE = "tek-derin-agiz-mimigi-1"
# Node names and geometry dimensions are part of the one-actor recipe.
OWNED = {
    "Derin • düzenlenebilir insan anatomisi": (10_256, 200, 320, .0061),
    "Dişler ve diş eti": (4494, 1900, 2400, .0034),
    "Dil": (253, 160, 253, .0101),
}
KEY = "jawOpen"


@dataclass(frozen=True)
class Window:
    index: int
    values: int
    start: int
    stop: int
    count: int
    ids: tuple[int, ...] | None
    ids_view: int | None


def _index(rows, i):
    need(type(i) is int and 0 <= i < len(rows), "GLB başvuru indisi sınır dışında.")
    return rows[i]


def _view(doc, binary, i, size, align):
    fields = _index(doc["bufferViews"], i)
    start = fields.get("byteOffset", 0)
    need(type(start) is int and 0 <= start <= len(binary) - size and start % align == 0
         and size == fields["byteLength"] and fields["buffer"] == 0
         and set(fields).issubset({"buffer", "byteOffset", "byteLength", "target"}),
         "Çene dizisi ayrılmış ve hizalı bir GLB alanında olmalı.")
    return start, start + size


def _window(doc, binary, i, count, kind):
    a = _index(doc["accessors"], i)
    need(a["type"] == "VEC3" and a["componentType"] == 5126 and type(a["count"]) is int
         and a["count"] == count, "Duruş farkı aynı sayıdaki 32 bit üçlülerden oluşmalı.")
    extra = {"min", "max"} if kind == "POSITION" else set()
    fields = {"type", "componentType", "count"}
    if "sparse" not in a:
        need(set(a) == fields | {"bufferView"} | extra, "Yalın çene dizisinin yapısı değişti.")
        info = a["bufferView"]
        low, high = _view(doc, binary, info, count * 12, 4)
        return Window(i, info, low, high, count, None, None)
    need(set(a) == fields | {"sparse"} | extra, "Seyrek çene dizisinin yapısı değişti.")
    sp = a["sparse"]
    n = sp["count"]
    need(set(sp) == {"count", "indices", "values"} and type(n) is int and 1 <= n < count
         and set(sp["indices"]) == {"bufferView", "componentType"} and sp["indices"]["componentType"] == 5123
         and set(sp["values"]) == {"bufferView"}, "Seyrek dizinin indis ve değer biçimi değişti.")
    offset = sp["indices"]["bufferView"]
    id_low, id_high = _view(doc, binary, offset, n * 2, 2)
    ids = tuple(row[0] for row in struct.iter_unpack("<H", binary[id_low:id_high]))
    need(ids[-1] < count and all(x < y for x, y in zip(ids, ids[1:])),
         "Seyrek çene indisleri benzersiz ve sıralı olmalı.")
    info = sp["values"]["bufferView"]
    low, high = _view(doc, binary, info, n * 12, 4)
    return Window(i, info, low, high, count, ids, offset)


def _forbid_alias(doc, window, expected):
    v = window.values
    for i, view in enumerate(doc["bufferViews"]):
        if i != v:
            at = view.get("byteOffset", 0)
            need(at >= window.stop or at + view["byteLength"] <= window.start,
                 "Çene değer alanı başka bir ikili alanla örtüşemez.")
    for i, a in enumerate(doc["accessors"]):
        if i != window.index:
            need(a.get("bufferView") != v and not any(
                type(x) is dict and x.get("bufferView") == v for x in a.get("sparse", {}).values()
            ), "Ağız alanını birden çok erişim dizisi kullanamaz.")
    for image in doc.get("images", ()):
        need(image.get("bufferView") != v, "Ağız değerine bir görüntü bağlanamaz.")
    for skin in doc.get("skins", ()):
        need(skin.get("inverseBindMatrices") != window.index, "Ağız değeri bir kemik matrisi olamaz.")
    for animation in doc.get("animations", ()):
        for sampler in animation["samplers"]:
            need(window.index not in (sampler["input"], sampler["output"]),
                 "Ağız dizisi aynı zamanda bir zaman veya hareket dizisi olamaz.")
    found = []
    for m, mesh in enumerate(doc["meshes"]):
        for j, p in enumerate(mesh["primitives"]):
            need(window.index not in p["attributes"].values() and p.get("indices") != window.index,
                 "Çene farkı durgun ağ veya yüzey indisi olarak kullanılamaz.")
            for k, morph in enumerate(p.get("targets", [])):
                found.extend((m, j, k, key) for key, idx in morph.items() if idx == window.index)
    need(found == [expected], "Çene dizisi yalnız belirlenen morph kanalına bağlanmalı.")


def _oral_windows(doc, binary):
    result = {}
    for label, (count, *_rest) in OWNED.items():
        matches = [node for node in doc["nodes"] if node.get("name") == label and "mesh" in node]
        need(len(matches) == 1, "Üç ayrı ağız yüzeyi seçilmeli.")
        mi = matches[0]["mesh"]
        need(sum(n.get("mesh") == mi for n in doc["nodes"]) == 1,
             "Ağız ağı birden çok sahne düğümünde kullanılamaz.")
        mesh = _index(doc["meshes"], mi)
        need(len(mesh["primitives"]) == 1, "Ağız ağı tek yüzeyle sınırlı.")
        p = mesh["primitives"][0]
        names = mesh["extras"]["targetNames"]
        need(names.count(KEY) == 1 and len(names) == len(set(names)) == len(p["targets"])
             and mesh.get("weights") == [0] * len(names), "Çene adı veya nötr ağırlıkları değişti.")
        # Node weights can override the mesh default at rest.
        need(matches[0].get("weights", [0] * len(names)) == [0] * len(names),
             "Başlangıçta ağız anahtarı açık olamaz.")
        k = names.index(KEY)
        active = p["targets"][k]
        need(set(active) == {"POSITION", "NORMAL"}, "Yalnız çene konumu ve normali seçilebilir.")
        need(_index(doc["accessors"], p["attributes"]["POSITION"])["count"] == count,
             "Durgun ağın konum sayısı beklenenden farklı.")
        for kind, idx in active.items():
            w = _window(doc, binary, idx, count, kind)
            _forbid_alias(doc, w, (mi, 0, k, kind))
            result[label, kind] = w
    need(len({w.index for w in result.values()}) == len(result), "Ağız aralıkları birbirine karışamaz.")
    return result


def _no_bounds(doc, indices):
    return {**doc, "accessors": [
        {k: v for k, v in a.items() if k not in ("min", "max")} if i in indices else a
        for i, a in enumerate(doc["accessors"])]}


def _axes(rows):
    return [[f(row[j] for row in rows) for j in range(3)] for f in (min, max)]


def _vectors(binary, win, meta, kind):
    raw = binary[win.start:win.stop]
    seq = list(struct.iter_unpack("<fff", raw))
    limit = .13 if kind == "POSITION" else 2.001
    need(all(math.isfinite(x) and abs(x) <= limit for row in seq for x in row),
         "Çene dizisinde sonlu olmayan veya aşırı değer var.")
    if kind == "POSITION":
        rows = seq + ([(0, 0, 0)] if win.ids is not None else [])
        lo, hi = _axes(rows)
        need(meta["min"] == lo and meta["max"] == hi,
             "Mimik konumu sınırları gerçek noktalardan hesaplanmalı.")
    return seq


def compare_oral_glb(a, b):
    old_doc, old = _decoded(a)
    new_doc, new = _decoded(b)
    need(len(old) == len(new) and linked_scene(old_doc, old) == linked_scene(new_doc, new),
         "Ana karakter yapısı veya ikili veri boyu değişti.")
    u, w = _oral_windows(old_doc, old), _oral_windows(new_doc, new)
    need(u == w, "Ağız aralıkları veya seyrek indisleri değişti.")
    scope = {item.index for (_name, kind), item in u.items() if kind == "POSITION"}
    need(encode(_no_bounds(old_doc, scope)) == encode(_no_bounds(new_doc, scope)),
         "Çene konumu min ve max dışında GLB bildirimi değişti.")
    outside = 0
    for win in sorted(w.values(), key=lambda row: row.start):
        need(outside <= win.start and old[outside:win.start] == new[outside:win.start],
             "Çene alanları dışında ikili veri değişti.")
        outside = win.stop
    need(old[outside:] == new[outside:], "Çene alanları dışında ikili veri değişti.")
    out = {}
    for (name, kind), win in u.items():
        first = _vectors(old, win, old_doc["accessors"][win.index], kind)
        second = _vectors(new, win, new_doc["accessors"][win.index], kind)
        distances = [math.dist(x, y) for x, y in zip(first, second, strict=True)]
        changed = sum(d > 0. for d in distances)
        _, lower, upper, max_pos = OWNED[name]
        if kind == "POSITION":
            need(lower <= changed <= upper and max(distances) <= max_pos, "Çene noktaları onaylı aralıktan çıktı.")
        else:
            need(1 <= changed <= win.count and max(distances) <= .51, "Çene normali onaylı aralıktan çıktı.")
        out.setdefault(name, {})[kind] = {"erisim_indisi": win.index, "etkilenen": changed,
                                        "azami_fark": round(max(distances), 9)}
    return {"yuzeyler": out, "korunan_ikili_bayt": len(old) - sum(v.stop-v.start for v in u.values())}


def read_expression(root, pin, delivery, story):
    _, record = pinned_json(root/EXPRESSION_RECEIPT, pin, EXPRESSION_RECEIPT)
    stamp, _, raw = open_regular(root/EXPRESSION, PNG_LIMIT, True)
    width, height = still_dimensions(raw)
    expected = {"surum": 1, "profil": PROFILE, "karakter": ACTOR, "oyku_sha256": story,
                "teslim_sha256": delivery.receipt, "ifade": {"dosya": EXPRESSION, **stamp,
                                                               "genislik": width, "yukseklik": height}}
    need(encode(record) == encode(expected), "İfade görüntüsü seçilen teslimin kayıtlı izleriyle eşleşmiyor.")
    return raw, stamp, (width, height)


def compare_pairs(first, second, first_pin, second_pin, pose_first, pose_second, story):
    a, b = directory(first), directory(second)
    need(a != b and a not in b.parents and b not in a.parents and
         not equal_hash(first_pin, second_pin) and not equal_hash(pose_first, pose_second),
         "İki ayrı teslim ve iki ayrı sabit ifade izi gerekli.")
    old, new = read_delivery(a, first_pin, story), read_delivery(b, second_pin, story)
    need(old.dimensions == new.dimensions and pixel_signature(old.png) == pixel_signature(new.png),
         "Çene düzeltmesi nötr görünüşü değiştirmemeli.")
    pa, pa_rec, pa_dims = read_expression(a, pose_first, old, story)
    pb, pb_rec, pb_dims = read_expression(b, pose_second, new, story)
    need(pa_dims == pb_dims and digest(pa) != digest(pb) and pixel_signature(pa) != pixel_signature(pb),
         "İki farklı, aynı boyutta ifade görüntüsü gerekli.")
    return {"surum": 1, "profil": PROFILE, "karakter": ACTOR, "oyku_sha256": story,
            "onceki": {"teslim_sha256": first_pin, "ifade": pa_rec},
            "sonraki": {"teslim_sha256": second_pin, "ifade": pb_rec},
            "glb_agiz_farki": compare_oral_glb(old.glb, new.glb), "nötr_pikseller_korundu": True,
            "kamera_ve_kalite_dogrulanmadi": True, "blender_icerigi_karsilastirilmadi": True,
            "uretim_yetkisi": False}


def main():
    parser = argparse.ArgumentParser(description="Tek Derin çene düzeltmesinin GLB kapsamı.")
    for name in ("onceki", "sonraki"):
        parser.add_argument("--"+name, required=True, type=Path)
        parser.add_argument("--"+name+"-iz", required=True)
        parser.add_argument("--"+name+"-ifade-iz", required=True)
    parser.add_argument("--oyku-iz", required=True)
    a = parser.parse_args()
    try:
        row = compare_pairs(a.onceki, a.sonraki, a.onceki_iz, a.sonraki_iz,
                            a.onceki_ifade_iz, a.sonraki_ifade_iz, a.oyku_iz)
        print(encode(row).decode("utf-8"), end="")
    except (ValueError, KeyError, TypeError, IndexError, AttributeError,
            OSError, struct.error, StoryExportError) as err:
        parser.exit(1, f"Yerel ağız düzeltmesi karşılaştırılmadı: {err}\n")


if __name__ == "__main__":
    main()
