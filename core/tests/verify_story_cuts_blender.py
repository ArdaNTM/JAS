"""Read native marker-driven camera changes and independent imported GLB metadata."""
from pathlib import Path
import json
import math
import sys

import bpy
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from story_dialogue_glb import chunks
from story_staging_plan import inspect_stage, final_frame, camera_point, POSITION_FIELDS, TARGET_FIELDS, shot_role, shots


def verify(folder):
    document=json.loads((folder/"manifest.json").read_bytes())
    staged=next(row for row in document["locations"] if "local_staging_plan" in row)
    entry=staged["local_staging_plan"];stage=entry["plan"]
    assert stage["surum"]==2
    sequence=shots(stage)
    stem=folder/("mekan-"+staged["id"])
    doc,_=chunks(stem.with_suffix(".glb").read_bytes())
    inspect_stage(doc,staged,stage,entry["sha256"])
    bpy.ops.wm.open_mainfile(filepath=str(stem.with_suffix(".blend")),use_scripts=False)
    scene=bpy.context.scene
    assert (scene.frame_start,scene.frame_end,scene.render.fps,scene.render.fps_base)==(1,final_frame(stage),24,1.)
    markers=sorted(scene.timeline_markers,key=lambda marker:marker.frame)
    assert len(markers)==len(sequence) and [m.frame for m in markers]==[c["kare"] for c in sequence]
    probes=[1,scene.frame_end]
    for cut in sequence[1:]:probes.extend((cut["kare"]-1,cut["kare"]))
    for frame in probes:
        index=max(i for i,cut in enumerate(sequence) if cut["kare"]<=frame)
        scene.frame_set(frame)
        live=scene.camera.evaluated_get(bpy.context.evaluated_depsgraph_get())
        assert scene.camera==markers[index].camera,(frame,scene.camera,markers[index].camera)
        expected=sequence[index]["kamera"]
        origin=Vector(camera_point(expected,POSITION_FIELDS))
        target=Vector(camera_point(expected,TARGET_FIELDS))
        assert (live.matrix_world.translation-origin).length<.000003
        assert (live.matrix_world.to_quaternion()@Vector((0,0,-1))).dot((target-origin).normalized())>.999999
        assert abs(scene.camera.data.angle_y-math.radians(expected["aci"]))<.00005
    last=markers[-1].camera
    scene.frame_set(scene.frame_end)
    # Native edits to an individual camera anchor must not move any other shot.
    changed=last.constraints[0].target
    changed.location.x+=.22
    bpy.context.view_layer.update()
    assert abs(last.evaluated_get(bpy.context.evaluated_depsgraph_get()).matrix_world.translation.x
               - (camera_point(sequence[-1]["kamera"],POSITION_FIELDS)[0]+.22))<.000003
    scene.frame_set(1)
    assert abs(scene.camera.evaluated_get(bpy.context.evaluated_depsgraph_get()).matrix_world.translation.x
               - camera_point(sequence[0]["kamera"],POSITION_FIELDS)[0])<.000003
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(stem.with_suffix(".glb")))
    imported={o["aura_stage_shot"]:o for o in bpy.context.scene.objects if "aura_stage_shot" in o}
    assert len(imported)==2*len(sequence)
    for index,cut in enumerate(sequence):
        for role,fields in (("kamera",POSITION_FIELDS),("hedef",TARGET_FIELDS)):
            node=imported[shot_role(index,role)]
            assert node["aura_stage_frame"]==cut["kare"]
            assert (node.matrix_world.translation-Vector(camera_point(cut["kamera"],fields))).length<.000003
    print(f"AURA_CUTS_OK: {len(sequence)} native editable camera bindings, frames {probes}; portable GLB anchors preserved.")


if __name__=="__main__":
    verify(Path(sys.argv[sys.argv.index("--")+1]))
