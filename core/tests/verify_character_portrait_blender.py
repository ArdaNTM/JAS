"""Verify real portrait topology, editability and shoulder motion after GLB import."""
from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path
import struct
import sys

import bmesh
import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from verify_deformable_character_blender import deformed_coordinates


def json_and_binary(path):
    raw = path.read_bytes()
    length, kind = struct.unpack_from("<I4s", raw, 12)
    assert kind == b"JSON"
    return json.loads(raw[20:20+length]), raw[28+length:]


def position_hash(node, doc, raw):
    p = doc["meshes"][node["mesh"]]["primitives"][0]
    v = doc["accessors"][p["attributes"]["POSITION"]]
    buf = doc["bufferViews"][v["bufferView"]]
    start = buf.get("byteOffset", 0) + v.get("byteOffset", 0)
    return hashlib.sha256(raw[start:start+12*v["count"]]).hexdigest()


def portrait_object(part):
    return next(x for x in bpy.context.scene.objects if x.get("aura_portrait_part") == part)


def manifold(obj):
    m = bmesh.new()
    try:
        m.from_mesh(obj.data)
        assert all(e.is_manifold for e in m.edges)
    finally:
        m.free()


def check_editability():
    head = portrait_object("face")
    keys = list(head.data.shape_keys.key_blocks)
    assert len(keys) == 2 and "Gülümseme" in keys[1].name
    before = deformed_coordinates(head)
    keys[1].value = 1.
    bpy.context.view_layer.update()
    after = deformed_coordinates(head)
    assert max((a-b).length for a,b in zip(before, after)) > .005
    keys[1].value = 0.


def check_motion():
    scene = bpy.context.scene
    rig = next(o for o in scene.objects if o.type == "ARMATURE")
    shoulder = bpy.data.objects["Kol.R"]
    indices = {g.name: g.index for g in shoulder.vertex_groups}
    assert "govde" in indices and "ustKol.R" in indices
    fixed = [v.index for v in shoulder.data.vertices if len(v.groups) == 1
             and v.groups[0].group == indices["govde"]]
    blended = [v.index for v in shoulder.data.vertices
               if {g.group for g in v.groups} == {indices["govde"], indices["ustKol.R"]}]
    assert fixed and blended
    assert all(math.isclose(sum(g.weight for g in v.groups), 1., abs_tol=1e-5)
               for v in shoulder.data.vertices)
    rig.animation_data.action = next(x for x in bpy.data.actions if "Selamlama" in x.name)
    start, end = map(round, rig.animation_data.action.frame_range)
    scene.frame_set(start)
    before = deformed_coordinates(shoulder)
    scene.frame_set(round(start + .42*(end-start)))
    after = deformed_coordinates(shoulder)
    assert max((before[i]-after[i]).length for i in fixed) < 1e-5
    assert max((before[i]-after[i]).length for i in blended) > .02


glbs = sys.argv[sys.argv.index("--") + 1:]
faces, hair = set(), set()
for filename in glbs:
    p = Path(filename)
    doc, raw = json_and_binary(p)
    parts = {obj.get("extras", {}).get("aura_portrait_part"): obj for obj in doc["nodes"]}
    faces.add(position_hash(parts["face"], doc, raw))
    hair.add(position_hash(parts["hair"], doc, raw))
    assert len(doc["skins"][0]["joints"]) == 16 and len(doc["animations"]) == 3
    assert len(doc["meshes"][parts["face"]["mesh"]]["primitives"][0]["targets"]) == 1
    assert len([n for n in doc["nodes"] if n.get("extras", {}).get("aura_portrait_part") == "ear"]) == 2

    bpy.ops.wm.open_mainfile(filepath=str(p.with_suffix(".blend")), use_scripts=False)
    for part in ("face", "hair"):
        manifold(portrait_object(part))
    check_editability()
    check_motion()

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(p))
    bpy.context.view_layer.update()
    check_editability()
    check_motion()

assert len(glbs) >= 3
assert len(faces) == len(hair) == len(glbs), (faces, hair)
profiles = set()
traits = set()
for filename in glbs:
    doc, _ = json_and_binary(Path(filename))
    rig = next(n["extras"] for n in doc["nodes"] if "aura_portrait_profile" in n.get("extras", {}))
    profiles.add(rig["aura_portrait_profile"])
    if "aura_portrait_traits_v1" in rig:
        values = tuple(rig["aura_portrait_traits_v1"])
        assert len(values) == 7 and all(-1 <= v <= 1 for v in values)
        traits.add(values)
assert len(profiles) >= 2
if len(glbs) > 3:
    assert len(traits) == len(glbs), "Each story character needs independently varied geometry."

print("PASS: unique face/hair geometries, manifold source, GLB morph editing, weighted shoulder motion through save/reopen and import.")
