"""Measure real skinned mouth geometry in native project and independent GLB import."""
import hashlib
import json
from pathlib import Path
import sys

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from story_dialogue_plan import PARTS, POSES
from story_dialogue_glb import chunks, validate_dialogue

NAMES={"lip-upper":"Üst dudak","lip-lower":"Alt dudak","lip-seam":"Ağız ayırımı"}

def capture(obj):
    evaluated=obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh=evaluated.to_mesh()
    try:
        return [evaluated.matrix_world@v.co for v in mesh.vertices]
    finally:
        evaluated.to_mesh_clear()

def dimensions(points):
    return [max(v[i] for v in points)-min(v[i] for v in points) for i in range(3)]

def geometry(job,native):
    scene=bpy.context.scene
    rig=next(r for r in scene.objects if r.type=="ARMATURE" and r.get("aura_story_id")==job["karakter"])
    rig.animation_data.use_nla=False
    rig.animation_data.action=None
    objects={}
    for part in PARTS:
        obj=next(o for o in scene.objects if o.type=="MESH" and o.name.split(".")[0]==NAMES[part])
        keys=obj.data.shape_keys
        assert list(k.name for k in keys.key_blocks)[1:]==["Gülümseme",*POSES.values()]
        assert any(m.type=="ARMATURE" and m.object==rig for m in obj.modifiers)
        assert all(abs(sum(g.weight for g in v.groups)-1.)<2e-6 for v in obj.data.vertices)
        animation=keys.animation_data
        if native:
            assert animation.action is not None
            mesh=bmesh.new()
            try:
                mesh.from_mesh(obj.data)
                assert all(e.is_manifold for e in mesh.edges) and mesh.calc_volume(signed=True)>0
            finally:mesh.free()
        else:
            assert len(animation.nla_tracks)==1 and animation.nla_tracks[0].name=="Diyalog"
            animation.nla_tracks[0].mute=False
        objects[part]=obj
    measurements={}
    for row in job["kareler"]:
        scene.frame_set(row["kare"])
        pose=row["agiz"]
        for obj in objects.values():
            keys=obj.data.shape_keys.key_blocks
            assert abs(keys["Gülümseme"].value)<.00025
            assert all(abs(keys[name].value-(1. if key==pose else 0.))<.00025 for key,name in POSES.items())
        measurements[pose]={part:dimensions(capture(obj)) for part,obj in objects.items()}
    seam=lambda pose:measurements[pose]["lip-seam"]
    assert seam("a")[2]>seam("dinlen")[2]+.009 and seam("a")[2]>seam("m")[2]+.009
    assert seam("o")[0]<seam("a")[0]*.85 and seam("u")[0]<seam("o")[0]*.84
    assert measurements["e"]["lip-upper"][0]>measurements["a"]["lip-upper"][0]*1.12
    return measurements, objects

def render_tiles(stage,job,objects,output):
    output.mkdir(exist_ok=True)
    stage.frame_set(1)
    lip=capture(objects["lip-upper"])
    center=sum(lip,Vector())/len(lip)+Vector((0,.012,.075))
    camera_at=center+Vector((.11,-2.5,.075))
    bpy.ops.object.camera_add(location=camera_at)
    camera=bpy.context.object
    camera.rotation_euler=(center-camera.location).to_track_quat("-Z","Y").to_euler()
    camera.data.type="ORTHO";camera.data.ortho_scale=.325
    stage.camera=camera
    for where,power,color in [((.6,-2.4,2.4),165,(1,.90,.78)),((-1.4,-1.7,1.9),115,(.76,.87,1.))]:
        bpy.ops.object.light_add(type="AREA",location=where)
        light=bpy.context.object;light.data.energy=power;light.data.size=1.4;light.data.color=color
        light.rotation_euler=(center-light.location).to_track_quat("-Z","Y").to_euler()
    world=bpy.data.worlds.new("Ağız inceleme fonu")
    world.use_nodes=True;world.node_tree.nodes["Background"].inputs[0].default_value=(.06,.08,.105,1.)
    stage.world=world
    stage.render.engine="CYCLES";stage.cycles.samples=20;stage.cycles.use_denoising=False
    stage.render.resolution_x=350;stage.render.resolution_y=390;stage.render.resolution_percentage=100
    for pose in ("dinlen","a","o","u","m"):
        frame=next(row["kare"] for row in job["kareler"] if row["agiz"]==pose)
        stage.frame_set(frame)
        stage.render.filepath=str(output/(pose+".png"))
        bpy.ops.render.render(write_still=True)

if __name__=="__main__":
    root,plan,*render=map(Path,sys.argv[sys.argv.index("--")+1:])
    raw=plan.read_bytes();job=json.loads(raw);slug=job["karakter"]
    stem=root/("karakter-"+slug)
    manifest=json.loads((root/"manifest.json").read_bytes())
    match=[r for r in manifest["characters"] if "local_dialogue_plan" in r]
    assert len(match)==1 and match[0]["id"]==slug and match[0]["local_dialogue_plan"]["sha256"]==hashlib.sha256(raw).hexdigest()
    for row in manifest["characters"]:
        doc,data=chunks((root/row["files"]["glb"]["file"]).read_bytes())
        if row["id"]==slug:validate_dialogue(doc,data,job)
        else:
            assert all(clip["name"]!="Diyalog" for clip in doc["animations"])
            assert not any(node.get("extras",{}).get("aura_dialogue_part") for node in doc["nodes"])
    bpy.ops.wm.open_mainfile(filepath=str(stem.with_suffix(".blend")),use_scripts=False)
    native,_=geometry(job,True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps=24
    bpy.ops.import_scene.gltf(filepath=str(stem.with_suffix(".glb")))
    imported,objects=geometry(job,False)
    for pose in native:
        for part in PARTS:
            assert max(abs(a-b) for a,b in zip(native[pose][part],imported[pose][part],strict=True))<.00025
    print("PASS Blender and GLB mouth geometry, opening/neutral/rounded (mm):",
          {pose:[round(value*1000,3) for value in imported[pose]["lip-seam"]] for pose in ["a","dinlen","o","u","m"]})
    if render:render_tiles(bpy.context.scene,job,objects,render[0])
