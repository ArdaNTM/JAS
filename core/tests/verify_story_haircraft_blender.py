"""Compare authored real hair mesh, closed lock topology and native skinning after GLB re-import."""
from collections import defaultdict
import hashlib
import json
import math
from pathlib import Path
import sys

import bmesh
import bpy

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from character_haircraft_blender import LOD_COUNTS, ZONES
from story_dialogue_glb import chunks

def coordinate(obj):
    evaluated=obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh=evaluated.to_mesh()
    try:
        return [evaluated.matrix_world @ v.co for v in mesh.vertices]
    finally:
        evaluated.to_mesh_clear()

def dimensions(points):
    return [max(v[j] for v in points)-min(v[j] for v in points) for j in range(3)]

def mesh_name(obj):
    base=obj.name.split(".")[0]
    name,zone,tone=base.split(" · ")
    assert name=="Saç tutamları" and zone in ZONES and tone in {"1","2","3"}
    return zone,int(tone)-1

def connected_count(obj):
    data=bmesh.new()
    try:
        data.from_mesh(obj.data)
        assert all(e.is_manifold for e in data.edges) and data.calc_volume(signed=True)>0
        unseen=set(data.verts)
        count=0
        while unseen:
            stack=[unseen.pop()]
            while stack:
                point=stack.pop()
                for edge in point.link_edges:
                    peer=edge.other_vert(point)
                    if peer in unseen:unseen.remove(peer);stack.append(peer)
            count+=1
        return count
    finally:
        data.free()

def probe(spec,native,approved):
    scene=bpy.context.scene
    rig=next(r for r in scene.objects if r.type=="ARMATURE" and r.get("aura_story_id")==spec["karakter"])
    assert rig["aura_authored_portrait_sha256"]==approved
    assert rig["aura_haircraft_texture"]==spec["sac_dokusu"]
    assert rig["aura_haircraft_part"]==spec["sac_ayrimi"] and rig["aura_haircraft_volume"]==spec["sac_hacmi"]
    rig.animation_data.use_nla=False
    rig.animation_data.action=None
    scene.frame_set(1)
    groups={}
    authored=0
    for obj in scene.objects:
        if obj.type!="MESH" or not obj.name.startswith("Saç tutamları · "):continue
        zone,tone=mesh_name(obj)
        assert (zone,tone) not in groups
        assert any(mod.type=="ARMATURE" and mod.object==rig for mod in obj.modifiers)
        names={group.index:group.name for group in obj.vertex_groups}
        for vert in obj.data.vertices:
            assert len(vert.groups)==1 and names[vert.groups[0].group]=="bas"
            assert abs(vert.groups[0].weight-1.)<2e-6
        shader=obj.data.materials[0].node_tree.nodes["Principled BSDF"]
        assert abs(shader.inputs["Roughness"].default_value-[.77,.66,.59][tone])<.0002
        if native:
            count=connected_count(obj)
            assert obj.get("aura_haircraft_count")==count
            authored+=count
        groups[zone,tone]=obj
    assert {zone for zone,_ in groups}==set(ZONES) and {tone for _,tone in groups}=={0,1,2}
    if native:assert authored==LOD_COUNTS[spec["sac_dokusu"]]
    coords={key:coordinate(obj) for key,obj in groups.items()}
    head=rig.pose.bones["bas"]
    head.rotation_mode="XYZ"
    head.rotation_euler.x=math.radians(15.)
    bpy.context.view_layer.update()
    assert all(max((a-b).length for a,b in zip(coords[key],coordinate(obj),strict=True))>.007 for key,obj in groups.items())
    return dimensions([v for part in coords.values() for v in part]),len(groups)

if __name__=="__main__":
    package,plan=map(Path,sys.argv[sys.argv.index("--")+1:])
    raw=plan.read_bytes();approved=hashlib.sha256(raw).hexdigest()
    data=json.loads(raw)
    expected={row["karakter"]:row for row in data["portreler"]}
    output=json.loads((package/"manifest.json").read_bytes())
    for actor in output["characters"]:
        slug=actor["id"]
        stem=package/("karakter-"+slug)
        glb=stem.with_suffix(".glb")
        doc,_=chunks(glb.read_bytes())
        if slug not in expected:
            assert not any(n.get("extras",{}).get("aura_haircraft_zone") for n in doc["nodes"])
            continue
        spec=expected[slug]
        assert actor["local_portrait_plan"]=={"sha256":approved,"plan":spec}
        bpy.ops.wm.open_mainfile(filepath=str(stem.with_suffix(".blend")),use_scripts=False)
        native,num=probe(spec,True,approved)
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(glb))
        imported,other=probe(spec,False,approved)
        assert num==other and max(abs(a-b) for a,b in zip(native,imported,strict=True))<.00025
        print("PASS haircraft",slug,spec["sac_dokusu"],LOD_COUNTS[spec["sac_dokusu"]],"closed locks",
              num,"material groups, silhouette bounds mm",[round(x*1000,1) for x in imported])
