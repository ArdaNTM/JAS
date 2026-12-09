"""Independent native and reimported portable clue anchors in actual packed locations."""
import json
from pathlib import Path
import sys

import bpy
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from story_dialogue_glb import chunks
from story_quest_route_plan import carries_route,marker_position,verify_route_marker


def verify(folder):
    package=json.loads((folder/"manifest.json").read_bytes())
    approved=package["local_quest_route"]
    avatar=approved["plan"].get("oyuncu")
    route={step["mekan"]:(i,step) for i,step in enumerate(approved["plan"]["adimlar"])}
    seen=[]
    for row in package["locations"]:
        stem=folder/("mekan-"+row["id"])
        doc,_=chunks(stem.with_suffix(".glb").read_bytes())
        if row["id"] not in route:
            assert not carries_route(doc["nodes"])
            continue
        index,step=route[row["id"]]
        cast=row["cast_ids"]
        staging=row.get("local_staging_plan",{}).get("plan")
        verify_route_marker(doc,row,step,index,approved["sha256"],cast,staging,avatar)
        expected=Vector(marker_position(step,cast,staging))
        for portable in (False,True):
            if portable:
                bpy.ops.wm.read_factory_settings(use_empty=True)
                bpy.ops.import_scene.gltf(filepath=str(stem.with_suffix(".glb")))
            else:
                bpy.ops.wm.open_mainfile(filepath=str(stem.with_suffix(".blend")),use_scripts=False)
            scene=bpy.context.scene
            anchors=[o for o in scene.objects if "aura_route_step" in o]
            assert len(anchors)==1
            marker=anchors[0]
            assert marker.type=="EMPTY" and marker["aura_route_step"]==index
            assert marker["aura_route_actor"]==(step["karakter"] or "") and marker["aura_route_source"]==approved["sha256"]
            assert (marker.matrix_world.translation-expected).length<.000003
            assert marker.parent["aura_location_id"]==row["id"]
            assert marker.get("aura_route_player")==avatar
            assert marker.get("aura_route_dialogue")== (True if step.get("sohbet") is not None else None)
            if step["karakter"]:
                actor=next(o for o in scene.objects if o.get("aura_character_id")==step["karakter"])
                # Ordinary rooted poses keep the clue near the selected actor,
                # not at some hardcoded origin that ignores staging.
                assert (Vector(actor.matrix_world.translation)-marker.matrix_world.translation).length<.52
            if not portable:
                marker.location.x+=.053
                bpy.context.view_layer.update()
                assert abs(marker.matrix_world.translation.x-expected.x-.053)<.000003
        seen.append(row["id"])
    assert set(seen)==set(route)
    assert len(package["characters"])==10
    if avatar:
        actor=next(c for c in package["characters"] if c["id"]==avatar)
        stem=folder/("karakter-"+actor["id"])
        glb,_=chunks(stem.with_suffix(".glb").read_bytes())
        assert len(glb["skins"])==1
        assert {"Adım","Bekleme"}<={clip["name"] for clip in glb["animations"]}
        real_rig=[n for n in glb["nodes"] if n.get("extras",{}).get("aura_role")=="character-rig"]
        assert len(real_rig)==1 and real_rig[0]["extras"]["aura_story_id"]==avatar
        bpy.ops.wm.open_mainfile(filepath=str(stem.with_suffix(".blend")),use_scripts=False)
        rig=[o for o in bpy.context.scene.objects if o.type=="ARMATURE" and o.get("aura_story_id")==avatar]
        assert len(rig)==1
        assert {"Adım","Bekleme"}<={action.name for action in bpy.data.actions}
        print("AURA_QUEST_ACTOR_OK:",avatar,"native armature, skin, idle and step clips.")
    print(f"AURA_QUEST_ROUTE_OK: {len(seen)} native editable clue anchors, {len(package['characters'])} authored story characters.")


if __name__=="__main__":
    verify(Path(sys.argv[sys.argv.index("--")+1]))
