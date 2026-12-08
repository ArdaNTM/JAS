"""Reopen original shoes and verify material/geometry plus ankle deformation."""
from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path
import struct
import sys

import bmesh
import bpy

sys.path.insert(0,str(Path(__file__).resolve().parent))
from verify_deformable_character_blender import deformed_coordinates

PARTS = {
    "yuruyus-botu": {"upper","sole","tread","laces","shaft","welt"},
    "atolye-ayakkabisi": {"upper","sole","tread","laces","toe","shaft","welt"},
    "yagmur-cizmesi": {"upper","sole","tread","shaft","welt"},
}


def source_closed(obj):
    m=bmesh.new()
    try:
        m.from_mesh(obj.data)
        assert all(e.is_manifold for e in m.edges)
        assert m.calc_volume() > 0.
    finally:
        m.free()


def verify_motion(*, source):
    scene=bpy.context.scene
    rig=next(o for o in scene.objects if o.type=="ARMATURE")
    parts = {(o["aura_boot_side"],o["aura_boot_part"]):o for o in scene.objects if o.get("aura_boot_part")}
    assert {"L","R"}=={side for side,_ in parts}
    style=parts["R","sole"]["aura_footwear"]
    assert {part for side,part in parts if side=="R"} == PARTS[style]
    assert {part for side,part in parts if side=="L"} == PARTS[style]
    for (side,part),obj in parts.items():
        assert any(m.type=="ARMATURE" and m.object==rig for m in obj.modifiers)
        assert all(1 <= len(v.groups) <= 2 and math.isclose(sum(g.weight for g in v.groups),1.,abs_tol=1e-5)
                   for v in obj.data.vertices)
        if part=="upper":
            assert {obj.vertex_groups[g.group].name for v in obj.data.vertices for g in v.groups if g.weight > 0.} == {f"ayak.{side}",f"altBacak.{side}"}
        if source:
            source_closed(obj)
    action=next(a for a in bpy.data.actions if "Adım" in a.name)
    rig.animation_data.action=action
    start,end=map(round,action.frame_range)
    def feet(frame):
        scene.frame_set(frame)
        return deformed_coordinates(parts["R","sole"])
    a,b=feet(start),feet(round(start+(end-start)*.25))
    assert max((x-y).length for x,y in zip(a,b)) > .10

    # Isolate ankle motion and compare toe displacement against blended boot collar.
    rig.animation_data.action=None
    for bone in rig.pose.bones:
        bone.matrix_basis.identity()
    bpy.context.view_layer.update()
    sole, upper=parts["R","sole"],parts["R","upper"]
    shin=upper.vertex_groups["altBacak.R"].index
    anchor=[v.index for v in upper.data.vertices if any(g.group==shin and g.weight > .7 for g in v.groups)]
    assert anchor
    sole_a,upper_a=deformed_coordinates(sole),deformed_coordinates(upper)
    bone=rig.pose.bones["ayak.R"]
    bone.rotation_mode="XYZ"
    bone.rotation_euler.x=math.radians(24)
    bpy.context.view_layer.update()
    sole_b,upper_b=deformed_coordinates(sole),deformed_coordinates(upper)
    sharp=max((x-y).length for x,y in zip(sole_a,sole_b))
    collar=max((upper_a[i]-upper_b[i]).length for i in anchor)
    assert sharp > .045 and collar < sharp*.38, (sharp,collar)
    left=parts["L","sole"]
    span = lambda seq: [max(v[i] for v in seq)-min(v[i] for v in seq) for i in range(3)]
    expected=span(deformed_coordinates(left))
    assert all(abs(x-y)<1e-5 for x,y in zip(expected,span(sole_a)))
    return style,sharp,collar


def check(path):
    raw=path.read_bytes()
    size,kind=struct.unpack_from("<I4s",raw,12)
    assert kind==b"JSON"
    doc=json.loads(raw[20:20+size])
    binary=raw[28+size:]
    soles=[n for n in doc["nodes"] if n.get("extras",{}).get("aura_boot_part")=="sole"]
    assert len(soles)==2
    idx={n["name"]:i for i,n in enumerate(doc["nodes"])}
    step=next(a for a in doc["animations"] if a["name"]=="Adım")
    assert {idx["ayak.R"],idx["ayak.L"]} <= {ch["target"]["node"] for ch in step["channels"]
                                           if ch["target"]["path"]=="rotation"}
    p=doc["meshes"][soles[0]["mesh"]]["primitives"][0]
    assert {"POSITION","JOINTS_0","WEIGHTS_0"} <= p["attributes"].keys()
    shader=doc["materials"][p["material"]]["pbrMetallicRoughness"]
    assert shader["roughnessFactor"] > .8 and shader["metallicFactor"] == 0.
    v=doc["accessors"][p["attributes"]["POSITION"]]
    buf=doc["bufferViews"][v["bufferView"]]
    start=buf.get("byteOffset",0)+v.get("byteOffset",0)
    geometry=hashlib.sha256(binary[start:start+12*v["count"]]).hexdigest()
    bpy.ops.wm.open_mainfile(filepath=str(path.with_suffix(".blend")),use_scripts=False)
    first,_,_=verify_motion(source=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    bpy.context.view_layer.update()
    second,movement,collar=verify_motion(source=False)
    assert first==second
    print(f"PASS {first}: controlled sole movement {movement*1000:.1f} mm, collar {collar*1000:.1f} mm, GLB preserved.")
    return geometry


if __name__=="__main__":
    paths=[Path(p) for p in sys.argv[sys.argv.index("--")+1:]]
    assert len({check(path) for path in paths}) == len(paths)
