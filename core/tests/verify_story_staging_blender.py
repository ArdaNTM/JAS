"""Independently reopen native .blend and portable GLB staging artifacts."""
import json
import math
from pathlib import Path
import sys

import bpy
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from story_dialogue_glb import chunks
from story_staging_plan import FLOOR_CM, POSITION_FIELDS, TARGET_FIELDS, camera_point, inspect_stage


def active_locations(folder):
    manifest=json.loads((folder/"manifest.json").read_bytes())
    staged=[row for row in manifest["locations"] if "local_staging_plan" in row]
    assert len(staged)==1
    selected=staged[0]["id"]
    for row in manifest["locations"]:
        if row["id"]==selected:continue
        stem=folder/("mekan-"+row["id"])
        bpy.ops.wm.open_mainfile(filepath=str(stem.with_suffix(".blend")),use_scripts=False)
        found={o.get("aura_character_id"):o for o in bpy.context.scene.objects if o.get("aura_character_id")}
        assert len(found)==len(row["cast_ids"])
        for index,actor in enumerate(row["cast_ids"]):
            assert (found[actor].location-Vector((index*.9-1.35,-1.3,.12))).length<.000003
            assert "aura_actor_facing" not in found[actor]
    return staged[0]


def verify(folder):
    row=active_locations(folder)
    stage,sha=(row["local_staging_plan"][k] for k in ("plan","sha256"))
    stem=folder/("mekan-"+row["id"])
    doc,_=chunks(stem.with_suffix(".glb").read_bytes())
    inspect_stage(doc,row,stage,sha)
    for portable in (False,True):
        if portable:
            bpy.ops.wm.read_factory_settings(use_empty=True)
            bpy.ops.import_scene.gltf(filepath=str(stem.with_suffix(".glb")))
        else:
            bpy.ops.wm.open_mainfile(filepath=str(stem.with_suffix(".blend")),use_scripts=False)
        scene=bpy.context.scene
        camera=scene.camera
        origin=Vector(camera_point(stage["kamera"],POSITION_FIELDS))
        target=Vector(camera_point(stage["kamera"],TARGET_FIELDS))
        if portable:
            assert not [o for o in scene.objects if o.type=="CAMERA"]
        else:
            assert camera.type=="CAMERA" and camera.data.sensor_fit=="VERTICAL"
            assert abs(camera.data.angle_y-math.radians(stage["kamera"]["aci"]))<.00005
            assert (camera.location-origin).length<.000003
            assert (camera.rotation_euler.to_quaternion()@Vector((0,0,-1))).dot((target-origin).normalized())>.999999
            anchors={o["aura_stage_shot"]:o for o in scene.objects if "aura_stage_shot" in o}
            anchors["kamera"].location.x+=.12
            anchors["hedef"].location.z+=.06
            bpy.context.view_layer.update()
            evaluated=camera.evaluated_get(bpy.context.evaluated_depsgraph_get())
            moved_orig=evaluated.matrix_world.translation
            assert (moved_orig-(origin+Vector((.12,0,0)))).length<.000003
            direction=evaluated.matrix_world.to_quaternion()@Vector((0,0,-1))
            assert direction.dot((target+Vector((0,0,.06))-moved_orig).normalized())>.999999
            anchors["kamera"].location.x-=.12
            anchors["hedef"].location.z-=.06
            bpy.context.view_layer.update()
        spots={o["aura_character_id"]:o for o in scene.objects if "aura_character_id" in o}
        for entry in stage["oyuncular"]:
            obj=spots[entry["karakter"]]
            expected=Vector((entry["x_cm"]/100.,entry["y_cm"]/100.,FLOOR_CM/100.))
            assert (obj.matrix_world.translation-expected).length<.000003
            forward=obj.matrix_world.to_quaternion()@Vector((0,-1,0))
            angle=math.radians(entry["yon"])
            assert forward.dot(Vector((math.sin(angle),-math.cos(angle),0.)))>.999999
        shots={o["aura_stage_shot"]:o for o in scene.objects if "aura_stage_shot" in o}
        for key,p in (("kamera",origin),("hedef",target)):
            assert (shots[key].matrix_world.translation-p).length<.000003
            assert shots[key]["aura_stage_fov"]==stage["kamera"]["aci"]
    print(f"AURA_STAGING_OK Blender + GLB: {row['id']}, {len(spots)} gerçek oyuncu işareti, 2 kamera işareti.")


if __name__=="__main__":
    verify(Path(sys.argv[sys.argv.index("--")+1]))
