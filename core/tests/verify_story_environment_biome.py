"""Verify actual organic topology, local PBR UVs and measured roof relief."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import struct
import sys

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from story_environment_biome import BIOMES


def roof_path(root):
    j=json.loads((root/"manifest.json").read_bytes())
    row=next(x for x in j["locations"] if x["kind"]=="roof")
    for record in row["files"].values():
        assert hashlib.sha256((root/record["file"]).read_bytes()).hexdigest()==record["sha256"]
    return root/row["files"]["glb"]["file"]


def walk_roof(source):
    scene=bpy.context.scene
    depsgraph=bpy.context.evaluated_depsgraph_get()
    for x in (-2.1,2.1):
        altitudes=[]
        for j in range(13):
            y=.22+.025*j
            # At the rim beyond the last roots, measure soil relief directly.
            hit,pos,_,_,obj,_=scene.ray_cast(depsgraph,Vector((x+.86,y,.95)),Vector((0,0,-1)),distance=.34)
            assert hit and obj.get("aura_organic_part")=="soil",(x,y,obj.name if hit else None)
            altitudes.append(pos.z)
        assert max(altitudes)-min(altitudes)>.007


def biome_blender(source):
    scene=bpy.context.scene
    stages={bed:{} for bed in BIOMES}
    for obj in scene.objects:
        if not (bed:=obj.get("aura_biome")):
            continue
        category=obj["aura_organic_part"]
        stages[bed].setdefault(category,[]).append(obj)
        assert obj.data.uv_layers and obj.data.materials
        if source:
            bm=bmesh.new()
            try:
                bm.from_mesh(obj.data)
                assert all(e.is_manifold for e in bm.edges), obj.name
                assert bm.calc_volume()>0.,obj.name
            finally:
                bm.free()
    sizes={}
    for bed,parts in stages.items():
        assert {k:len(v) for k,v in parts.items()}=={"branch":6,"leaf":6,"petal":6,"soil":1}
        assert len({o["aura_plant_id"] for o in parts["leaf"]})==6
        assert len(parts["soil"][0].data.vertices)>=980
        assert all(len(item.data.vertices)>290 for item in parts["leaf"])
        sizes[bed]=sum(len(item.data.vertices) for item in parts["leaf"])
    assert sizes[BIOMES[1]]>sizes[BIOMES[0]]*1.35,sizes
    walk_roof(source)
    return sizes


def raw_roof(path):
    raw=path.read_bytes()
    size,kind=struct.unpack_from("<I4s",raw,12)
    assert kind==b"JSON"
    tree=json.loads(raw[20:20+size])
    binary=raw[28+size:]
    assert tree["images"] and all(im.get("mimeType")=="image/png" and "uri" not in im for im in tree["images"])
    nodes=[n for n in tree["nodes"] if n.get("extras",{}).get("aura_biome")]
    assert len(nodes)==38
    assert {node["extras"]["aura_biome"] for node in nodes}==set(BIOMES)
    names={m["name"] for m in tree["materials"]}
    assert {"Yaprak damarları","Dar yaprak damarları","Otsu dal kabuğu",
            "Bakır renk yaprak çanağı","Mor yaprak çanağı","Saksı toprağı"}<=names
    hashes={}
    for node in nodes:
        mesh=tree["meshes"][node["mesh"]]["primitives"][0]
        attrs=mesh["attributes"]
        assert {"POSITION","NORMAL","TEXCOORD_0"}<=attrs.keys()
        vertex=tree["accessors"][attrs["POSITION"]]
        view=tree["bufferViews"][vertex["bufferView"]]
        start=view.get("byteOffset",0)+vertex.get("byteOffset",0)
        hashes[node["name"]]=hashlib.sha256(binary[start:start+12*vertex["count"]]).hexdigest()
    assert len(set(hashes.values()))==38
    return hashes


if __name__=="__main__":
    root, repeat=map(Path,sys.argv[sys.argv.index("--")+1:])
    glb=roof_path(root)
    assert raw_roof(glb)==raw_roof(roof_path(repeat))
    bpy.ops.wm.open_mainfile(filepath=str(glb.with_suffix(".blend")),use_scripts=False)
    orig=biome_blender(True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(glb))
    bpy.context.view_layer.update()
    post=biome_blender(False)
    print(f"PASS roof: deterministic 38 organic meshes, 12 plants, closed source surfaces, non-flat soil rays, "
          f"six botanical PBR surfaces, leaf vertices before/after GLB {orig}/{post}.")
