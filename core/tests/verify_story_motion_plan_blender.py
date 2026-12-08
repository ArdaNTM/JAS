"""Measure actual approved keyframes, skin deformation and optional CPU renders."""
from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path
import struct
import sys

import bpy
from mathutils import Euler, Vector

sys.path.insert(0,str(Path(__file__).resolve().parent))
from verify_deformable_character_blender import deformed_coordinates


def arc(quaternion):
    return 2*math.acos(min(1.,abs(quaternion.normalized().w)))


def check(plan,*,source,render=None):
    scene=bpy.context.scene
    rig=next(o for o in scene.objects if o.type=="ARMATURE")
    assert rig["aura_authored_motion_clip"]==plan["klip"]
    action=next(a for a in bpy.data.actions if plan["klip"] in a.name)
    rig.animation_data.action=action
    first,last=map(round,action.frame_range)
    assert last-first==plan["kareler"][-1]["kare"]-1
    if source and hasattr(action,"fcurves"):
        assert len(action.fcurves)==3*len(plan["kareler"][0]["kemikler"])
        assert all(len(c.keyframe_points)==len(plan["kareler"]) for c in action.fcurves)
        assert all(k.interpolation=="LINEAR" for c in action.fcurves for k in c.keyframe_points)
    moving=bpy.data.objects["Kol.L"]; stationary=bpy.data.objects["Kol.R"]
    scene.frame_set(first)
    rest,rest_still=deformed_coordinates(moving),deformed_coordinates(stationary)
    moved=0.
    for pose in plan["kareler"]:
        mark=first+pose["kare"]-1
        scene.frame_set(mark)
        for name,angles in pose["kemikler"].items():
            intended=arc(Euler(tuple(map(math.radians,angles)),"XYZ").to_quaternion())
            real=arc(rig.pose.bones[name].matrix_basis.to_quaternion())
            assert abs(intended-real)<.028,(source,name,pose["kare"],real,intended)
        actual=deformed_coordinates(moving)
        moved=max(moved,max((a-b).length for a,b in zip(rest,actual,strict=True)))
        assert max((a-b).length for a,b in zip(rest_still,deformed_coordinates(stationary),strict=True))<1e-5
    assert moved>.27
    assert max((a-b).length for a,b in zip(rest,deformed_coordinates(moving),strict=True))<1e-5
    if source and render:
        scene.cycles.samples=24
        scene.render.resolution_x,scene.render.resolution_y=480,540
        camera=scene.camera
        camera.location=(.55,-4.40,1.66)
        camera.rotation_euler=(Vector((0,0,.92))-camera.location).to_track_quat("-Z","Y").to_euler()
        for frame,label in ((first,"baslangic"),(first+17,"selam")):
            scene.frame_set(frame)
            scene.render.filepath=str(render/("ipek-"+label+".png"))
            bpy.ops.render.render(write_still=True)
    return moved


if __name__=="__main__":
    folder,fixture=map(Path,sys.argv[sys.argv.index("--")+1:][:2])
    args=sys.argv[sys.argv.index("--")+1:]
    preview=Path(args[2]) if len(args)==3 else None
    if preview: preview.mkdir(exist_ok=False)
    plan=json.loads(fixture.read_bytes())
    proof=hashlib.sha256(fixture.read_bytes()).hexdigest()
    manifest=json.loads((folder/"manifest.json").read_bytes())
    rows=[row for row in manifest["characters"] if "local_motion_plan" in row]
    assert len(rows)==1 and rows[0]["id"]==plan["karakter"]== "ipek"
    row=rows[0]
    assert row["local_motion_plan"]=={"sha256":proof,"plan":plan}
    glb=folder/row["files"]["glb"]["file"]
    raw=glb.read_bytes()
    size=struct.unpack_from("<I",raw,12)[0]
    doc=json.loads(raw[20:20+size])
    assert len(doc["skins"][0]["joints"])==16
    rig_info=next(n["extras"] for n in doc["nodes"] if n.get("extras",{}).get("aura_story_id")=="ipek")
    assert rig_info["aura_authored_motion_sha256"]==proof
    assert {a["name"] for a in doc["animations"]}=={"Selamlama","Adım","Bekleme"}
    clip=next(a for a in doc["animations"] if a["name"]==plan["klip"])
    binary=raw[28+size:]
    for sampler in clip["samplers"]:
        acc=doc["accessors"][sampler["input"]]
        view=doc["bufferViews"][acc["bufferView"]]
        start=view.get("byteOffset",0)+acc.get("byteOffset",0)
        first,last=struct.unpack_from("<f",binary,start)[0],struct.unpack_from("<f",binary,start+4*(acc["count"]-1))[0]
        assert abs(first)<1e-6 and abs(last-(plan["kareler"][-1]["kare"]-1)/24)<1e-6,(first,last)
    bpy.ops.wm.open_mainfile(filepath=str(folder/row["files"]["blend"]["file"]),use_scripts=False)
    before=check(plan,source=True,render=preview)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(glb))
    bpy.context.view_layer.update()
    after=check(plan,source=False)
    print(f"PASS authored Ipek: reviewed 5 keyframes, real tracked joint angles, neutral return and actual sleeve movement {before:.3f} m Blender / {after:.3f} m GLB.")
