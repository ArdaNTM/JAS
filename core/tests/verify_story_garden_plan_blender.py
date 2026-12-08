"""Verify the explicit authored layout in the actual saved geometry and imported GLB."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import struct
import sys

import bpy


def check_scene(rows,spawn_ids):
    scene=bpy.context.scene
    assert not any(o.name.startswith("Sulama hattı") for o in scene.objects)
    assert sorted({o["aura_character_id"] for o in scene.objects if o.get("aura_character_id")})==sorted(spawn_ids)
    parts={}
    for o in scene.objects:
        if key:=o.get("aura_plant_id"):
            assert o.type=="MESH"
            parts.setdefault(key,[]).append(o)
    assert set(parts)=={p["id"] for p in rows}
    for pos in rows:
        authored=parts[pos["id"]]
        assert {o["aura_organic_part"] for o in authored}=={"leaf","branch","petal"}
        assert all(o["aura_garden_species"]==pos["tur"] and o["aura_garden_bed"]==pos["yatak"] for o in authored)
        stem=next(o for o in authored if o["aura_organic_part"]=="branch")
        vertices=[stem.matrix_world @ v.co for v in stem.data.vertices]
        low=min(v.z for v in vertices)
        near_root=[v for v in vertices if v.z<low+.014]
        assert len(near_root)>=7
        root=[sum(p[i] for p in near_root)/len(near_root) for i in range(2)]
        planned_x=(-2.1 if pos["yatak"]=="sol" else 2.1)+pos["x_cm"]/100
        assert abs(root[0]-planned_x)<.005 and abs(root[1]-pos["y_cm"]/100)<.005,(pos,root)
        actual=max(v.z for v in vertices)-low
        assert abs(actual-pos["boy_cm"]/100)<.027,(pos,actual)
    return {o["aura_character_id"]:tuple(round(v,5) for v in o.matrix_world.translation)
            for o in scene.objects if o.get("aura_character_id")}


if __name__=="__main__":
    folder,garden=map(Path,sys.argv[sys.argv.index("--")+1:])
    j=json.loads((folder/"manifest.json").read_bytes())
    reviewed=[r for r in j["locations"] if "local_garden_plan" in r]
    assert len(reviewed)==1
    row=reviewed[0]
    plan=json.loads(garden.read_bytes())
    assert row["id"]==plan["mekan"] and row["local_garden_plan"]["plan"]==plan
    assert row["local_garden_plan"]["sha256"]==hashlib.sha256(garden.read_bytes()).hexdigest()
    glb=folder/row["files"]["glb"]["file"]
    raw=glb.read_bytes()
    size,kind=struct.unpack_from("<I4s",raw,12)
    tree=json.loads(raw[20:20+size])
    assert kind==b"JSON" and len([n for n in tree["nodes"] if n.get("extras",{}).get("aura_garden_species")])==12
    bpy.ops.wm.open_mainfile(filepath=str(folder/row["files"]["blend"]["file"]),use_scripts=False)
    before=check_scene(plan["bitkiler"],row["cast_ids"])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(glb))
    bpy.context.view_layer.update()
    assert check_scene(plan["bitkiler"],row["cast_ids"])==before
    print("PASS authored garden: 4 custom plants, exactly 12 edited components, measured placement and heights, no default foliage or irrigation, unchanged spawn transforms through GLB.")
