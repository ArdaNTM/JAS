"""Stable matched Cycles render of the real reopened authored pupil shell."""
import argparse
from pathlib import Path
import sys

import bpy
from mathutils import Vector

HERE=Path(__file__).parent
sys.path[:0]=[str(HERE),str(HERE.parent/"scripts")]
from verify_story_blink_craft_blender import bits
from verify_story_lid_attachment_pose_blender import apply_in_place
from verify_story_lip_craft_blender import checked_file,manifest,open_blend,require

FACIAL={"eye","iris","iris-edge","pupil","lash","lid","eye-glint","face","brow","ear","helix","hair","hair-lock"}


def lamp(center,offset,energy,color,radius):
    bpy.ops.object.light_add(type="AREA",location=center+Vector(offset))
    active=bpy.context.object
    active.rotation_euler=(center-active.location).to_track_quat("-Z","Y").to_euler()
    active.data.energy=energy
    active.data.size=radius
    active.data.color=color


def ramp_override(mesh,tone):
    layer=bpy.data.materials.new("Tanı · yalnız bu kare")
    layer.use_nodes=True
    shader=layer.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value=(*tone,1.)
    shader.inputs["Emission Color"].default_value=(*tone,1.)
    shader.inputs["Emission Strength"].default_value=1.
    shader.inputs["Metallic"].default_value=0.
    prior=mesh.data.materials[0]
    mesh.data.materials[0]=layer
    return prior


def render(packs,output):
    output.mkdir(parents=True,exist_ok=True)
    for label,package in packs:
        book=manifest(package)
        for role in ("kisi-11","kisi-25"):
            active=open_blend(checked_file(package,book[role],"blend")[0])
            scene=active.scene
            head,eyes=bits(scene)
            iris,pupil,edge=(eyes[("R",key)] for key in ("iris","pupil","iris-edge"))
            height=max(v.co.z for v in head.data.vertices)/.998
            require(.9<height<2.2,"Ölçülen portre boyu yerel bütçe dışında.")
            # Exact same native ellipse center in both sources. A pupil edit
            # never feeds camera bounds or light direction for this witness.
            center=pupil.matrix_world @ pupil.data.vertices[120].co
            head_local=pupil.matrix_world.inverted() @ center
            center=pupil.matrix_world @ Vector((head_local.x,-.054*height,head_local.z))
            for obj in scene.objects:
                if obj.type=="LIGHT" or (obj.type=="MESH" and obj.get("aura_portrait_part") not in FACIAL):
                    obj.hide_render=True
            world=bpy.data.worlds.new("Göz yakın planı · nötr fon")
            world.use_nodes=True
            world.node_tree.nodes["Background"].inputs[0].default_value=(.102,.128,.164,1.)
            world.node_tree.nodes["Background"].inputs[1].default_value=.21
            scene.world=world
            lamp(center,(-.35,-.28,.19),17,(1.,.89,.77),.20)
            lamp(center,(.48,-.41,.03),12,(.78,.86,1.),.29)
            bpy.ops.object.camera_add()
            camera=bpy.context.object
            scene.camera=camera
            camera.data.type="ORTHO"
            camera.data.ortho_scale=.045*height
            camera.location=center+Vector((.12,-.54,.02))
            camera.rotation_euler=(center-camera.location).to_track_quat("-Z","Y").to_euler()
            scene.render.engine="CYCLES"
            scene.cycles.samples=18
            scene.cycles.seed=25
            scene.cycles.device="CPU"
            scene.cycles.use_denoising=False
            scene.render.resolution_x=400
            scene.render.resolution_y=272
            scene.render.resolution_percentage=100
            scene.render.image_settings.file_format="PNG"
            scene.render.image_settings.color_mode="RGB"
            for variant,weights in [("open",{}),("gaze",{"Bakış sol":.72}),("closed",{"Bakış sağ":.72,"Göz kapama":1.})]:
                for mesh in eyes.values():apply_in_place(mesh,weights)
                active.view_layer.update()
                def capture(mode):
                    scene.render.filepath=str(output/f"{role}-{variant}-{label}-{mode}.png")
                    bpy.ops.render.render(write_still=True)
                capture("pbr")
                if variant!="open":continue
                old_iris=ramp_override(iris,(.9,.003,.003))
                old_pupil=ramp_override(pupil,(.003,.9,.003))
                old_edge=ramp_override(edge,(.003,.003,.9))
                capture("ownership")
                iris.data.materials[0]=old_iris
                pupil.data.materials[0]=old_pupil
                edge.data.materials[0]=old_edge
                pupil.hide_render=True
                capture("without-pupil")
                iris.hide_render=True
                capture("without-edits")
                pupil.hide_render=False
                iris.hide_render=False


if __name__=="__main__":
    cli=argparse.ArgumentParser()
    for key in ("before","after","output"):cli.add_argument("--"+key,type=Path,required=True)
    args=cli.parse_args(sys.argv[sys.argv.index("--")+1:])
    render((("before",args.before),("after",args.after)),args.output)
