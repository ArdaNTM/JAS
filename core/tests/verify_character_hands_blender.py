"""Verify articulated hand geometry and isolated motion after GLB save and import."""
from __future__ import annotations

import json
import math
from pathlib import Path
import struct
import sys

import bmesh
import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from verify_deformable_character_blender import deformed_coordinates


FINGERS = ("serce", "yuzuk", "orta", "isaret", "basparmak")


def hand_objects():
    return {o["aura_hand_side"]: o for o in bpy.context.scene.objects if o.get("aura_hand_side")}


def check_topology(obj):
    m = bmesh.new()
    try:
        m.from_mesh(obj.data)
        assert all(e.is_manifold for e in m.edges)
        assert m.calc_volume() > 0.
        seen, pending = {next(iter(m.verts))}, list(m.verts)[:1]
        while pending:
            for e in pending.pop().link_edges:
                for v in e.verts:
                    if v not in seen:
                        seen.add(v)
                        pending.append(v)
        assert len(seen) == len(m.verts)
    finally:
        m.free()


def check_skin_and_motion():
    rig = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
    assert len(rig.data.bones) == 36
    hands = hand_objects()
    assert set(hands) == {"L", "R"}
    for side, obj in hands.items():
        assert obj["aura_digit_count"] == 5
        assert any(m.type == "ARMATURE" and m.object == rig for m in obj.modifiers)
        assert len(obj.data.vertices) >= 210
        assert all(1 <= len(v.groups) <= 3 and math.isclose(sum(g.weight for g in v.groups), 1., abs_tol=1e-5)
                   for v in obj.data.vertices)
        names = {g.name for g in obj.vertex_groups}
        assert {f"el.{side}", f"onKol.{side}"} <= names
        for finger in FINGERS:
            first, final = f"{finger}.1.{side}", f"{finger}.2.{side}"
            assert {first,final} <= names
            assert rig.data.bones[first].parent.name == f"el.{side}"
            assert rig.data.bones[final].parent.name == first

    palm = hands["R"].vertex_groups["el.R"].index
    anchored = [v.index for v in hands["R"].data.vertices if len(v.groups) == 1 and v.groups[0].group == palm]
    distal_groups = {f: hands["R"].vertex_groups[f"{f}.2.R"].index for f in FINGERS}
    distal_verts = {f: [v.index for v in hands["R"].data.vertices if any(g.group == group and g.weight > .99
                     for g in v.groups)] for f,group in distal_groups.items()}

    rig.animation_data.action = next(x for x in bpy.data.actions if "Kavrama" in x.name)
    start, end = map(round, rig.animation_data.action.frame_range)
    def positions(frame):
        bpy.context.scene.frame_set(frame)
        return {side: deformed_coordinates(obj) for side,obj in hands.items()}

    first, closed, reopen = positions(start), positions(round(start+.42*(end-start))), positions(end)
    movement = {side: [(a-b).length for a,b in zip(first[side], closed[side])] for side in hands}
    assert max(movement["L"]) < 1e-5
    assert max(movement["R"][i] for i in anchored) < 1e-5
    assert all(max(movement["R"][i] for i in indices) > .024 for indices in distal_verts.values())
    assert max((a-b).length for a,b in zip(first["R"], reopen["R"])) < 1e-5
    return max(movement["R"])


def check_asset(path):
    raw = path.read_bytes()
    length, kind = struct.unpack_from("<I4s", raw, 12)
    assert kind == b"JSON"
    tree = json.loads(raw[20:20+length])
    assert len(tree["skins"][0]["joints"]) == 36
    assert {a["name"] for a in tree["animations"]} == {"Adım","Bekleme","Selamlama","Kavrama"}
    for node in tree["nodes"]:
        if node.get("extras", {}).get("aura_hand_side"):
            assert "skin" in node
            for primitive in tree["meshes"][node["mesh"]]["primitives"]:
                assert {"JOINTS_0","WEIGHTS_0"} <= primitive["attributes"].keys()
    bpy.ops.wm.open_mainfile(filepath=str(path.with_suffix(".blend")), use_scripts=False)
    for hand in hand_objects().values():
        check_topology(hand)
    local = check_skin_and_motion()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    bpy.context.view_layer.update()
    imported = check_skin_and_motion()
    print(f"PASS {path.name}: hand topology and 36-bone rig; five right digit tips bend, other hand and palm remain fixed; "
          f"maximum movement {local*1000:.1f} mm source, {imported*1000:.1f} mm GLB.")


if __name__ == "__main__":
    for raw in sys.argv[sys.argv.index("--")+1:]:
        check_asset(Path(raw))
