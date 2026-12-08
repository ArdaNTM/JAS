"""Check actual room-local Blender scenes, portable GLB ordinal and editable first/last shots."""
from pathlib import Path
import json
import math
import sys

import bpy
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from story_dialogue_glb import chunks
from story_staging_plan import (inspect_stage, final_frame, camera_point, POSITION_FIELDS,
                                TARGET_FIELDS, shot_role, shots)


def verify(folder):
    document=json.loads((folder/"manifest.json").read_bytes())
    montage=document["local_staging_montage"]
    windows=montage["rooms"]
    rows={r["id"]:r for r in document["locations"]}
    assert len(windows) in (2,3) and windows[0]["first"]==1
    end=0
    for ordinal,window in enumerate(windows):
        row=rows[window["id"]]
        stage_meta=row["local_staging_plan"]
        assert stage_meta["sha256"]==montage["sha256"]
        stage=stage_meta["plan"]
        assert window["first"]==end+1 and window["last"]==end+final_frame(stage)
        end=window["last"]
        stem=folder/("mekan-"+row["id"])
        doc,_=chunks(stem.with_suffix(".glb").read_bytes())
        inspect_stage(doc,row,stage,montage["sha256"],ordinal)
        bpy.ops.wm.open_mainfile(filepath=str(stem.with_suffix(".blend")),use_scripts=False)
        scene=bpy.context.scene
        camera_group=next(o for o in scene.objects if "aura_staging_sequence" in o)
        assert camera_group["aura_staging_sequence"]==ordinal and camera_group["aura_location_id"]==row["id"]
        assert len([o for o in scene.objects if "aura_actor_facing" in o])==len(stage["oyuncular"])
        all_cameras={o for o in scene.objects if o.type=="CAMERA"}
        anchors={o["aura_stage_shot"]:o for o in camera_group.children if "aura_stage_shot" in o}
        authored=[]
        for index,cut in enumerate(shots(stage)):
            eye=anchors[shot_role(index,"kamera")]
            aim=anchors[shot_role(index,"hedef")]
            expected=[o for o in all_cameras if
                [(c.type,c.target) for c in o.constraints if c.type in {"COPY_LOCATION","TRACK_TO"}]
                ==[("COPY_LOCATION",eye),("TRACK_TO",aim)]]
            assert len(expected)==1 and expected[0] not in authored,(row["id"],cut["kare"],expected)
            authored.append(expected[0])
        # Detailed environment art intentionally retains a Blender-only
        # utility camera. It is not a mounted story shot or GLB camera.
        utilities=all_cameras-set(authored)
        expected_utility_names={"Ayrıntılı mekân kamerası","Genel bakış","Ayrıntı kamerası"}
        assert all(o.name in expected_utility_names and len(o.users_collection)==1
                   and o.users_collection[0].name=="Yerel önizleme (GLB dışında)" for o in utilities)
        assert bool(utilities)==bool(doc.get("images"))
        assert not doc.get("cameras") and all("camera" not in o for o in doc["nodes"])
        if stage["surum"]==2:
            assert scene.frame_end==final_frame(stage)
            markers=sorted(scene.timeline_markers,key=lambda marker:marker.frame)
            assert [m.frame for m in markers]==[c["kare"] for c in shots(stage)]
            assert [m.camera for m in markers]==authored
        else:
            assert not scene.timeline_markers
        for camera_index,shot in enumerate(shots(stage)):
            scene.frame_set(shot["kare"])
            assert scene.camera==authored[camera_index]
            camera=scene.camera.evaluated_get(bpy.context.evaluated_depsgraph_get())
            eye=Vector(camera_point(shot["kamera"],POSITION_FIELDS))
            look=Vector(camera_point(shot["kamera"],TARGET_FIELDS))
            assert (camera.matrix_world.translation-eye).length<.000003
            assert (camera.matrix_world.to_quaternion()@Vector((0,0,-1))).dot((look-eye).normalized())>.999999
            assert abs(scene.camera.data.angle_y-math.radians(shot["kamera"]["aci"]))<.00005
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(stem.with_suffix(".glb")))
        assert not any(o.type=="CAMERA" for o in bpy.context.scene.objects)
        portable=[o for o in bpy.context.scene.objects if o.get("aura_staging_sequence")==ordinal]
        assert len(portable)==1 and portable[0]["aura_staging_sha256"]==montage["sha256"]
        print("AURA_MONTAGE_OK",row["id"],ordinal,window["first"],window["last"],f"{len(authored)} authored, {len(utilities)} editor-only cameras")


if __name__=="__main__":
    verify(Path(sys.argv[sys.argv.index("--")+1]))
