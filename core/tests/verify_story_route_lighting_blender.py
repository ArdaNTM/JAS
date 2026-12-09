"""Reopen authored light keyframes or render both in the exact original room."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import sys

import bpy
from mathutils import Vector

def color(value):
    rgb=[int(value[n:n+2],16)/255 for n in (1,3,5)]
    return [step/12.92 if step<=.04045 else ((step+.055)/1.055)**2.4 for step in rgb]

def digest(path):
    with path.open("rb") as file:return hashlib.file_digest(file,"sha256").hexdigest()

def validate(scene,lamps,data):
    floor=(data["paket"],data["mekan"],data["gozlem"])
    actual=(scene["aura_approved_room_packet"],scene["aura_approved_room"],scene["aura_approved_observation"])
    assert floor==actual
    assert {obj.name for obj in lamps}=={row["id"] for row in data["isiklar"]}
    for frame,phase in ((1,"once"),(31,"sonra")):
        scene.frame_set(frame)
        for obj in lamps:
            assert obj.parent.name=="AURA_Isik_Duzeni" and obj.data.type=="POINT"
            ref=next(r for r in data["isiklar"] if r["id"]==obj.name)
            expected=Vector((ref["x_cm"]/100,-ref["derinlik_cm"]/100,ref["yukseklik_cm"]/100))
            assert (obj.matrix_world.translation-expected).length<1e-5
            assert obj.data.animation_data.action.fcurves
            assert obj.data.use_custom_distance and abs(obj.data.cutoff_distance-ref["menzil_cm"]/100)<1e-5
            assert abs(obj.data.energy-ref[phase]["guc"])<1e-5
            assert all(abs(a-b)<1e-5 for a,b in zip(obj.data.color,color(ref[phase]["renk"]),strict=True))
    assert {mark.frame for mark in scene.timeline_markers}=={1,31}
    print("AURA_EDITABLE_LIGHTING_OK:",floor,len(lamps),flush=True)

def render(source,source_sha,data,out,room_sha):
    # The caller independently binds this supplied room to the original native
    # manifest and Blender art. Only this disposable comparison adjusts camera
    # and preview ambient; the original .blend and Godot scene never change.
    assert digest(Path(bpy.data.filepath))==room_sha
    assert digest(source)==source_sha
    with bpy.data.libraries.load(str(source),link=False) as (available,selected):
        names={"AURA_Isik_Duzeni",*(row["id"] for row in data["isiklar"])}
        assert names<=set(available.objects)
        selected.objects=list(names)
    scene=bpy.context.scene
    orig_world=scene.world
    before_lights=[obj for obj in scene.objects if obj.type=="LIGHT"]
    preview_world=bpy.data.worlds.new("Sabit stüdyo arka planı")
    preview_world.use_nodes=True
    shader=preview_world.node_tree.nodes["Background"]
    shader.inputs["Color"].default_value=(.24,.27,.33,1)
    shader.inputs["Strength"].default_value=.28
    scene.world=preview_world
    for light in before_lights:light.hide_render=True
    for obj in selected.objects:
        if obj:scene.collection.objects.link(obj)
    bpy.ops.object.camera_add(location=(3.10,-4.43,2.52))
    camera=bpy.context.object
    camera.rotation_euler=(Vector((0,-.52,.72))-camera.location).to_track_quat("-Z","Y").to_euler()
    camera.data.lens=29
    scene.camera=camera
    scene.render.engine="CYCLES"
    scene.cycles.device="CPU"
    scene.cycles.samples=28
    scene.cycles.use_denoising=False
    scene.render.resolution_x=540
    scene.render.resolution_y=420
    scene.render.resolution_percentage=100
    scene.render.image_settings.file_format="PNG"
    scene.view_settings.view_transform="AgX"
    scene.render.film_transparent=False
    for frame,label in ((1,"once"),(31,"sonra")):
        scene.frame_set(frame)
        layer={obj.name:obj.data.energy for obj in selected.objects if obj.type=="LIGHT"}
        assert all(abs(layer[row["id"]]-row[label]["guc"])<1e-5 for row in data["isiklar"])
        scene.render.filepath=str(out/f"asil-mekan-isik-{label}.png")
        bpy.ops.render.render(write_still=True)
    scene.world=orig_world
    print("AURA_REAL_ROOM_LIGHTING_RENDERED:",room_sha,source_sha,flush=True)

def main():
    args=sys.argv[sys.argv.index("--")+1:]
    desc=json.loads(Path(args[0]).read_bytes())
    index=int(args[1])
    data=desc["mekanlar"][index-1]
    if len(args)==2:
        validate(bpy.context.scene,[obj for obj in bpy.context.scene.objects if obj.type=="LIGHT"],data)
    else:
        render(Path(args[2]),args[3],data,Path(args[4]),args[5])

if __name__=="__main__":
    main()
