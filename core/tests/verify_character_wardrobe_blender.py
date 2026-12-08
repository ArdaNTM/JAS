"""Reopen garment GLBs and source files; verify finite thickness and real skin deformation."""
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


EXPECTED = {
    "saha-ceketi": ("Adım", {"govde", "kok", "ustKol.R", "ustBacak.R"}),
    "atolye-onlugu": ("Adım", {"govde", "kok", "ustBacak.R", "ustBacak.L"}),
    "gozlem-pelerini": ("Selamlama", {"govde", "ustKol.R", "ustKol.L"}),
}


def verify_skin(garment, style):
    rig = next(obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE")
    assert any(mod.type == "ARMATURE" and mod.object == rig for mod in garment.modifiers)
    assert len(garment.data.vertices) > 250
    assert EXPECTED[style][1] <= {g.name for g in garment.vertex_groups}
    assert all(1 <= len(v.groups) <= 4 and math.isclose(sum(g.weight for g in v.groups), 1., abs_tol=1e-5)
               for v in garment.data.vertices)
    animation = EXPECTED[style][0]
    rig.animation_data.action = next(action for action in bpy.data.actions if animation in action.name)
    start, end = map(round, rig.animation_data.action.frame_range)
    bpy.context.scene.frame_set(start)
    before = deformed_coordinates(garment)
    bpy.context.scene.frame_set(round(start + .29*(end-start)))
    after = deformed_coordinates(garment)
    movement = [(a-b).length for a,b in zip(before, after)]
    assert max(movement) > .023, (style, max(movement))
    assert min(movement) < 1e-5, (style, min(movement))


def source_topology(garment):
    mesh = bmesh.new()
    try:
        mesh.from_mesh(garment.data)
        assert all(e.is_manifold for e in mesh.edges)
        assert mesh.calc_volume() > 0.
    finally:
        mesh.free()


def check(path):
    data = path.read_bytes()
    length, kind = struct.unpack_from("<I4s", data, 12)
    assert kind == b"JSON"
    doc = json.loads(data[20:20+length])
    geom = data[28+length:]
    node = next(n for n in doc["nodes"] if n.get("extras", {}).get("aura_garment_primary"))
    style = node["extras"]["aura_garment"]
    skin = doc["skins"][node["skin"]]
    assert len(skin["joints"]) == 16 and len(doc["animations"]) == 3
    primitive = doc["meshes"][node["mesh"]]["primitives"][0]
    attributes = primitive["attributes"]
    assert {"POSITION", "JOINTS_0", "WEIGHTS_0"} <= attributes.keys()
    material = doc["materials"][primitive["material"]]["pbrMetallicRoughness"]
    assert material["metallicFactor"] == 0 and material["roughnessFactor"] > .8
    accessor = doc["accessors"][attributes["POSITION"]]
    offset = doc["bufferViews"][accessor["bufferView"]].get("byteOffset", 0) + accessor.get("byteOffset", 0)
    position_hash = hashlib.sha256(geom[offset:offset+12*accessor["count"]]).hexdigest()
    bpy.ops.wm.open_mainfile(filepath=str(path.with_suffix(".blend")), use_scripts=False)
    garment = next(o for o in bpy.context.scene.objects if o.get("aura_garment_primary"))
    source_topology(garment)
    verify_skin(garment, style)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    bpy.context.view_layer.update()
    garment = next(o for o in bpy.context.scene.objects if o.get("aura_garment_primary"))
    verify_skin(garment, style)
    return style, position_hash


if __name__ == "__main__":
    paths = [Path(p) for p in sys.argv[sys.argv.index("--")+1:]]
    outputs = [check(path) for path in paths]
    assert {style for style,_ in outputs} == EXPECTED.keys()
    assert len({digest for _,digest in outputs}) == 3
    print("PASS: three materially distinct garments, closed editable shells, PBR fabric, normalized skin and actual animation displacement after GLB reimport.")
