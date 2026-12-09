"""Measure then render the same approved actor before/after actual native nose sculpt."""
import json
from pathlib import Path
import sys

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from character_face_detail_blender import NOSE_FIELD,NOSE_PROFILE
from story_character_face_craft import ATTR,LAYER,TARGETS,inspect_face_craft,nose_samples
from story_character_gaze import vec3
from story_dialogue_glb import chunks


def native(root,actor,camera_height):
    path=root/f"karakter-{actor}"
    document,data=chunks(path.with_suffix(".glb").read_bytes())
    node=next(o for o in document["nodes"] if o.get("extras",{}).get("aura_portrait_part")=="face")
    rig=next(o["extras"] for o in document["nodes"] if o.get("extras",{}).get("aura_role")=="character-rig")
    m=document["meshes"][node["mesh"]]["primitives"][0]
    index=m["attributes"]["POSITION"]
    rows=list(vec3(document,data,index,document["accessors"][index]["count"]))
    assert inspect_face_craft(document,data,document["nodes"],rig,rig[ATTR])
    bpy.ops.wm.open_mainfile(filepath=str(path.with_suffix(".blend")),use_scripts=False)
    scene=bpy.context.scene
    face=next(obj for obj in scene.objects if obj.type=="MESH" and obj.get("aura_portrait_part")=="face")
    assert face.modifiers["Baş kemiği"].object==face.parent and face.vertex_groups["bas"].weight(0)==1
    assert face.data.color_attributes[LAYER].data_type=="FLOAT_COLOR"
    assert [x.name for x in face.data.shape_keys.key_blocks]==["Temel","Gülümseme",*TARGETS]
    assert all(x.value==0. for x in face.data.shape_keys.key_blocks)
    editable=bmesh.new()
    try:
        editable.from_mesh(face.data)
        assert all(e.is_manifold for e in editable.edges) and editable.calc_volume()>0.
    finally:
        editable.free()
    center=[v.co.y for v in face.data.vertices
            if abs(v.co.x)<.001 and abs(v.co.z-(.922-.006)*camera_height)<.00015]
    assert center
    return rows,(len(face.data.vertices),len(face.data.polygons)),min(center),face.get(NOSE_FIELD),scene


def render(scene,path,height,profile):
    target=Vector((0.,-.042*height,.909*height))
    offset=Vector((.37 if profile else .12,-.70,.022))
    scene.camera.data.type="ORTHO"
    scene.camera.data.ortho_scale=.20*height/1.54
    scene.camera.location=target+offset
    scene.camera.rotation_euler=(target-scene.camera.location).to_track_quat("-Z","Y").to_euler()
    scene.render.resolution_x=scene.render.resolution_y=480
    scene.cycles.samples=24
    scene.cycles.seed=71
    scene.render.filepath=str(path)
    bpy.ops.render.render(write_still=True)


def verify(before,after,actor,shots):
    def manifest(folder):
        return json.loads((folder/"manifest.json").read_bytes())

    first,second=map(manifest,(before,after))
    assert first["brief_sha256"]==second["brief_sha256"]
    person=next(r for r in first["characters"] if r["id"]==actor)
    height=person["height"]
    rows,base_count,old_tip,old_mark,before_scene=native(before,actor,height)
    assert old_mark is None
    if shots:
        render(before_scene,shots/"önce-yuz.png",height,False)
        render(before_scene,shots/"önce-profil.png",height,True)
    points,edited_count,new_tip,new_mark,after_scene=native(after,actor,height)
    assert new_mark==NOSE_PROFILE and edited_count[0]==base_count[0]+4*48
    assert edited_count[1]==base_count[1]+4*48
    tip_projection=(old_tip-new_tip)*1000
    assert 4.<tip_projection<12.
    samples=nose_samples(points)
    wells=[(wing-hollow)*height*1000 for center,hollow,wing in samples]
    assert all(1.5<depth<10. for depth in wells)
    print("AURA_NOSE_NATIVE_OK:",actor,"vertices",base_count[0],"→",edited_count[0],
          "tip projection mm",round(tip_projection,3),"recess relief mm",*[round(x,3) for x in wells])
    if shots:
        render(after_scene,shots/"sonra-yuz.png",height,False)
        render(after_scene,shots/"sonra-profil.png",height,True)


if __name__=="__main__":
    before,after,actor,*preview=sys.argv[sys.argv.index("--")+1:]
    verify(Path(before),Path(after),actor,Path(preview[0]) if preview else None)
