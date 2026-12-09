"""Reopen the original Blender files for each approved character and all locations."""
from pathlib import Path
import sys
import json

import bpy
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from build_story_game_assets_blender import APPROVED_CAST_SOURCE,cast_anchor,parse_story,require_story_roster
from story_godot_export import read_package


def verify(package,count):
    manifest=json.loads((package/"manifest.json").read_bytes())
    raw=(package/APPROVED_CAST_SOURCE).read_bytes()
    source=parse_story(raw)
    require_story_roster(source,manifest)
    checked,payloads=read_package(package)
    assert len(checked["characters"])==count
    assert len(payloads)==count+len(source["locations"])
    assert [r["id"] for r in checked["characters"]]==[r["id"] for r in source["characters"]]
    for room in manifest["locations"]:
        bpy.ops.wm.open_mainfile(filepath=str(package/f"mekan-{room['id']}.blend"),use_scripts=False)
        found={o.get("aura_character_id"):o for o in bpy.context.scene.objects if o.get("aura_character_id")}
        expected=room["cast_ids"]
        assert set(found)==set(expected)
        for i,key in enumerate(expected):
            marker=found[key]
            assert marker.type=="EMPTY" and marker.parent["aura_location_id"]==room["id"]
            assert (marker.location-Vector(cast_anchor(i,len(expected),True))).length<.00001
    for actor in source["characters"]:
        bpy.ops.wm.open_mainfile(filepath=str(package/f"karakter-{actor['id']}.blend"),use_scripts=False)
        rigs=[o for o in bpy.context.scene.objects if o.type=="ARMATURE" and o.get("aura_story_id")==actor["id"]]
        assert len(rigs)==1 and len(rigs[0].data.bones)>=16
        assert {"Bekleme","Adım","Selamlama"}<={a.name for a in bpy.data.actions}
    print(f"AURA_BLENDER_ROSTER_OK: {count} original editable characters, {len(source['locations'])} rooms.")


if __name__=="__main__":
    path,total=sys.argv[sys.argv.index("--")+1:]
    verify(Path(path),int(total))
