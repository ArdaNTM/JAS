"""Reopen all actual Blender scene files and portable GLB authored gate endpoints."""
import json
from pathlib import Path
import sys

import bpy
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from story_dialogue_glb import chunks
from story_quest_passage_plan import coordinates,ends,extras_for,verify_passages
from story_quest_route_plan import V3_APPROVED_SOURCE,verify_route_marker
from story_staging_plan import coordinate_match,portable_xyz


def verify(package):
    manifest=json.loads((package/"manifest.json").read_bytes())
    receipt=manifest["local_quest_route"]
    plan,sha=receipt["plan"],receipt["sha256"]
    assert plan["surum"]==4 and len(plan["adimlar"])==3
    assert json.loads((package/V3_APPROVED_SOURCE).read_bytes())==plan
    locations={r["id"]:r for r in manifest["locations"]}
    total=0
    for i,step in enumerate(plan["adimlar"]):
        room=step["mekan"]
        source=package/f"mekan-{room}"
        row=locations[room]
        layout=row.get("local_staging_plan",{}).get("plan")
        doc,_=chunks(source.with_suffix(".glb").read_bytes())
        clue=verify_route_marker(doc,row,step,i,sha,row["cast_ids"],layout,plan["oyuncu"])
        portable=verify_passages(doc,room,plan,sha,clue)
        for reimport in (False,True):
            if reimport:
                bpy.ops.wm.read_factory_settings(use_empty=True)
                bpy.ops.import_scene.gltf(filepath=str(source.with_suffix(".glb")))
            else:
                bpy.ops.wm.open_mainfile(filepath=str(source.with_suffix(".blend")),use_scripts=False)
            markers=[o for o in bpy.context.scene.objects if "aura_gate_id" in o]
            expected=list(ends(plan,room))
            assert len(markers)==len(expected)==len(portable)
            for key,role,value in expected:
                actual=next(o for o in markers if o["aura_gate_id"]==key and o["aura_gate_role"]==role)
                assert actual.type=="EMPTY" and actual.parent["aura_location_id"]==room
                metadata=extras_for(key,role,value,sha)
                assert all(actual[k]==v for k,v in metadata.items())
                start=Vector(coordinates(value))
                assert (actual.matrix_world.translation-start).length<.000003
                if not reimport:
                    actual.location.x+=.028
                    bpy.context.view_layer.update()
                    assert abs(actual.matrix_world.translation.x-start.x-.028)<.000003
        total+=len(portable)
    assert total==4
    print("AURA_BLENDER_PASSAGES_OK:",total,"editable named ends across three distinct scenes and portable reimports.")


if __name__=="__main__":
    verify(Path(sys.argv[sys.argv.index("--")+1]))
