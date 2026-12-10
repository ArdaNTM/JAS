"""Reproduce one reviewed, noncanonical Derin optical experiment.

The selected source and iris atlases must match one pinned recipe. The writer
repartitions the existing two eyes without regenerating the face, rig, UVs,
weights or original buffer. It neither executes a model nor enables the inert
corneal marker in a renderer. Only an explicit separate new file is written.
"""
from __future__ import annotations

import argparse
from collections import defaultdict
from copy import deepcopy
from dataclasses import dataclass
import math
import os
from pathlib import Path
import struct
import tempfile

from derive_story_actor_opaque_skin import _compile
from story_actor_hair_revision_evidence import _decoded
from story_actor_recipe_preflight import ACTOR, directory, digest, encode, equal_hash, need, open_regular, still_dimensions
from story_godot_export import StoryExportError

SOURCE = "de34edb5b08198d08a13a3bc7e70078030cfc56618f779e4837524105bf23ccc"
SOURCE_SIZE = 30_608_212
ORIGINAL_BUFFER = 30_561_312
ORIGINAL_NAME = "karakter.glb"
OUTPUT_NAME = "derin-goz-denemesi.glb"
EYES = "Ayrı göz küreleri"
MARKER = "AURA_CORNEA_COMPAT_OPT_IN"
INNER = "Derin • düzenlenebilir iris stroma"
ATLAS_SIZE = 1024
ATLAS_BYTES = 1_000_000
ATLAS_PINS = {
    "iris-pigment.png": "f833a508140f7d309be0da97ea3c49f73a14356f6d56d091168dfaaadcb07856",
    "iris-relief-normal.png": "b888a4488f7db145bdefeb95ef9fcba9e596c9fd5e6b0417eaed945c0f139efc",
    "iris-rough-sclera.png": "d1cd48b62d718c15fc993b09aea5c9e18c69e1af220aafa45cbe8c0e24a4b9ee",
}
OUTPUT_PIN = "1564fa0b8f28a6a31dbbbfc6a520f7331418ec5fa7424b1a343b62737fa268d9"


@dataclass(frozen=True)
class Surface:
    mesh_id: int
    primitive: dict
    iris: tuple[tuple[int, int, int], ...]
    cornea: tuple[tuple[int, int, int], ...]


def own_access(rows, i):
    need(type(i) is int and 0 <= i < len(rows) and type(rows[i]) is dict,
         "Göz dizisi beklenen GLB tablosunda bulunamadı.")
    return rows[i]


def packed(doc, buf, idx, *, count, shape, component, length, target):
    a = own_access(doc["accessors"], idx)
    fields = {"bufferView", "componentType", "count", "type"}
    allowed = fields | ({"min", "max"} if shape == "VEC3" else set())
    need(set(a) == allowed and a["componentType"] == component and a["type"] == shape
         and a["count"] == count, "Göz dizisinin yalın eleman biçimi değişti.")
    v = own_access(doc["bufferViews"], a["bufferView"])
    need(set(v) == {"buffer", "byteLength", "byteOffset", "target"} and v["buffer"] == 0
         and v["target"] == target and v["byteLength"] == length
         and type(v["byteOffset"]) is int and v["byteOffset"] % 4 == 0
         and 0 <= v["byteOffset"] <= len(buf) - length,
         "Göz dizisi kendi hizalı ikili alanını doldurmalı.")
    offset = v["byteOffset"]
    return buf[offset:offset+length]


def partition(vertices, faces):
    # The approved GLB duplicates some positions across seam/attribute
    # discontinuities. Weld by exact position only for traversal, never in
    # the output; triangle index order, UV and skin references stay intact.
    adjacency = defaultdict(set)
    used = set()
    for face in faces:
        need(len(face) == 3 and all(type(i) is int and 0 <= i < len(vertices) for i in face),
             "Göz yüzeyi üç geçerli köşe indisi gerektirir.")
        points = {vertices[i] for i in face}
        need(len(points) == 3, "Gözde bir yüzey üç farklı konum içermeli.")
        used.update(face)
        for point in points:
            adjacency[point].update(points)
    need(len(used) == len(vertices), "Sabit göz ağına kullanılmayan köşe eklenmiş.")
    identities = {}
    groups = []
    for point in adjacency:
        if point in identities:
            continue
        need(len(groups) < 4, "Tam dört bağlı göz alt yüzeyi gerekli.")
        code = len(groups)
        group = [point]
        identities[point] = code
        for current in group:
            for vertex in adjacency[current]:
                if vertex not in identities:
                    identities[vertex] = code
                    group.append(vertex)
        groups.append(group)
    counts = [0] * len(groups)
    labels = []
    for face in faces:
        kind, = {identities[vertices[index]] for index in face}
        counts[kind] += 1
        labels.append(kind)
    need(sorted((len(points), counts[i]) for i, points in enumerate(groups)) ==
         [(256, 490), (256, 490), (276, 530), (276, 530)],
         "İki kornea ve iki iris alt yüzeyinin kaynak şekli eşleşmiyor.")
    lids = {False: {}, True: {}}
    for i, values in enumerate(groups):
        sign = values[0][0] > 0
        need(all((v[0] > 0) == sign and v[0] != 0 for v in values),
             "Sağ ve sol göz alt yüzeyleri ayrık kalmalı.")
        owned = len(values) == 256
        need(owned not in lids[sign], "Her yanda bir kornea ve bir iris olmalı.")
        lids[sign][owned] = max(v[2] for v in values)
    need(all(set(row) == {True, False} and .001 < row[True] - row[False] < .004
             for row in lids.values()), "Mevcut kornea iris düzleminin önünde kalmalı.")
    if any(type(p) is not tuple for p in faces):
        faces = tuple(map(tuple, faces))
    iris = tuple(face for face, kind in zip(faces, labels, strict=True) if len(groups[kind]) == 276)
    cornea = tuple(face for face, kind in zip(faces, labels, strict=True) if len(groups[kind]) == 256)
    need(len(iris) == 1060 and len(cornea) == 980, "Göz bölmeleri bütün özgün üçgenleri korumalı.")
    return iris, cornea


def source_eye(doc, buf):
    nodes = [r for r in doc["nodes"] if r.get("name") == EYES]
    need(len(nodes) == 1 and set(nodes[0]) == {"mesh", "skin", "name"}, "Tek de34 göz ağı gerekli.")
    mesh_id = nodes[0]["mesh"]
    need(sum(row.get("mesh") == mesh_id for row in doc["nodes"]) == 1,
         "Göz ağı birden çok düğüm tarafından paylaşılamaz.")
    mesh = own_access(doc["meshes"], mesh_id)
    need(len(mesh["primitives"]) == 1, "Başlangıçta tek birleşik göz yüzeyi gerekli.")
    p = mesh["primitives"][0]
    need(set(p) == {"attributes","indices","material"} and
         set(p["attributes"]) == {"POSITION", "NORMAL", "TEXCOORD_0", "TANGENT", "JOINTS_0", "WEIGHTS_0"},
         "Özgün göz ağı bütün ağırlıklarını, normallerini ve dokusunu içermeli.")
    pos = packed(doc, buf, p["attributes"]["POSITION"], count=1076, shape="VEC3",
                 component=5126, length=12_912, target=34962)
    idx = packed(doc, buf, p["indices"], count=6120, shape="SCALAR",
                 component=5123, length=12_240, target=34963)
    vertices = list(struct.iter_unpack("<fff", pos))
    need(all(all(math.isfinite(x) for x in point) for point in vertices), "Göz konumları sonlu değer olmalı.")
    inner, shell = partition(vertices, tuple(struct.iter_unpack("<HHH", idx)))
    return Surface(mesh_id, p, inner, shell)


class AppendOnly:
    def __init__(self, doc, old):
        self.doc = doc
        self.buf = bytearray(old)

    def push(self, payload, kind=None):
        need(len(self.buf) % 4 == 0, "Yeni GLB alanı hizalı değil.")
        views = self.doc["bufferViews"]
        index = len(views)
        row = {"buffer": 0, "byteOffset": len(self.buf), "byteLength": len(payload)}
        if kind is not None:
            row["target"] = kind
        views.append(row)
        self.buf.extend(payload)
        self.buf.extend(bytes(-len(payload) % 4))
        return index

    def texture(self, filename, data, sampler):
        images, textures = self.doc["images"], self.doc["textures"]
        index = len(textures)
        textures.append({"sampler": sampler, "source": len(images)})
        images.append({"bufferView": self.push(data), "mimeType": "image/png", "name": filename})
        return index

    def surface(self, src, material, faces):
        out = deepcopy(src)
        entries = self.doc["accessors"]
        mats = self.doc["materials"]
        out["material"] = len(mats)
        out["indices"] = len(entries)
        scalars = b"".join(struct.pack("<HHH", *face) for face in faces)
        entries.append({"count": len(faces) * 3, "bufferView": self.push(scalars, 34963),
                        "type": "SCALAR", "componentType": 5123})
        mats.append(material)
        return out


def optical_model(source, writer, selected, atlases):
    inner = deepcopy(own_access(source["materials"], selected.primitive["material"]))
    need(inner["alphaMode"] == "BLEND" and inner["doubleSided"] and
         set(inner["extensions"]) == {"KHR_materials_clearcoat", "KHR_materials_specular"},
         "Onaylı önceki göz malzemesinin birleşik çizimi bekleniyor.")
    inner["name"] = INNER
    inner["alphaMode"] = "OPAQUE"
    inner["doubleSided"] = False
    inner["pbrMetallicRoughness"]["roughnessFactor"] = 1.
    inner["extensions"].pop("KHR_materials_clearcoat")
    inner["extensions"]["KHR_materials_specular"] = {"specularFactor": .38}
    sampler = own_access(source["textures"], inner["pbrMetallicRoughness"]["baseColorTexture"]["index"])["sampler"]
    inner["pbrMetallicRoughness"]["baseColorTexture"] = {
        "index": writer.texture("iris-pigment.png", atlases["iris-pigment.png"], sampler)}
    inner["normalTexture"] = {
        "index": writer.texture("iris-relief-normal.png", atlases["iris-relief-normal.png"], sampler),
        "scale": .58}
    inner["pbrMetallicRoughness"]["metallicRoughnessTexture"] = {
        "index": writer.texture("iris-rough-sclera.png", atlases["iris-rough-sclera.png"], sampler)}
    shell = {"name": MARKER, "alphaMode": "BLEND",
             "pbrMetallicRoughness": {"baseColorFactor": [1, 1, 1, 0],
                                      "roughnessFactor": .255, "metallicFactor": 0}}
    return inner, shell


def checked_atlases(selected):
    need(set(selected) == set(ATLAS_PINS), "Bu denemeye yalnız üç sabit atlas gerekir.")
    for name in ATLAS_PINS:
        b = selected[name]
        need(type(b) is bytes and 0 < len(b) <= ATLAS_BYTES
             and equal_hash(ATLAS_PINS[name], digest(b)) and still_dimensions(b) == (ATLAS_SIZE, ATLAS_SIZE),
             f"{name}: seçilen geçerli atlasın izi veya boyutu eşleşmedi.")
    return selected


def derive(raw, atlases):
    need(type(raw) is bytes and len(raw) == SOURCE_SIZE and equal_hash(SOURCE, digest(raw)),
         "Önce asıl incelenmiş Derin GLB’si gerekli.")
    checked_atlases(atlases)
    original, buf = _decoded(raw)
    need(len(buf) == ORIGINAL_BUFFER and original["buffers"] == [{"byteLength": ORIGINAL_BUFFER}],
         "Kaynak GLB'nin tek gömülü veri alanı değişmiş.")
    selected = source_eye(original, buf)
    changed = deepcopy(original)
    stage = AppendOnly(changed, buf)
    inner, shell = optical_model(changed, stage, selected, atlases)
    target = changed["meshes"][selected.mesh_id]
    target["primitives"] = [stage.surface(selected.primitive, inner, selected.iris),
                            stage.surface(selected.primitive, shell, selected.cornea)]
    changed["buffers"][0]["byteLength"] = len(stage.buf)
    out = _compile(changed, stage.buf)
    need(equal_hash(OUTPUT_PIN, digest(out)), "Üretilen deneme, sabit göz çıktısı iziyle eşleşmedi.")
    return out, {"surum": 1, "karakter": ACTOR, "kaynak_sha256": SOURCE, "cikti_sha256": OUTPUT_PIN,
                 "korunan_orijinal_bayt": ORIGINAL_BUFFER, "iris_ucgenleri": len(selected.iris),
                 "kornea_ucgenleri": len(selected.cornea), "kornea_gosterimi_pasif": True,
                 "varsayilan_degistirilmedi": True, "gorsel_kabul": False}


def save_new(source, atlas_folder, output_folder):
    source_parent, atlas, out = directory(source.parent), directory(atlas_folder), directory(output_folder)
    for root in (source_parent, atlas):
        need(root != out and root not in out.parents and out not in root.parents,
             "Deneme yalnız ayrı, boş bir çıktı klasörüne yazılabilir.")
    need(source.name == ORIGINAL_NAME and not any(out.iterdir()), "Sabit girdi adı ve boş çıktı klasörü gerekli.")
    need({p.name for p in atlas.iterdir()} == set(ATLAS_PINS), "Atlas klasöründe yalnız seçili üç dosya olmalı.")
    _, _, raw = open_regular(source_parent / ORIGINAL_NAME, SOURCE_SIZE, True)
    maps = {name: open_regular(atlas / name, ATLAS_BYTES, True)[2] for name in ATLAS_PINS}
    payload, report = derive(raw, maps)
    name = None
    try:
        # A partial output never receives the public leaf name, and a
        # concurrent existing file cannot be silently overwritten.
        with tempfile.NamedTemporaryFile(dir=out, prefix=".aura-iris-", delete=False) as handle:
            name = Path(handle.name)
            handle.write(payload)
            handle.flush()
            os.fsync(handle.fileno())
        os.link(name, out / OUTPUT_NAME, follow_symlinks=False)
    finally:
        if name is not None:
            name.unlink(missing_ok=True)
    return report


def main():
    parser = argparse.ArgumentParser(description="Tek Derin için yerel ve ayrı optik deneme GLB’si oluştur.")
    parser.add_argument("--onceki", required=True, type=Path)
    parser.add_argument("--atlaslar", required=True, type=Path)
    parser.add_argument("--cikti-klasoru", required=True, type=Path)
    args = parser.parse_args()
    try:
        print(encode(save_new(args.onceki, args.atlaslar, args.cikti_klasoru)).decode("utf-8"), end="")
    except (OSError, StoryExportError, ValueError, TypeError, KeyError, IndexError, struct.error) as error:
        parser.exit(1, f"Yerel optik deneme yazılmadı: {error}\n")


if __name__ == "__main__":
    main()
