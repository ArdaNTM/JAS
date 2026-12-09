"""Reopen the original face and independently check the final delivered GLB bytes."""
import json
from pathlib import Path
import sys

import bpy
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from story_character_face_craft import ATTR,LAYER,PROFILE,TARGETS,inspect_face_craft,has_face_craft
from story_dialogue_glb import chunks


def verify(package,actor,preview=None):
    records=json.loads((package/"manifest.json").read_bytes())["characters"]
    for row in records:
        root=package/f"karakter-{row['id']}"
        doc,content=chunks(root.with_suffix(".glb").read_bytes())
        if row["id"]!=actor:
            assert "local_face_craft" not in row and not has_face_craft(doc)
            continue
        rig=next(node["extras"] for node in doc["nodes"] if node.get("extras",{}).get("aura_role")=="character-rig")
        assert inspect_face_craft(doc,content,doc["nodes"],rig,row["local_face_craft"])==PROFILE
        bpy.ops.wm.open_mainfile(filepath=str(root.with_suffix(".blend")),use_scripts=False)
        objects=bpy.context.scene.objects
        face=next(obj for obj in objects if obj.type=="MESH" and obj.get("aura_portrait_part")=="face")
        assert face[ATTR]==face.parent[ATTR]==PROFILE
        assert face.modifiers["Baş kemiği"].object==face.parent and face.vertex_groups["bas"].weight(0)==1
        paint=face.data.color_attributes[LAYER]
        assert paint.domain=="POINT" and paint.data_type=="FLOAT_COLOR" and len(paint.data)==len(face.data.vertices)
        color=[tuple(round(v,3) for v in sample.color) for sample in paint.data]
        assert len(set(color))>=30
        material=face.data.materials[0]
        shader=material.node_tree.nodes["Principled BSDF"]
        assert shader.inputs["Base Color"].links[0].from_node.layer_name==LAYER
        assert abs(shader.inputs["Roughness"].default_value-.60)<.00001
        assert [x.name for x in face.data.shape_keys.key_blocks]==["Temel","Gülümseme",*TARGETS]
        keys=face.data.shape_keys.key_blocks
        for target in TARGETS:
            assert keys[target].value==0. and keys[target].relative_key==keys[0]
            key=keys[target].data
            delta=[(v.co-u.co).length for v,u in zip(key,keys[0].data,strict=True)]
            assert sum(x>.001 for x in delta)>14 and max(delta)>.0032
        lips=[obj for obj in objects if obj.get("aura_dialogue_part")]
        assert len(lips)==3 and all(obj.data.shape_keys.animation_data.action.name.startswith("Diyalog-") for obj in lips)
        assert any(clip["name"]=="Diyalog" for clip in doc["animations"])
        assert {obj.get("aura_lid_expression") for obj in objects}.issuperset({"goz-acikligi-1"})
        if preview is not None:
            scene=bpy.context.scene
            center=sum((v.co for v in face.data.vertices),Vector())/len(face.data.vertices)
            scene.camera.data.type="ORTHO"
            scene.camera.data.ortho_scale=.36
            scene.camera.location=center+Vector((.12,-.78,.11))
            scene.camera.rotation_euler=(center-scene.camera.location).to_track_quat("-Z","Y").to_euler()
            scene.render.resolution_x=scene.render.resolution_y=480
            scene.cycles.samples=6
            for name,mix in (("notr",(0.,0.)),("mimik",(.85,.55))):
                for i,target in enumerate(TARGETS):keys[target].value=mix[i]
                scene.render.filepath=str(preview/(name+".png"))
                bpy.ops.render.render(write_still=True)
    print("AURA_FACE_CRAFT_BLENDER_OK:",actor,"paint layer, authored rig, independent expression keys and portable GLB.")


if __name__=="__main__":
    path,actor,*preview=sys.argv[sys.argv.index("--")+1:]
    verify(Path(path),actor,Path(preview[0]) if preview else None)
