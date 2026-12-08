"""Measure actual authored portal, window and canopy via Blender ray casts."""
from __future__ import annotations

import json
from pathlib import Path
import sys

import bpy
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from story_environment_architecture import ARCH_X


def cast(origin,end):
    delta=Vector(end)-Vector(origin)
    scene=bpy.context.scene
    depsgraph=bpy.context.evaluated_depsgraph_get()
    hit,p,_,_,obj,_=scene.ray_cast(depsgraph,Vector(origin),delta.normalized(),distance=delta.length)
    return (obj.name,p) if hit else (None,None)


def arches():
    # 72 cross-opening rays, testing body-width, multiple heights, and both depths.
    for sign in (-1,1):
        for dx in (-.36,-.26,-.16,-.06,.06,.16,.26,.36,.0):
            for z in (.27,.95,1.65,2.18):
                origins=[(ARCH_X+dx,2.41,z),(ARCH_X+dx,3.54,z)]
                assert cast(*origins[::sign])[0] is None,(dx,z,sign)
    for dx,z in ((.79,1.35),(-.79,1.35),(0,2.51)):
        obj,_=cast((ARCH_X+dx,2.41,z),(ARCH_X+dx,3.53,z))
        assert obj and obj.startswith("Kemer"),(dx,z,obj)
    obj,p=cast((ARCH_X,3.12,.25),(ARCH_X,3.12,0))
    assert obj and obj.startswith("Geçit taş eşiği") and .09<p.z<.12


def windows():
    for x in (.88,.97,1.12,1.54,1.70,1.82):
        for z in (2.12,2.34,2.53):
            assert cast((x,2.15,z),(x,2.62,z))[0] is None,(x,z)
    for x,z,label in ((1.325,2.35,"Pencere dikmesi"),(.40,2.35,"Atölye duvarı"),(1.13,2.81,"Pencere üstü")):
        hit,_=cast((x,2.15,z),(x,2.62,z))
        assert hit and hit.startswith(label),(x,z,hit)


def canopy():
    h=[]
    for y in (2.05,2.49,2.95):
        obj,p=cast((-2.35,y,3.4),(-2.35,y,1.75))
        assert obj and obj.startswith("Eğimli yağmur paneli"),(y,obj)
        h.append(p.z)
    assert h[0]>h[1]>h[2] and .15<h[0]-h[2]<.19,h
    assert cast((.65,2.49,3.4),(.65,2.49,1.75))[0] is None
    assert cast((-2.35,1.62,1.52),(-2.35,2.79,1.52))[0] is None


def spawns():
    return {o["aura_character_id"]:tuple(round(v,5) for v in o.matrix_world.translation)
            for o in bpy.context.scene.objects if o.get("aura_character_id")}


if __name__=="__main__":
    root=Path(sys.argv[sys.argv.index("--")+1])
    j=json.loads((root/"manifest.json").read_bytes())
    for row in j["locations"]:
        mesh_case={"entry":arches,"workshop":windows,"roof":canopy}[row["kind"]]
        bpy.ops.wm.open_mainfile(filepath=str(root/row["files"]["blend"]["file"]),use_scripts=False)
        mesh_case()
        source=spawns()
        assert sorted(source)==sorted(row["cast_ids"])
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(root/row["files"]["glb"]["file"]))
        bpy.context.view_layer.update()
        mesh_case()
        assert spawns()==source, (row["kind"],spawns(),source)
        print(f"PASS {row['id']}: editable architecture and free/blocked sightlines survive Blender GLB reimport.")
