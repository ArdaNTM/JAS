"""Blender integration verification; pass generated output directory after '--'."""
from __future__ import annotations

import json
import math
from pathlib import Path
import struct
import sys

import bpy


def validate_glb(path):
    payload = path.read_bytes()
    tag, version, size = struct.unpack_from("<4sII", payload)
    assert (tag, version, size) == (b"glTF", 2, len(payload))
    json_length, _ = struct.unpack_from("<I4s", payload, 12)
    scene = json.loads(payload[20:20 + json_length])
    assert scene["skins"] and scene["skins"][0]["inverseBindMatrices"] is not None
    assert len(scene["skins"][0]["joints"]) == 16
    assert sorted(x["name"] for x in scene["animations"]) == ["Adım", "Bekleme", "Selamlama"], [x["name"] for x in scene["animations"]]
    assert all("uri" not in buf for buf in scene["buffers"])
    skinned_meshes = [n for n in scene["nodes"] if "skin" in n]
    assert len(skinned_meshes) == 14
    assert all(
        {"JOINTS_0", "WEIGHTS_0"} <= prim["attributes"].keys()
        for node in skinned_meshes for prim in scene["meshes"][node["mesh"]]["primitives"]
    )


def deformed_coordinates(obj):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    evaluated = obj.evaluated_get(depsgraph)
    mesh = evaluated.to_mesh()
    try:
        return [(evaluated.matrix_world @ v.co).copy() for v in mesh.vertices]
    finally:
        evaluated.to_mesh_clear()


def validate_blend(path):
    bpy.ops.wm.open_mainfile(filepath=str(path), use_scripts=False)
    scene = bpy.context.scene
    assert scene.render.engine == "CYCLES"
    assert len([x for x in scene.objects if x.type == "LIGHT"]) == 3
    shader = bpy.data.materials["Yüzey · SSS"].node_tree.nodes["Principled BSDF"]
    assert .15 < shader.inputs["Subsurface Weight"].default_value < .17
    rig = [o for o in scene.objects if o.type == "ARMATURE"][0]
    right_sleeve, left_sleeve = (bpy.data.objects[f"Kol.{side}"] for side in ("R", "L"))
    flex = [o for o in scene.objects if o.get("aura_deform_region")]
    assert len(flex) == 4 and len(rig.data.bones) == 16
    for obj in flex:
        assert any(len(v.groups) == 2 for v in obj.data.vertices)
        assert all(math.isclose(sum(g.weight for g in v.groups), 1, abs_tol=1e-6) for v in obj.data.vertices)
        assert any(m.type == "ARMATURE" and m.object == rig for m in obj.modifiers)
    scene.frame_set(1)
    right_before, left_before = deformed_coordinates(right_sleeve), deformed_coordinates(left_sleeve)
    scene.frame_set(19)
    right_after, left_after = deformed_coordinates(right_sleeve), deformed_coordinates(left_sleeve)
    assert max((a - b).length for a, b in zip(right_before, right_after)) > .25
    assert max((a - b).length for a, b in zip(left_before, left_after)) < 1e-6
    blend_index = next(v.index for v in right_sleeve.data.vertices if len(v.groups) == 2)
    assert (right_before[blend_index] - right_after[blend_index]).length > .08


def validate_glb_roundtrip(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    bpy.context.view_layer.update()
    rigs = [o for o in bpy.context.scene.objects if o.type == "ARMATURE"]
    assert len(rigs) == 1 and len(rigs[0].data.bones) == 16
    rig = rigs[0]
    sleeves = [x for x in bpy.context.scene.objects if x.get("aura_deform_region")]
    assert len(sleeves) == 4
    for obj in sleeves:
        assert any(m.type == "ARMATURE" and m.object == rig for m in obj.modifiers)
        assert any(len(v.groups) == 2 for v in obj.data.vertices)
    rig.animation_data.action = next(a for a in bpy.data.actions if "Selamlama" in a.name)
    # Imported clip may be rebased relative to source scene. Check within its actual range.
    start, finish = map(round, rig.animation_data.action.frame_range)
    source = next(x for x in sleeves if x.name.startswith("Kol.R"))
    bpy.context.scene.frame_set(start)
    before = deformed_coordinates(source)
    bpy.context.scene.frame_set(round(start + .43 * (finish - start)))
    after = deformed_coordinates(source)
    assert max((a - b).length for a, b in zip(before, after)) > .19


if __name__ == "__main__":
    folder = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
    validate_glb(folder / "aura-karakter.glb")
    validate_blend(folder / "aura-karakter.blend")
    validate_glb_roundtrip(folder / "aura-karakter.glb")
    print("PASS Blender read-back: 16 bones, four blended regions, normalized weights, three GLB clips, true deformation, SSS/Cycles and three lights.")

