"""First-party Blender worker; inputs are bounded by story_motion_deck.py."""
import json
import math
from pathlib import Path
import sys

import bpy
from mathutils import Euler, Vector

sys.path.insert(0,str(Path(__file__).resolve().parent))
from story_motion_deck import WIDTH, HEIGHT


def aim(obj, point):
    obj.rotation_euler=(point-obj.location).to_track_quat("-Z","Y").to_euler()


def setup_camera(scene, center, width, height):
    bpy.ops.object.camera_add(location=center+Vector((.56,-4.8,1.05)))
    cam=bpy.context.object
    aim(cam,center)
    cam.data.type="ORTHO"
    cam.data.ortho_scale=max(height*1.17,width*1.17*HEIGHT/WIDTH)
    scene.camera=cam
    for name,power,color,loc,size in [
        ("Ana ışık",510,(.99,.90,.76),(-3,-4,4.4),3.7),
        ("Dolgu",290,(.67,.84,1),(3,-2,2.4),3.5),
        ("Kontur",610,(.76,1,.94),(1,3,3.8),2.6),
    ]:
        bpy.ops.object.light_add(type="AREA",location=loc)
        light=bpy.context.object
        light.name=name; light.data.energy=power; light.data.color=color; light.data.shape="DISK"; light.data.size=size
        aim(light,center)


def bounds(scene, meshes, frames):
    # Bounds are measured over all selected GLB skin poses. Fixed framing lets
    # reviewers tell genuine deformation from camera changes between keys.
    corners=[]
    for tick in frames:
        scene.frame_set(tick-1)
        depsgraph=bpy.context.evaluated_depsgraph_get()
        for mesh in meshes:
            evaluated=mesh.evaluated_get(depsgraph)
            corners.extend(evaluated.matrix_world @ Vector(corner) for corner in evaluated.bound_box)
    low=Vector(tuple(min(v[i] for v in corners) for i in range(3)))
    high=Vector(tuple(max(v[i] for v in corners) for i in range(3)))
    if not all(math.isfinite(v) for v in (*low,*high)) or not .7<high.z-low.z<4 or (high-low).length>5:
        raise ValueError("Karakterin gerçek poz sınırı geçersiz.")
    return low,high


def produce(glb, plan, output):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.render.fps=24
    scene.render.fps_base=1
    bpy.ops.import_scene.gltf(filepath=str(glb))
    rigs=[obj for obj in scene.objects if obj.type=="ARMATURE" and obj.get("aura_story_id")==plan["karakter"]]
    if len(rigs)!=1:
        raise ValueError("Karakterin GLB iskeleti bulunamadı.")
    rig,=rigs
    choices=[strip.action for track in rig.animation_data.nla_tracks if track.name==plan["klip"]
             for strip in track.strips if strip.action] if rig.animation_data else []
    if len(choices)!=1 or not rig.animation_data:
        raise ValueError("Karakter hareketi bulunamadı.")
    action,=choices
    rig.animation_data.use_nla=False
    rig.animation_data.action=action
    frames=[row["kare"] for row in plan["kareler"]]
    if abs(action.frame_range[0])>1e-4 or abs(action.frame_range[1]-(frames[-1]-1))>1e-4:
        raise ValueError("GLB klip süresi ve ana kare planı uyuşmuyor.")
    def belongs(mesh):
        return any(mod.type=="ARMATURE" and mod.object==rig for mod in mesh.modifiers) or mesh in rig.children_recursive
    meshes=[obj for obj in scene.objects if obj.type=="MESH" and belongs(obj) and not obj.hide_render]
    if not meshes or not any(mod.type=="ARMATURE" for mesh in meshes for mod in mesh.modifiers):
        raise ValueError("GLB'de deforme olabilen karakter ağı bulunamadı.")
    low,high=bounds(scene,meshes,frames)
    center=(high+low)*.5
    setup_camera(scene,center,high.x-low.x+.30*(high.y-low.y),high.z-low.z)
    # Neutral reference lighting and a subtle ground plane separate shoes from
    # the background without altering the source model or clip.
    bpy.ops.mesh.primitive_plane_add(size=200, location=(0,0,low.z-.015))
    material=bpy.data.materials.new("Nötr inceleme zemini")
    material.diffuse_color=(.027,.058,.068,1)
    bpy.context.object.data.materials.append(material)
    world=bpy.data.worlds.new("Kare masası ışığı")
    world.use_nodes=True
    world.node_tree.nodes["Background"].inputs[0].default_value=(.105,.18,.22,1)
    world.node_tree.nodes["Background"].inputs[1].default_value=.31
    scene.world=world
    scene.render.engine="CYCLES"
    scene.cycles.device="CPU"
    scene.cycles.samples=32
    scene.cycles.use_denoising=False
    scene.render.resolution_x=WIDTH; scene.render.resolution_y=HEIGHT; scene.render.resolution_percentage=100
    scene.render.image_settings.file_format="PNG"
    scene.render.image_settings.color_mode="RGB"
    for row in plan["kareler"]:
        tick=row["kare"]
        scene.frame_set(tick-1)
        for bone,angles in row["kemikler"].items():
            expected=Euler(tuple(map(math.radians,angles)),"XYZ").to_quaternion()
            actual=rig.pose.bones[bone].matrix_basis.to_quaternion().normalized()
            delta=2*math.acos(min(1.,abs(actual.dot(expected))))
            if delta>.01:
                raise ValueError(f"{tick}. karede GLB eklem pozu onaylı planla eşleşmiyor.")
        scene.render.filepath=str(output/f"kare-{tick:03d}.png")
        bpy.ops.render.render(write_still=True)


if __name__=="__main__":
    input_glb,input_motion,out=map(Path,sys.argv[sys.argv.index("--")+1:])
    produce(input_glb,json.loads(input_motion.read_bytes()),out)
