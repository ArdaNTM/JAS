"""Independently reopen a mixed approved batch and prove preservation is atomic."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import sys

import bpy

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from character_hair_attachment import APPLIED, GEOMETRY_LIMIT, PRESERVED, PROFILE, REASON, STATUS, TAG
from story_character_face_craft import ATTR
from story_dialogue_glb import chunks

PARTS={"hair","hair-lock"}


def asset(package,row,extension):
    media=row["files"][extension]
    path=package/media["file"]
    raw=path.read_bytes()
    assert len(raw)==media["bytes"] and hashlib.sha256(raw).hexdigest()==media["sha256"]
    return path,raw


def inspect_markers(root,nodes,extras):
    rig=next(node for node in nodes if extras(node).get("aura_role")=="character-rig")
    info=extras(rig)
    surfaces=[node for node in nodes if extras(node).get("aura_portrait_part") in PARTS]
    assert len(surfaces)>3 and info.get(ATTR)=="ten-mimik-1"
    selected=[extras(node) for node in surfaces if TAG in extras(node)]
    if info.get(STATUS)==APPLIED:
        assert len(selected)==len(surfaces) and all(row[TAG]==PROFILE for row in selected)
        assert info.get(TAG)==PROFILE and REASON not in info
    elif info.get(STATUS)==PRESERVED:
        assert not selected and TAG not in info and info.get(REASON)==GEOMETRY_LIMIT
    else:
        raise AssertionError(f"Seçilen kişinin yerleşim sonucu eksik: {root}")
    assert any(extras(node).get("aura_ear_sculpt")=="kulak-kikirdak-1" for node in nodes)
    return info[STATUS]


def recover_native(path):
    bpy.ops.wm.open_mainfile(filepath=str(path),use_scripts=False)
    members=bpy.context.scene.objects
    shape={}
    for node in members:
        if node.type!="MESH" or node.get("aura_portrait_part") not in PARTS:
            continue
        shape[node.name] = (
            [tuple(vertex.co) for vertex in node.data.vertices],
            [tuple(face.vertices) for face in node.data.polygons],
            [tuple(color.diffuse_color) for color in node.data.materials],
            [tuple((item.group,item.weight) for item in vertex.groups) for vertex in node.data.vertices],
        )
    return members,shape


def main(package,archive,preserved):
    exact=json.loads((package/"manifest.json").read_bytes())
    original=json.loads((archive/"manifest.json").read_bytes())
    assert exact["brief_sha256"]==original["brief_sha256"]
    working=[]; archived=[]
    by_role={}
    for row in exact["characters"]:
        role=row["id"]
        by_role[role]=row
        _,raw=asset(package,row,"glb")
        document,_=chunks(raw)
        state=inspect_markers(role,document["nodes"],lambda n:n.get("extras",{}))
        (working if state==APPLIED else archived).append(role)
        if "local_hair_attachment" in row:
            # Release receipt may opt in to expose a separate display field
            # while its embedded art proof must remain exactly the same.
            assert row["local_hair_attachment"] is not None
    assert working and preserved in archived
    selected=by_role[preserved]
    archived_row=next(row for row in original["characters"] if row["id"]==preserved)
    _,old_shape=recover_native(asset(archive,archived_row,"blend")[0])
    nodes,new_shape=recover_native(asset(package,selected,"blend")[0])
    assert inspect_markers(preserved,nodes,lambda n:n)==PRESERVED
    assert old_shape==new_shape and len(new_shape)>3
    # Positive control is genuine too, not a synthetic marker-only example.
    fitted_nodes,fit=recover_native(asset(package,by_role[working[0]],"blend")[0])
    assert fit and inspect_markers(working[0],fitted_nodes,lambda n:n)==APPLIED
    print("AURA_HAIR_ATTACHMENT_MIXED_OK",json.dumps({
        "uygulandi":working,"kaynak_korundu":archived,"karsilastirilan_kaynak":preserved,
        "ayni_sac_noktalari":sum(len(row[0]) for row in new_shape.values()),
    },ensure_ascii=False))


if __name__=="__main__":
    mixed,archive,actor=sys.argv[sys.argv.index("--")+1:]
    main(Path(mixed),Path(archive),actor)
