"""Reopen each selected actual portrait; ensure no unselected portable mesh gains controls."""
import json
from pathlib import Path
import sys

import bpy

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from story_character_face_craft import ATTR,LAYER,PROFILE,TARGETS,has_face_craft
from story_dialogue_glb import chunks
from story_godot_export import read_package
from story_portrait_options import FACE_OPTIONS_SOURCE,FACE_PORTRAIT_SOURCE,FACE_REVIEW_RECORD


def verify(package,options_source,portrait_source):
    original=Path(options_source).read_bytes()
    source=Path(portrait_source).read_bytes()
    assert (package/FACE_OPTIONS_SOURCE).read_bytes()==original
    assert (package/FACE_PORTRAIT_SOURCE).read_bytes()==source
    approved=json.loads(original)["yuz_isciligi"]
    checked,payloads=read_package(package)
    assert checked["face_craft_review"]["yuz_isciligi"]==approved
    manifest=json.loads((package/"manifest.json").read_bytes())
    assert manifest[FACE_REVIEW_RECORD]["yuz_isciligi"]==approved
    assert len(checked["characters"])==len(manifest["characters"])
    assert [r["id"] for r in checked["characters"]]==[r["id"] for r in manifest["characters"]]
    metrics={}
    for row in checked["characters"]:
        actor=row["id"]
        doc,_=chunks(payloads[row["file"]])
        if actor not in approved:
            assert "face_craft" not in row and not has_face_craft(doc)
            continue
        assert row["face_craft"]==PROFILE and has_face_craft(doc)
        root=package/f"karakter-{actor}.blend"
        bpy.ops.wm.open_mainfile(filepath=str(root),use_scripts=False)
        objects=bpy.context.scene.objects
        face=next(obj for obj in objects if obj.type=="MESH" and obj.get("aura_portrait_part")=="face")
        assert face[ATTR]==face.parent[ATTR]==PROFILE and face.parent["aura_story_id"]==actor
        assert face.modifiers["Baş kemiği"].object==face.parent and face.vertex_groups["bas"].weight(0)==1
        paint=face.data.color_attributes[LAYER]
        assert paint.domain=="POINT" and paint.data_type=="FLOAT_COLOR" and len(paint.data)==len(face.data.vertices)
        values={tuple(round(v,3) for v in sample.color) for sample in paint.data}
        assert len(values)>=30
        keys=face.data.shape_keys.key_blocks
        assert [x.name for x in keys]==["Temel","Gülümseme",*TARGETS]
        for target in TARGETS:
            assert keys[target].value==0. and keys[target].relative_key==keys[0]
            magnitudes=[(u.co-v.co).length for u,v in zip(keys[target].data,keys[0].data,strict=True)]
            assert sum(x>.0007 for x in magnitudes)>12 and max(magnitudes)>.002
        metrics[actor]=len(values)
    assert set(metrics)==set(approved)
    print("AURA_FACE_GROUP_BLENDER_OK:",len(checked["characters"]),"native actors; exact ordered selected",approved,
          "editable skin tones",metrics,"others unmodified.")


if __name__=="__main__":
    path,options,portrait=sys.argv[sys.argv.index("--")+1:]
    verify(Path(path),options,portrait)
