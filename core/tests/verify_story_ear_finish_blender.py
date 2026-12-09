"""Reopen the original painted ear source and render its known good material.

The white control is a temporary renderer test (disconnect the linked color
input in memory), not a claim Blender itself used the incorrect appearance.
The approved package bytes are never edited.
"""
import argparse
from hashlib import sha256
from pathlib import Path
import sys

import bpy
from mathutils import Vector

HERE=Path(__file__).parent
sys.path[:0]=[str(HERE),str(HERE.parent/"scripts")]
from character_ear_craft import LAYER,PROFILE,TAG
from verify_story_ear_craft_blender import check_editable,validate_glb
from verify_story_lip_craft_blender import checked_file,manifest,open_blend,require

FACIAL={"ear","face","hair","hair-lock","neck","iris","iris-edge","pupil","eye","eye-glint","lid","lash","brow",
        "lip-upper","lip-lower","lip-seam"}
ROLES=("kisi-11","kisi-25")


def rgba(source):
    return tuple(tuple(round(v,5) for v in sample.color) for sample in source.data)


def layer_inputs(ear):
    skin=ear.data.materials[0]
    nodes=skin.node_tree.nodes
    surface=nodes["Principled BSDF"]
    color=surface.inputs["Base Color"]
    link,=color.links
    require(link.from_node.type=="VERTEX_COLOR" and link.from_node.layer_name==LAYER and
            abs(surface.inputs["Roughness"].default_value-.67)<1.e-6 and
            surface.inputs["Metallic"].default_value==0. and tuple(color.default_value)==(1.,1.,1.,1.),
            "Özgün kıkırdak renkleri normal mat Blender yüzeyine bağlı değil.")
    return skin,color,link.from_socket


def lamps(scene,target):
    world=bpy.data.worlds.new("Kulak boyası · nötr ortam")
    world.use_nodes=True
    world.node_tree.nodes["Background"].inputs[0].default_value=(.15,.15,.15,1.)
    world.node_tree.nodes["Background"].inputs[1].default_value=.21
    scene.world=world
    for offset,power,tint,size in (
        ((-.35,-.28,.19),10,(1.,1.,1.),.20),((.48,-.41,.03),8,(1.,1.,1.),.29)):
        bpy.ops.object.light_add(type="AREA",location=target+Vector(offset))
        lamp=bpy.context.object
        lamp.rotation_euler=(target-lamp.location).to_track_quat("-Z","Y").to_euler()
        lamp.data.energy=power
        lamp.data.size=size
        lamp.data.color=tint


def configure(scene,target):
    for obj in scene.objects:
        if obj.type=="LIGHT" or (obj.type=="MESH" and obj.get("aura_portrait_part") not in FACIAL):
            obj.hide_render=True
    lamps(scene,target)
    bpy.ops.object.camera_add()
    camera=bpy.context.object
    scene.camera=camera
    scene.view_settings.view_transform="Standard"
    scene.view_settings.exposure=-2.40
    scene.render.engine="CYCLES"
    scene.cycles.samples=18
    scene.cycles.seed=71
    scene.cycles.device="CPU"
    scene.cycles.use_denoising=False
    scene.render.resolution_x=400
    scene.render.resolution_y=272
    scene.render.resolution_percentage=100
    scene.render.image_settings.file_format="PNG"
    scene.render.image_settings.color_mode="RGB"
    return camera


def diagnostic_ear(ear):
    source=ear.data.materials[0]
    temp=bpy.data.materials.new("Yalnız kulak kanıt karesinin yerel rengi")
    temp.use_nodes=True
    shader=temp.node_tree.nodes["Principled BSDF"]
    color=(.004,.86,.004,1.)
    shader.inputs["Base Color"].default_value=color
    shader.inputs["Emission Color"].default_value=color
    shader.inputs["Emission Strength"].default_value=1.
    ear.data.materials[0]=temp
    return source


def observe(package,entry,output):
    role=entry["id"]
    path,source=checked_file(package,entry,"blend")
    original=sha256(source).hexdigest()
    result=validate_glb(checked_file(package,entry,"glb")[0])
    require(result is not None and set(result)=={"L","R"},"Onaylı GLB iki gerçek kıkırdak yüzeyi değil.")
    doc=open_blend(path)
    scene=doc.scene
    ears={m.get("aura_face_side"):m for m in scene.objects if m.type=="MESH" and m.get(TAG)==PROFILE}
    require(set(ears)=={"L","R"},"Blender iki özgün baş yüzeyi kayboldu.")
    face=next(obj for obj in scene.objects if obj.type=="MESH" and obj.get("aura_portrait_part")=="face")
    height=entry["height"]
    palettes={}
    for side,ear in ears.items():
        check_editable(ear,side,height)
        colors=rgba(ear.data.color_attributes[LAYER])
        require(len(colors)==578 and len(set(colors))>=350,"Özgün kıkırdak yerel boyaması düzenlenebilir değil.")
        palettes[side]=colors
        layer_inputs(ear)
    center=face.matrix_world@Vector((0.,-.015*height,.926*height))
    camera=configure(scene,center)
    for side,target in ears.items():
        sign=-1. if side=="L" else 1.
        focus=sum((target.matrix_world@Vector(p) for p in target.bound_box),Vector())/8.
        camera.data.type="ORTHO"
        camera.data.ortho_scale=.099*height
        camera.location=focus+Vector((sign*.58,-.16,.031))
        camera.rotation_euler=(focus-camera.location).to_track_quat("-Z","Y").to_euler()
        def render(variant):
            scene.render.filepath=str(output/f"{role}-{side.lower()}-{variant}.png")
            bpy.ops.render.render(write_still=True)
        render("native")
        material,base,socket=layer_inputs(target)
        material.node_tree.links.remove(base.links[0])
        render("white-control")
        material.node_tree.links.new(socket,base)
        color_source=diagnostic_ear(target)
        render("ownership")
        target.data.materials[0]=color_source
        require(rgba(target.data.color_attributes[LAYER])==palettes[side],
                "Kare karşılaştırması özgün kulak boyasından veri kaldırdı.")
    require(sha256(path.read_bytes()).hexdigest()==original,"Deneme onaylı düzenlenebilir kaynak dosyaya yazdı.")
    print("AURA_EAR_FINISH_BLENDER",role, {side:len(set(p)) for side,p in palettes.items()},original,flush=True)


if __name__=="__main__":
    cli=argparse.ArgumentParser()
    cli.add_argument("package",type=Path)
    cli.add_argument("output",type=Path)
    arg=cli.parse_args(sys.argv[sys.argv.index("--")+1:])
    arg.output.mkdir(parents=True,exist_ok=True)
    records=manifest(arg.package)
    for role in ROLES:observe(arg.package,records[role],arg.output)
