"""Portable, bounded two-eye gaze profile for original generated actors."""
from __future__ import annotations

import math
import struct

GAZE_PROFILE = "yatay-bakis-1"
# Anatomical directions: the actor's left is viewer-right when facing camera.
GAZE_TARGETS = (("Bakış sol", 1), ("Bakış sağ", -1))
GAZE_PARTS = {"iris-edge", "iris", "pupil", "eye-glint"}


def selected_actors(requested, cast):
    result = set(requested)
    if len(result) != len(requested) or not result <= {row["id"] for row in cast}:
        raise ValueError("Bakış hedefleri için öyküdeki farklı karakter kimliklerini seç.")
    return result


def require(condition, message):
    if not condition:
        raise ValueError(message)


def vec3(doc, data, index, vertices):
    entries = doc["accessors"]
    require(type(index) is int and 0 <= index < len(entries), "Bakış hedefi dizi adresi geçersiz.")
    entry = entries[index]
    view_index = entry.get("bufferView")
    views = doc["bufferViews"]
    require(set(entry) <= {"bufferView", "byteOffset", "componentType", "count", "type", "min", "max"}
            and entry.get("type") == "VEC3" and entry.get("componentType") == 5126
            and entry.get("count") == vertices and 1 <= vertices <= 12_000
            and type(view_index) is int and 0 <= view_index < len(views),
            "Bakış hedefi gömülü, sınırlı VEC3 dizisi değil.")
    view = views[view_index]
    begin, offset, length = view.get("byteOffset", 0), entry.get("byteOffset", 0), view.get("byteLength")
    require(view.get("buffer") == 0 and "byteStride" not in view
            and all(type(v) is int and v >= 0 for v in (begin, offset, length))
            and (begin + offset) % 4 == 0 and offset + vertices * 12 <= length and begin + length <= len(data),
            "Bakış ağı paket sınırları dışında.")
    return struct.iter_unpack("<fff", memoryview(data)[begin + offset:begin + offset + vertices * 12])


def inspect_gaze(doc, data, nodes, rig, declared):
    eye_nodes = [node for node in nodes if "aura_eye_gaze" in node.get("extras", {}) and node.get("skin") is not None]
    tags = {(node["extras"].get("aura_face_side"), node["extras"].get("aura_portrait_part")) for node in eye_nodes}
    require(declared == rig.get("aura_eye_gaze") == GAZE_PROFILE
            and len(eye_nodes) == 8 and tags == {(side, part) for side in ("L", "R") for part in GAZE_PARTS},
            "Bakış için iki gözde dört ayrı işaretli yüzey gerekli.")
    gaze_names = {name for name, _ in GAZE_TARGETS}
    expected_meshes = {node.get("mesh") for node in eye_nodes}
    tagged_meshes = {i for i, mesh in enumerate(doc["meshes"])
                     if gaze_names.intersection(mesh.get("extras", {}).get("targetNames", []))}
    require(len(expected_meshes) == 8 and tagged_meshes == expected_meshes,
            "Bakış hedefleri yalnız sekiz seçili göz yüzeyinde olabilir.")
    for animation in doc.get("animations", []):
        for channel in animation["channels"]:
            target=channel["target"]
            if target.get("path") == "weights":
                actor_node=nodes[target["node"]]
                require(actor_node.get("mesh") not in expected_meshes,
                        "Bakış hedefleri onaysız klip ağırlıklarıyla sürülemez.")
    distance = None
    for node in eye_nodes:
        require(node["extras"].get("aura_eye_gaze") == GAZE_PROFILE and node.get("skin") == 0,
                "Bakış yüzeyi portre iskeletine bağlı değil.")
        index = node.get("mesh")
        require(type(index) is int and 0 <= index < len(doc["meshes"]), "Bakış ağı eksik.")
        mesh = doc["meshes"][index]
        require(mesh.get("extras", {}).get("targetNames") == ["Göz kapama", *[n for n, _ in GAZE_TARGETS]]
                and mesh.get("weights") == [0, 0, 0] and node.get("weights", [0, 0, 0]) == [0, 0, 0], "Bakış ve göz kırpma hedefleri ayrı ve nötr olmalı.")
        prims = mesh.get("primitives", [])
        require(len(prims) == 1, "Bakış yüzeyi tek malzemeli kapalı bir ağ olmalı.")
        prim = prims[0]
        base = prim["attributes"]["POSITION"]
        entries = doc["accessors"]
        require(type(base) is int and 0 <= base < len(entries), "Bakış temel ağı geçersiz.")
        count = entries[base]["count"]
        targets = prim.get("targets", [])
        require(len(targets) == 3, "Bakışta iki hareket ve bir göz kırpma hedefi gerekli.")
        for target, (_, sign) in zip(targets[1:], GAZE_TARGETS, strict=True):
            for x, y, z in vec3(doc, data, target.get("POSITION"), count):
                require(math.isfinite(x) and .003 <= x * sign <= .009
                        and math.isfinite(y) and abs(y) <= .000003
                        and math.isfinite(z) and abs(z) <= .000003,
                        "Bakış yer değiştirmesi sınır dışında.")
                if distance is None:
                    distance = abs(x)
                require(abs(abs(x) - distance) <= .000003, "İki göz aynı anda aynı yönde hareket etmeli.")
    return True


def has_gaze(doc):
    return any("aura_eye_gaze" in node.get("extras", {}) for node in doc.get("nodes", [])) or any(
        item in ("Bakış sol", "Bakış sağ") for mesh in doc.get("meshes", [])
        for item in mesh.get("extras", {}).get("targetNames", []))
