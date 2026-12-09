"""Editable source lighting for a separately approved local story room."""
from __future__ import annotations

import json
from pathlib import Path
import re
import sys

import bpy

LIGHT_ID=re.compile(r"[a-z][a-z0-9-]{0,19}\Z")


def color(value):
    rgb=[int(value[n:n+2],16)/255 for n in (1,3,5)]
    return [step/12.92 if step<=.04045 else ((step+.055)/1.055)**2.4 for step in rgb]


def compose(spec,folder,token):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.name="Rota Mekân Işığı"
    scene.unit_settings.system="METRIC"
    scene.frame_start=1
    scene.frame_end=31
    scene.render.fps=30
    scene.timeline_markers.new("Gözlemden önce",frame=1)
    scene.timeline_markers.new("Gözlemden sonra",frame=31)
    scene["aura_lighting_stage"]="yalniz-isik-duzeni"
    scene["aura_approved_room"]=spec["mekan"]
    scene["aura_approved_room_packet"]=spec["paket"]
    scene["aura_approved_observation"]=spec["gozlem"]
    root=bpy.data.objects.new("AURA_Isik_Duzeni",None)
    root.empty_display_size=.14
    scene.collection.objects.link(root)
    for row in spec["isiklar"]:
        name=row["id"]
        assert LIGHT_ID.fullmatch(name)
        data=bpy.data.lights.new(name,"POINT")
        light=bpy.data.objects.new(name,data)
        scene.collection.objects.link(light)
        light.parent=root
        light.location=(row["x_cm"]/100,-row["derinlik_cm"]/100,row["yukseklik_cm"]/100)
        data.use_custom_distance=True
        data.cutoff_distance=row["menzil_cm"]/100
        data.shadow_soft_size=.085
        for frame,phase in ((1,"once"),(31,"sonra")):
            value=row[phase]
            data.color=color(value["renk"])
            data.energy=value["guc"]
            data.keyframe_insert(data_path="color",frame=frame)
            data.keyframe_insert(data_path="energy",frame=frame)
        if data.animation_data:data.animation_data.action.name=f"{name} · Gözlem ışığı"
    samples={}
    for frame in (1,31):
        scene.frame_set(frame)
        samples[frame]={lamp.name:(lamp.energy,tuple(lamp.color)) for lamp in bpy.data.lights}
    assert samples[1]!=samples[31]
    scene.frame_set(1)
    bpy.ops.wm.save_as_mainfile(filepath=str(folder/(token+".blend")),compress=False)
    for lamp in bpy.data.lights:lamp.animation_data_clear()
    # glTF cannot animate physical light data in this profile. Freeze each
    # actually evaluated editable keyframe into a separate normal glTF scene.
    for frame,filename in ((1,"once"),(31,"sonra")):
        for lamp in bpy.data.lights:
            lamp.energy,lamp.color=samples[frame][lamp.name]
        bpy.context.view_layer.update()
        bpy.ops.export_scene.gltf(filepath=str(folder/(token+"-"+filename+".glb")),export_format="GLB",
            export_animations=False,export_extras=False,export_cameras=False,export_lights=True)


def main():
    source,out=sys.argv[sys.argv.index("--")+1:]
    batch=json.loads(Path(source).read_bytes())
    folder=Path(out)
    assert folder.is_absolute() and folder.is_dir()
    rooms=batch["mekanlar"]
    assert isinstance(rooms,list) and 1<=len(rooms)<=3
    for i,room in enumerate(rooms,1):
        token=f"isik-{i:02d}"
        assert room["kimlik"]==token and isinstance(room["isiklar"],list) and 1<=len(room["isiklar"])<=2
        compose(room,folder,token)
    print("AURA_SAHNE_ISIGI_BLEND_OK:",len(rooms))


if __name__=="__main__":
    main()
