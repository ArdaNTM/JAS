"""Independent native and GLB re-import with true eyelid/blink and pigment metrics."""
import json
from pathlib import Path
import sys

import bmesh
import bpy

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from character_iris_detail_blender import inspect_portable_iris
from story_dialogue_glb import chunks

def capture(obj):
    evaluated=obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh=evaluated.to_mesh()
    try:
        return [evaluated.matrix_world @ v.co for v in mesh.vertices]
    finally:
        evaluated.to_mesh_clear()

def height(points):
    return max(v.z for v in points)-min(v.z for v in points)

def probe(id,native):
    scene=bpy.context.scene
    rig=next(r for r in scene.objects if r.type=="ARMATURE" and r.get("aura_story_id")==id)
    assert rig["aura_iris_detail"]=="radial-pigment-1"
    rig.animation_data.use_nla=False
    rig.animation_data.action=None
    scene.frame_set(1)
    parts={}
    statistics={}
    for side in "LR":
        obj=next(o for o in scene.objects if o.type=="MESH" and o.name.startswith("İris."+side))
        shade=obj.data.materials[0].node_tree.nodes["Principled BSDF"]
        assert abs(shade.inputs["Roughness"].default_value-.36)<.0002
        layer=obj.data.color_attributes[0]
        colors=[tuple(item.color) for item in layer.data]
        assert len(colors)>=1730 and len(set(colors))>(600 if native else 180)
        assert any(mod.type=="ARMATURE" and mod.object==rig for mod in obj.modifiers)
        names={group.index:group.name for group in obj.vertex_groups}
        assert all(len(vert.groups)==1 and names[vert.groups[0].group]=="bas" for vert in obj.data.vertices)
        if native:
            bm=bmesh.new()
            try:
                bm.from_mesh(obj.data)
                assert all(e.is_manifold for e in bm.edges) and bm.calc_volume(signed=True)>0
            finally:
                bm.free()
        parts[side]=obj
        statistics[side]=max(x[0] for x in colors)-min(x[0] for x in colors)
    open_left=capture(parts["L"])
    open_right=capture(parts["R"])
    parts["L"].data.shape_keys.key_blocks["Göz kapama"].value=1
    bpy.context.view_layer.update()
    assert 1.-height(capture(parts["L"]))/height(open_left)>.70
    assert max((a-b).length for a,b in zip(open_right,capture(parts["R"]),strict=True))<.000001
    return statistics

if __name__=="__main__":
    directory=Path(sys.argv[sys.argv.index("--")+1])
    manifested=json.loads((directory/"manifest.json").read_bytes())
    all_hashes=set()
    chosen=0
    for row in manifested["characters"]:
        actor=row["id"]
        stem=directory/("karakter-"+actor)
        doc,binary=chunks(stem.with_suffix(".glb").read_bytes())
        iris=[node for node in doc["nodes"] if node.get("extras",{}).get("aura_portrait_part")=="iris" and
              node.get("extras",{}).get("aura_iris_detail")=="radial-pigment-1"]
        if "local_iris_detail" not in row:
            assert not iris
            continue
        chosen+=1
        colors={inspect_portable_iris(doc,binary,node) for node in iris}
        assert len(colors)==2 and not all_hashes.intersection(colors)
        all_hashes.update(colors)
        bpy.ops.wm.open_mainfile(filepath=str(stem.with_suffix(".blend")),use_scripts=False)
        authored=probe(actor,True)
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(stem.with_suffix(".glb")))
        portable=probe(actor,False)
        assert all(abs(authored[side]-portable[side])<.005 for side in "LR")
        print("PASS native + GLB iris:",actor,"two unique pigment meshes; independent blink; chroma ranges",portable)
    assert chosen==2 and len(all_hashes)==4
