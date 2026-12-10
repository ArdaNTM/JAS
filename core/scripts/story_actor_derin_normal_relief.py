"""Read-only evidence for a single new Derin skin normal map.

The reference is the exact reviewed Derin skin option. The selected candidate
may append one embedded image without rewriting any existing vertex, UV, rig,
animation, or image bytes. This does not open or promote the candidate, attest
to its author, or verify its appearance in a renderer.
"""
from __future__ import annotations

import argparse
from collections import defaultdict
from copy import deepcopy
from dataclasses import dataclass
from itertools import zip_longest
import math
from pathlib import Path
import re
import struct

from story_actor_hair_revision_evidence import _decoded
from story_actor_recipe_preflight import ACTOR, ROLE, digest, directory, encode, equal_hash, linked_scene, need, open_regular, png_chunks, still_dimensions
from story_actor_recipe_review_handoff import bounded_still_rows
from story_godot_export import StoryExportError

REFERENCE = "de34edb5b08198d08a13a3bc7e70078030cfc56618f779e4837524105bf23ccc"
REFERENCE_SIZE = 30_608_212
NORMAL_SIZE = 1024
PNG_LIMIT = 4_500_000
MODEL = "karakter.glb"
MATERIAL = ROLE + ".body"
NORMAL_SCALE = 0.3400000035762787
MAP_LABEL = re.compile(r"[a-zA-Z0-9ÇĞİÖŞÜçğıöşü_. -]{1,96}\Z")


@dataclass(frozen=True)
class Normals:
    index: int
    sampler: int
    image: bytes


def at(rows, index):
    need(type(rows) is list and type(index) is int and 0 <= index < len(rows)
         and type(rows[index]) is dict, "Normal doku tablosunda geçersiz başvuru.")
    return rows[index]


def body_slot(doc: dict) -> int:
    matching = [i for i, material in enumerate(doc["materials"]) if material.get("name") == MATERIAL]
    need(len(matching) == 1, "Yalnız tek Derin ten malzemesi incelenebilir.")
    idx = matching[0]
    skin_nodes = [row for row in doc["nodes"] if row.get("name") == ROLE and "mesh" in row]
    need(len(skin_nodes) == 1, "Sabit Derin ten ağı bulunamadı.")
    body = at(doc["meshes"], skin_nodes[0]["mesh"])
    uses = [primitive for mesh in doc["meshes"] for primitive in mesh["primitives"] if primitive.get("material") == idx]
    need(len(uses) == 1 and len(body["primitives"]) == 1 and uses[0] is body["primitives"][0]
         and doc["materials"][idx].get("alphaMode") == "OPAQUE",
         "Ten normal dokusu yalnız opak Derin gövdesine ait olmalı.")
    return idx


def normal_entry(doc: dict, binary: memoryview, material: int) -> Normals:
    property_ = doc["materials"][material]["normalTexture"]
    need(type(property_) is dict and set(property_) == {"index", "scale"}
         and property_["scale"] == NORMAL_SCALE, "Ten normal gücü veya UV yönlendirmesi değişti.")
    index = property_["index"]
    row = at(doc["textures"], index)
    need(set(row) <= {"source", "sampler", "name"}, "Normal doku ayrı yola ya da uzantıya bağlanamaz.")
    sampler = row["sampler"]
    at(doc["samplers"], sampler)
    image = at(doc["images"], row["source"])
    need(set(image) <= {"bufferView", "mimeType", "name"} and image["mimeType"] == "image/png",
         "Normal doku yalnız gömülü PNG olarak incelenebilir.")
    view = at(doc["bufferViews"], image["bufferView"])
    start, size = view.get("byteOffset", 0), view["byteLength"]
    need(set(view) <= {"buffer", "byteLength", "byteOffset"} and view["buffer"] == 0
         and type(start) is int and type(size) is int and 0 <= start < start + size <= len(binary)
         and size <= PNG_LIMIT, "Gömülü normal doku sınır dışında.")
    return Normals(index, sampler, bytes(binary[start:start + size]))


def comparison_graph(old, new, previous, current, body):
    # Reconstruct the only acceptable post state, not a shallow list of
    # expected changes; every unrelated node/material/rig field is compared.
    expected = deepcopy(old)
    for name in ("textures", "images", "bufferViews"):
        need(len(new[name]) == len(old[name]) + 1, "Her normal doku tablosuna yalnız bir kayıt eklenebilir.")
    texture, image, view = (new[key][-1] for key in ("textures", "images", "bufferViews"))
    wanted_texture = {"sampler": previous.sampler, "source": len(old["images"])}
    wanted_image = {"mimeType": "image/png", "bufferView": len(old["bufferViews"])}
    for actual, wanted in ((texture, wanted_texture), (image, wanted_image)):
        if "name" in actual:
            label = actual["name"]
            need(type(label) is str and MAP_LABEL.fullmatch(label), "Normal doku etiketi geçersiz.")
            wanted["name"] = label
    need(encode(texture) == encode(wanted_texture) and encode(image) == encode(wanted_image),
         "Yeni normal haritası önceki örneklemeyi ve tek gömülü PNG bağını korumalı.")
    start = len(previous.binary)
    amount = len(current.normal.image)
    need(current.normal.index == len(old["textures"])
         and encode(view) == encode({"buffer": 0, "byteOffset": start, "byteLength": amount}),
         "Yeni normal PNG önceki verinin sonuna bağımsız olarak eklenmeli.")
    end = start + amount
    rounded = (end + 3) & ~3
    padding = current.binary[end:]
    declared = new["buffers"][0]["byteLength"]
    need(len(current.binary) == rounded and declared in {end, rounded} and not any(padding)
         and current.binary[:start] == previous.binary,
         "Önceki ikili model verisi veya sıfır hizalama baytları değişti.")
    expected["buffers"][0]["byteLength"] = declared
    expected["textures"].append(wanted_texture)
    expected["images"].append(wanted_image)
    expected["bufferViews"].append({"buffer": 0, "byteOffset": start, "byteLength": amount})
    expected["materials"][body]["normalTexture"]["index"] = len(old["textures"])
    need(encode(expected) == encode(new), "Gövdedeki yeni normal dokusu dışında GLB bildirimi değişti.")


@dataclass(frozen=True)
class Side:
    binary: memoryview
    normal: Normals

    @property
    def sampler(self) -> int:
        return self.normal.sampler


class SurfaceCoverage:
    """Static texture-space witness from the actual pinned base triangles.

    This counts changed pixel centres in the authored base UV atlas. It is
    not a screen-space visibility, deformation, lighting or quality claim.
    """
    CELL = 32
    EPSILON = 1e-8

    def __init__(self, uv, indices, size=NORMAL_SIZE):
        self.size = size
        self.bins = defaultdict(list)
        limit = (size + self.CELL - 1) // self.CELL
        for offset in range(0, len(indices), 3):
            vertices = [uv[i] for i in indices[offset:offset+3]]
            a, b, c = vertices
            area = self.edge(a, b, c)
            if abs(area) <= self.EPSILON:
                continue
            def tiles(axis):
                coords = [item[axis] for item in vertices]
                lower = max(0, math.floor(min(coords) * size / self.CELL))
                upper = min(limit - 1, math.floor(max(coords) * size / self.CELL))
                return range(lower, upper + 1)
            for cell_y in tiles(1):
                for cell_x in tiles(0):
                    self.bins[(cell_x, cell_y)].append((a,b,c,area))
        need(bool(self.bins), "Önceki Derin UV atlasında gerçek yüzey yok.")

    @staticmethod
    def edge(a,b,p):
        return (b[0]-a[0])*(p[1]-a[1]) - (p[0]-a[0])*(b[1]-a[1])

    def covers(self, x, y):
        p = ((x + .5) / self.size, (y + .5) / self.size)
        for a,b,c,area in self.bins.get((x // self.CELL, y // self.CELL), ()):
            if all(self.edge(u,v,p)/area >= -self.EPSILON for u,v in ((a,b),(b,c),(c,a))):
                return True
        return False


def body_uv_coverage(doc, source, skin):
    primitives = [p for mesh in doc["meshes"] for p in mesh["primitives"] if p.get("material") == skin]
    need(len(primitives) == 1, "Ten UV kanalı tek yüzeye bağlı olmalı.")
    surface = primitives[0]
    def typed(index, fmt, kind, expected_type, count_limit):
        access = at(doc["accessors"], index)
        need(access.get("componentType") == kind and access.get("type") == expected_type
             and "sparse" not in access and not access.get("normalized"), "Ten UV veya indis kanalı geçersiz.")
        count = access["count"]
        view = at(doc["bufferViews"], access["bufferView"])
        item = struct.Struct(fmt)
        shift = access.get("byteOffset",0)
        start = view.get("byteOffset",0)
        need(type(count) is int and 0 < count <= count_limit and type(shift) is int
             and type(start) is int and view.get("buffer") == 0 and "byteStride" not in view
             and 0 <= shift and shift + count * item.size <= view["byteLength"]
             and 0 <= start <= start + shift + count * item.size <= len(source),
             "Ten UV tablosu gerçek veri sınırını aşıyor.")
        return list(item.iter_unpack(source[start+shift:start+shift+count*item.size]))
    uv = typed(surface["attributes"]["TEXCOORD_0"], "<2f", 5126, "VEC2", 60_000)
    need(all(math.isfinite(x) and -.01 <= x <= 1.01 for pair in uv for x in pair),
         "Ten UV atlası incelenen tek Normal alanı dışında.")
    index = surface["indices"]
    kind = at(doc["accessors"], index)["componentType"]
    need(kind in (5121,5123,5125), "Ten UV üçgen indis türü geçersiz.")
    numbers = typed(index, {5121:"<B",5123:"<H",5125:"<I"}[kind], kind, "SCALAR", 300_000)
    flat = [row[0] for row in numbers]
    need(len(flat)%3 == 0 and all(i < len(uv) for i in flat), "Ten UV üçgeni olmayan bir köşeye bağlı.")
    return SurfaceCoverage(uv,flat,NORMAL_SIZE)


def _normal_rows(data, reference=False):
    chunks = [data[:8]]
    notes = set()
    started = False
    for name, body, original in png_chunks(data):
        fixed_reference_notes = {b"eXIf":54, b"oFFs":9}
        if reference and name in fixed_reference_notes:
            need(not started and name not in notes and len(body) == fixed_reference_notes[name],
                 "Normal PNG üst verisi geçersiz.")
            notes.add(name)
        else:
            chunks.append(original)
        if name == b"IDAT":
            started = True
    payload = b"".join(chunks)
    need(still_dimensions(payload) == (NORMAL_SIZE, NORMAL_SIZE),
         "Normal haritası aynı sabit 1024 × 1024 UV ölçüsünde olmalı.")
    for row, stride in bounded_still_rows(payload):
        if stride == 4:
            need(row[3::4].count(255) == NORMAL_SIZE, "Normal haritasına saydamlık eklenemez.")
        yield row, stride


def pixel_metrics(before, after, coverage):
    changes = 0
    above = 0
    covered = 0
    maximum = 0
    first_x = first_y = NORMAL_SIZE
    last_x = last_y = -1
    for y, (old, new) in enumerate(zip_longest(_normal_rows(before, reference=True), _normal_rows(after))):
        need(old is not None and new is not None and y < NORMAL_SIZE, "İki normal haritasının satırları eşleşmiyor.")
        a, ac = old
        b, bc = new
        for x in range(NORMAL_SIZE):
            i, j = x * ac, x * bc
            ar, ag, az = a[i], a[i + 1], a[i + 2]
            br, bg, bz = b[j], b[j + 1], b[j + 2]
            delta = max(abs(ar - br), abs(ag - bg), abs(az - bz))
            if delta:
                changes += 1
                if delta >= 4:
                    above += 1
                    covered += int(coverage.covers(x,y))
                maximum = max(maximum, delta)
                first_x = min(first_x, x)
                first_y = min(first_y, y)
                last_x = max(last_x, x)
                last_y = max(last_y, y)
    need(changes > 0, "Normal haritası aynı pikselleri içeriyor; gerçek değişiklik yok.")
    need(covered > 0, "Normal değişikliği tenin gerçek UV yüzeyine anlamlı biçimde düşmüyor.")
    return {"genislik": NORMAL_SIZE, "yukseklik": NORMAL_SIZE, "degisen_piksel": changes,
            "dort_ve_ustu": above, "yuzeyde_dort_ve_ustu": covered,
            "yuzey_disinda_dort_ve_ustu": above - covered, "en_buyuk_kanal_farki": maximum,
            "uv_piksel_siniri": [first_x, first_y, last_x, last_y]}


def compare(before: bytes, after: bytes, candidate: str):
    need(len(before) == REFERENCE_SIZE and equal_hash(REFERENCE, digest(before)),
         "Önce sabit ve incelenmiş Derin cilt GLB’si gerekli.")
    need(REFERENCE_SIZE < len(after) <= REFERENCE_SIZE + PNG_LIMIT + 8192
         and equal_hash(candidate, digest(after)), "Aday GLB’nin tam izi veya dosya boyutu doğrulanamadı.")
    old, source = _decoded(before)
    new, result = _decoded(after)
    skin = body_slot(old)
    need(body_slot(new) == skin, "Denetlenen ten malzemesinin yeri değişti.")
    previous = Side(source, normal_entry(old, source, skin))
    current = Side(result, normal_entry(new, result, skin))
    comparison_graph(old, new, previous, current, skin)
    structure = linked_scene(old, source)
    candidate_structure = linked_scene(new, result)
    need({**structure, "gomulu_doku": structure["gomulu_doku"] + 1} == candidate_structure,
         "Bir gömülü doku dışında Derin’in taşınabilir iskelet doğrulaması değişti.")
    coverage = body_uv_coverage(old, source, skin)
    metrics = pixel_metrics(previous.normal.image, current.normal.image, coverage)
    return {"surum": 1, "profil": "derin-tek-yuz-normal-farki-1", "karakter": ACTOR,
            "onceki_glb_sha256": REFERENCE, "aday_glb_sha256": candidate,
            "onceki_normal_sha256": digest(previous.normal.image), "aday_normal_sha256": digest(current.normal.image),
            "korunan_ikili_bayt": len(source), "iskelet": structure, "normal_olcumu": metrics,
            "motor_calistirildi": False, "gorsel_kabul": False, "uretim_yetkisi": False}


def verify(reference: Path, candidate: Path, approval: str):
    need(reference.name == candidate.name == MODEL and directory(reference.parent) != directory(candidate.parent),
         "İki sabit adlı GLB ayrı kaynak klasörlerinden seçilmeli.")
    need(equal_hash(approval, approval), "Adayın ayrı kaydedilmiş tam SHA-256 izi gerekli.")
    _, _, old_bytes = open_regular(reference, REFERENCE_SIZE, True)
    _, _, new_bytes = open_regular(candidate, REFERENCE_SIZE + PNG_LIMIT + 8192, True)
    return compare(old_bytes, new_bytes, approval)


def main():
    parser = argparse.ArgumentParser(description="Tek Derin yüz normal haritasının değişimini yerelde denetle.")
    parser.add_argument("--onceki", required=True, type=Path)
    parser.add_argument("--aday", required=True, type=Path)
    parser.add_argument("--aday-izi", required=True)
    opts = parser.parse_args()
    try:
        result = verify(opts.onceki, opts.aday, opts.aday_izi)
    except (OSError, StoryExportError, ValueError, TypeError, IndexError, KeyError, AttributeError, RecursionError, struct.error) as error:
        parser.exit(1, f"Normal haritası karşılaştırılamadı: {error}\n")
    print(encode(result).decode("utf-8"), end="")


if __name__ == "__main__":
    main()
