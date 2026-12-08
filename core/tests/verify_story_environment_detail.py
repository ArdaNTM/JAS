"""Real Blender and glTF acceptance for optional story environment art."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import struct
import sys
import zlib

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
sys.path.insert(0, str(SCRIPTS))
from story_environment_detail import SURFACES, surface_pixels

ART_CHECKS = {
    "avlu": ("entry", 60, {"Tuğla ve harç", "Ahşap damarları", "Sarı yol işareti"}, {"Duyuru çerçevesi", "Saçak kaplama"}),
    "atolye": ("workshop", 52, {"Dokulu kâğıt", "Fırçalı metal", "Ahşap damarları"}, {"Malzeme kutusu", "Tesisat kelepçesi"}),
    "cati": ("roof", 62, {"Yaprak damarları", "Saksı toprağı", "Fırçalı metal"}, {"Bahçe yaprağı", "Çatı korkuluğu"}),
}


def read_glb(path):
    raw = path.read_bytes()
    code, version, length, json_length, json_type = struct.unpack_from("<5I", raw)
    assert (code, version, length, json_type) == (0x46546C67, 2, len(raw), 0x4E4F534A)
    body = 20 + json_length
    bin_length, bin_type = struct.unpack_from("<2I", raw, body)
    assert bin_type == 0x004E4942 and body + 8 + bin_length == len(raw)
    return json.loads(raw[20:body]), raw[body+8:]


def png_labels(data):
    assert data.startswith(b"\x89PNG\r\n\x1a\n")
    width, height = struct.unpack_from(">2I", data, 16)
    cursor = 8
    types = []
    while cursor + 12 <= len(data):
        size = struct.unpack_from(">I", data, cursor)[0]
        end = cursor + 8 + size
        kind = data[cursor+4:cursor+8]
        assert end + 4 <= len(data)
        assert struct.unpack_from(">I", data, end)[0] == zlib.crc32(data[cursor+4:end])
        types.append(kind)
        cursor = end + 4
    assert cursor == len(data) and b"IDAT" in types
    return width, height


def spawn_coordinates(document):
    return {entry["extras"]["aura_character_id"]: tuple(entry.get("translation", [0., 0., 0.]))
            for entry in document["nodes"] if "aura_character_id" in entry.get("extras", {})}


def check_pixels():
    values = {}
    for key, surface in SURFACES.items():
        one = surface_pixels(surface, 48)
        assert one == surface_pixels(surface, 48)
        assert len(one) == 48 * 48 * 4
        assert min(one) >= 0 and max(one) == 1
        assert all(one[i] == 1. for i in range(3, len(one), 4))
        values[key] = hashlib.sha256(struct.pack(f"<{len(one)}f", *one)).hexdigest()
    assert len(set(values.values())) == len(values)
    for size in (True, 16, 512, float("inf")):
        try:
            surface_pixels(SURFACES["stone"], size)
        except ValueError:
            continue
        raise AssertionError("Texture dimensions were not bounded")


def check_export(path, basic, loc, kind, expected_meshes, required_materials, required_parts):
    doc, binary = read_glb(path)
    fallback, _ = read_glb(basic)
    assert spawn_coordinates(doc) == spawn_coordinates(fallback)
    assert set(spawn_coordinates(doc)) == set(loc["cast_ids"])
    assert "animations" not in doc and "skins" not in doc
    assert len(doc["meshes"]) >= expected_meshes
    assert all("uri" not in b for b in doc["buffers"])
    assert not doc.get("cameras")
    assert "KHR_lights_punctual" not in doc.get("extensionsUsed", [])
    assert len(doc["images"]) == len(doc["textures"]) >= 6
    surface_labels = {m["name"] for m in doc["materials"]}
    assert required_materials <= surface_labels
    names = {node.get("name", "") for node in doc["nodes"]}
    assert all(any(name.startswith(prefix) for name in names) for prefix in required_parts)
    assert any(node.get("extras", {}).get("aura_detail_recipe") == kind for node in doc["nodes"])
    image_hashes = set()
    for image in doc["images"]:
        assert "uri" not in image and image["mimeType"] == "image/png"
        view = doc["bufferViews"][image["bufferView"]]
        start = view.get("byteOffset", 0)
        data = binary[start:start+view["byteLength"]]
        assert png_labels(data) == (96, 96)
        image_hashes.add(hashlib.sha256(data).hexdigest())
    assert len(image_hashes) == len(doc["images"])
    for mesh in doc["meshes"]:
        assert all("TEXCOORD_0" in p["attributes"] and p.get("material") is not None
                   for p in mesh["primitives"])
    for m in doc["materials"]:
        pbr = m["pbrMetallicRoughness"]
        assert m["extras"]["aura_texture_origin"] == "yerel-deterministik-v1"
        assert 0 <= pbr["metallicFactor"] <= 1 and 0 < pbr["roughnessFactor"] <= 1
    return len(doc["meshes"]), len(doc["images"])


def check_blender(blend, path, output, cast):
    import bpy
    from mathutils import Vector
    bpy.ops.wm.open_mainfile(filepath=str(blend), use_scripts=False)
    scene = bpy.context.scene
    assert scene.render.engine == "CYCLES" and scene.camera
    assert sum(o.type == "LIGHT" for o in scene.objects) == 3
    assert all(i.packed_file for i in bpy.data.images if "yerel doku" in i.name)
    details = [obj for obj in scene.objects if "aura_detail_surface" in obj]
    spawns = [obj for obj in scene.objects if "aura_character_id" in obj]
    assert set(obj["aura_character_id"] for obj in spawns) == set(cast)
    for obj in details:
        corners = [obj.matrix_world @ Vector(corner) for corner in obj.bound_box]
        limits = [(min(co[axis] for co in corners), max(co[axis] for co in corners)) for axis in range(3)]
        assert all(abs(n) < 15 for bounds in limits for n in bounds)
        # A conservative clearance check of authored details only. It is not
        # a navigation or physics simulation of the complete game level.
        for spawn in spawns:
            point = spawn.matrix_world.translation
            overlaps = all(limits[axis][0] < point[axis] + extent and limits[axis][1] > point[axis] - extent
                           for axis, extent in enumerate((.18,.18,.1)))
            assert not overlaps, (obj.name, spawn.name)
    if output:
        scene.render.filepath = str(output)
        scene.render.resolution_percentage = 75
        scene.cycles.samples = 36
        bpy.ops.render.render(write_still=True)
        assert png_labels(output.read_bytes()) == (540,375)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    assert {obj["aura_character_id"] for obj in bpy.context.scene.objects if "aura_character_id" in obj} == set(cast)
    assert sum(obj.type == "MESH" for obj in bpy.context.scene.objects) >= 60
    assert any(mat.use_nodes and any(n.type == "TEX_IMAGE" for n in mat.node_tree.nodes)
               for mat in bpy.data.materials if mat.node_tree)


def main(detail: Path, basic: Path, renders: Path | None):
    check_pixels()
    manifest = json.loads((detail / "manifest.json").read_text())
    baseline = json.loads((basic / "manifest.json").read_text())
    assert manifest["brief_sha256"] == baseline["brief_sha256"]
    assert manifest["characters"] and len(manifest["characters"]) == len(baseline["characters"])
    assert [r["cast_ids"] for r in manifest["locations"]] == [r["cast_ids"] for r in baseline["locations"]]
    if renders:
        renders.mkdir(exist_ok=False)
    for location in manifest["locations"]:
        key = location["id"]
        kind, expected_meshes, materials, parts = ART_CHECKS[key]
        glb = detail / location["files"]["glb"]["file"]
        blend = detail / location["files"]["blend"]["file"]
        for file in location["files"].values():
            raw = (detail / file["file"]).read_bytes()
            assert len(raw) == file["bytes"] and hashlib.sha256(raw).hexdigest() == file["sha256"]
        mesh_count, images = check_export(glb, basic/glb.name, location, kind, expected_meshes, materials, parts)
        output = renders / (key+".png") if renders else None
        check_blender(blend, glb, output, location["cast_ids"])
        print(f"PASS {key}: {mesh_count} meshes, {images} distinct embedded PNG textures, editable Blender reopen and GLB import.")
    print("PASS: optional art pass is real, self-contained, and preserves every story spawn identity and transform.")


if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    main(Path(args[0]), Path(args[1]), Path(args[2]) if len(args) > 2 else None)
