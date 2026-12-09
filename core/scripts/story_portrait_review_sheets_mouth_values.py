"""Strict limits for an authored mouth deformation measurement (not lip sync scoring)."""
from __future__ import annotations

import math
import struct

import story_portrait_review_sheets as single
from story_dialogue_plan import PARTS, POSES
from story_portrait_review_sheets_png import read_rgb, write_rgb

SIDES = ("once", "sonra")
POSE = ("dinlen", "a", "e", "m")
LABELS = {"dinlen": "Nötr", "a": POSES["a"], "e": POSES["e"], "m": POSES["m"]}
PART_LABELS = {"lip-upper": "Üst dudak", "lip-lower": "Alt dudak", "lip-seam": "Ağız içi yüzeyi"}
DIMENSIONS = (224, 172)
MAX_POINTS = 6000
MAX_IMAGE = 175_000
UNITS = 10_000
STABLE = 3  # 0.3 mm after quantizing to tenths of a millimeter
AXIS_LIMIT = 500  # 50 mm allowed per axis for this small local feature
RECORD = struct.Struct("<hhh")


def image_name(side, pose):
    return f"{side}-{pose}.png"


def vector_name(side, pose, part):
    return f"{side}-{pose}-{part}.i16"


def rgba_frame(raw):
    width, height = DIMENSIONS
    pixels = read_rgb(raw, width, height)
    samples = {row[x:x + 3] for row in pixels[30:-30:4] for x in range(90, 3 * width - 90, 12)}
    single.check(len(samples) >= 20, "Blender ağız inceleme karesinde yeterli yüz bölgesi görünmüyor.")
    return write_rgb(pixels, width, height)


def magnitude(q):
    return round(math.sqrt(sum(v * v for v in q)))


def quantize_delta(delta):
    single.check(len(delta) == 3 and all(math.isfinite(a) and abs(a) <= AXIS_LIMIT / UNITS for a in delta),
                 "Ağız biçimi vektörü yerel sınırların dışında.")
    return tuple(round(a * UNITS) for a in delta)


def vector_blob(points, moved):
    single.check(len(points) == len(moved) and 40 <= len(points) <= MAX_POINTS,
                 "Ağız biçimi aynı sınırlı ağ üzerinde ölçülmeli.")
    return b"".join(RECORD.pack(*quantize_delta(tuple(b - a for a, b in zip(a0, b0, strict=True))))
                    for a0, b0 in zip(points, moved, strict=True))


def read_vectors(raw):
    single.check(len(raw) % RECORD.size == 0 and 40 * RECORD.size <= len(raw) <= MAX_POINTS * RECORD.size,
                 "Yerel ağız vektörleri izinli boyutta değil.")
    result = list(RECORD.iter_unpack(raw))
    single.check(all(abs(x) <= AXIS_LIMIT for pt in result for x in pt), "Ağız vektörü izinli eksen sınırını aştı.")
    return result


def vector_stats(raw, authored):
    vectors = read_vectors(raw)
    values = sorted(magnitude(v) for v in vectors)
    single.check(len(vectors) == len(authored) and
                 all(abs(a - b) <= 1 for native, source in zip(vectors, authored, strict=True)
                     for a, b in zip(native, source, strict=True)),
                 "Blender hareketinin işaretli vektörleri onaylı GLB ağız hedefiyle eşleşmiyor.")
    # Per axis extrema are signed world-space movement, not the shape width.
    return {"nokta": len(values), "hareketli": sum(n >= STABLE for n in values),
            "ortanca_q": values[(len(values) - 1) // 2], "tepe_q": values[-1],
            "en_az_q": [min(row[i] for row in vectors) for i in range(3)],
            "en_cok_q": [max(row[i] for row in vectors) for i in range(3)]}


def at(items, key, label):
    single.check(type(items) is list and type(key) is int and 0 <= key < len(items), label)
    obj = items[key]
    single.check(type(obj) is dict, label)
    return obj


def source_values(raw):
    """Independently read signed embedded f32 morph vectors, not accessor extrema."""
    doc = single.glb_contents(raw)
    start = struct.unpack_from("<I", raw, 12)[0] + 28
    data = memoryview(raw)[start:]
    chosen = {}
    for node in doc["nodes"]:
        extras = node.get("extras", {})
        role = extras.get("aura_dialogue_part")
        if role is None:
            continue
        single.check(type(role) is str and role in PARTS and role not in chosen and
                     extras.get("aura_portrait_part") == role and type(node.get("skin")) is int and node["skin"] == 0,
                     "Yerel diyalog üç ayrı ve doğru portre ağına bağlı olmalı.")
        mesh = at(doc["meshes"], node.get("mesh"), "Yerel diyalog ağı geçersiz.")
        labels = ["Gülümseme", *POSES.values()]
        prims = mesh.get("primitives", [])
        single.check(type(prims) is list and len(prims) == 1 and type(prims[0]) is dict and
                     mesh.get("extras", {}).get("targetNames") == labels,
                     "Portre ağzında tek ağ bölümü ve tam özgün ağız anahtarları gerekli.")
        prim = prims[0]
        base = at(doc["accessors"], prim.get("attributes", {}).get("POSITION"), "Yerel ağız köşeleri geçersiz.")
        count = base.get("count")
        single.check(type(count) is int and 40 <= count <= MAX_POINTS, "Yerel ağız köşe bütçesi aşıldı.")
        chosen[role] = {}
        for pose in POSE[1:]:
            target = at(prim.get("targets"), labels.index(POSES[pose]), "Ağız biçimi yerel ağda bulunamadı.")
            entry = at(doc["accessors"], target.get("POSITION"), "Yerel ağız yer değiştirme örneği bulunamadı.")
            view = at(doc["bufferViews"], entry.get("bufferView"), "Yerel ağız örneğinin ikili bölümü bulunamadı.")
            single.check(entry.get("type") == "VEC3" and entry.get("componentType") == 5126 and
                         entry.get("count") == count and "sparse" not in entry and not entry.get("normalized") and
                         "byteStride" not in view and type(view.get("buffer")) is int and view["buffer"] == 0,
                         "Ağız anahtarı sıkı yerel f32 VEC3 biçiminde olmalı.")
            offset, local, length = view.get("byteOffset", 0), entry.get("byteOffset", 0), view.get("byteLength")
            single.check(all(type(n) is int and n >= 0 for n in (offset, local, length)) and
                         (offset + local) % 4 == 0 and local + count * 12 <= length and offset + length <= len(data),
                         "Ağız anahtarı okuması kendi yerel ikili bölümünü aşamaz.")
            # Portable glTF uses +Y-up and Blender uses +Z-up. The approved
            # original rig rests at unit transform; arbitrary transformed
            # meshes cannot silently pass if their evaluated world deltas differ.
            vectors = [quantize_delta((x, -z, y)) for x, y, z in
                       struct.iter_unpack("<fff", data[offset + local:offset + local + count * 12])]
            single.check(max(map(magnitude, vectors)) >= 5, "Onaylanan ağız anahtarında gerçek yer değiştirme yok.")
            chosen[role][pose] = vectors
    single.check(set(chosen) == set(PARTS), "Üç düzenlenebilir yerel diyalog ağı gerekli.")
    return chosen


def crop_quantized(bounds, base):
    """One exact world-space lip crop for all before/after states, around the approved frontal orientation."""
    for item in bounds:
        single.check(type(item) is list and len(item) == 2 and
                     all(type(v) is list and len(v) == 3 and all(type(p) is int and abs(p) <= 3_000_000 for p in v)
                         for v in item) and all(a < b for a, b in zip(*item, strict=True)),
                     "Yerel ağız görünüm kutusu geçersiz.")
    single.check(len(bounds) == 2, "İki doğru yerel ağız görünümü gerekli.")
    lower = [min(box[0][i] for box in bounds) for i in range(3)]
    upper = [max(box[1][i] for box in bounds) for i in range(3)]
    center = [round((a + b) / 2) for a, b in zip(lower, upper, strict=True)]
    span = [b - a for a, b in zip(lower, upper, strict=True)]
    single.check(30_000 <= span[0] <= 170_000 and 3_000 <= span[1] <= 90_000 and
                 11_000 <= span[2] <= 95_000 and abs(center[0] - base[0]) <= 45_000 and
                 abs(center[1] - base[1]) <= 240_000 and abs(center[2] - base[2]) <= 210_000,
                 "Konuşma biçimi onaylı ortak baş bölgesi dışında.")
    scale = round(max(span[0] * 1.55, (span[2] + .05 * span[1]) * 1.8) + 10_000)
    return {"hedef_um": center, "olcek_um": scale}
