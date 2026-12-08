"""Bake first-party reviewed level pieces with portable materials into .blend and GLB."""
from __future__ import annotations

from pathlib import Path
import sys

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).resolve().parent))
from build_story_game_assets_blender import parse_story
from story_level_plan import geometry, point, read_level

TINTS={
    "tas":((.22,.25,.23,1.),.86), "ahsap":((.31,.15,.073,1.),.77),
    "seramik":((.098,.23,.26,1.),.54), "beton":((.27,.28,.30,1.),.92),
    "dis":((.205,.245,.30,1.),.86), "ic":((.34,.36,.33,1.),.85),
    "pervaz":((.21,.30,.34,1.),.69), "lento":((.30,.38,.43,1.),.73),
    "esik":((.52,.35,.13,1.),.62), "kose":((.242,.288,.32,1.),.81),
}


def paint(key):
    color,rough=TINTS[key]
    item=bpy.data.materials.new("Mimari yüzey · "+key)
    item.diffuse_color=color
    item.use_nodes=True
    shader=item.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value=color
    shader.inputs["Roughness"].default_value=rough
    shader.inputs["Metallic"].default_value=0.
    return item


def block_object(piece,tone):
    mesh=bpy.data.meshes.new(piece.id)
    data=bmesh.new()
    try:
        bmesh.ops.create_cube(data,size=1.)
        for vertex in data.verts:
            vertex.co=Vector(tuple(c*size for c,size in zip(vertex.co,piece.extent,strict=True)))
        data.to_mesh(mesh)
    finally:
        data.free()
    mesh.materials.append(tone)
    obj=bpy.data.objects.new(piece.id,mesh)
    obj.location=piece.center
    obj["aura_level_part"]=piece.id
    obj["aura_level_kind"]=piece.kind
    obj["aura_level_collision"]=piece.kind in {"zemin","duvar"}
    return obj


def create(level,output):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.unit_settings.system="METRIC"
    editable=bpy.data.collections.new("Düzenlenebilir oda zemini ve ortak duvarlar")
    scene.collection.children.link(editable)
    surfaces={key:paint(key) for key in TINTS}
    for piece in geometry(level):
        obj=block_object(piece,surfaces[piece.tone])
        editable.objects.link(obj)
    markers=bpy.data.collections.new("İnceleme başlangıcı ve varışı")
    scene.collection.children.link(markers)
    for room in level.rooms:
        if room.id not in {level.start,level.goal}:continue
        marker=bpy.data.objects.new("Başlangıç" if room.id==level.start else "Varış",None)
        marker.empty_display_type="ARROWS"
        marker.location=point(room)
        marker["aura_level_room"]=room.id
        markers.objects.link(marker)
    origin=Vector((sum(point(r)[0] for r in level.rooms)/len(level.rooms),
                   sum(point(r)[1] for r in level.rooms)/len(level.rooms),0))
    extend=max(12.,max((Vector(point(room))-origin).length for room in level.rooms)*2.65)
    bpy.ops.object.camera_add(location=origin+Vector((.35*extend,-.58*extend,1.05*extend)))
    camera=bpy.context.object
    camera.rotation_euler=(origin-camera.location).to_track_quat("-Z","Y").to_euler()
    camera.data.type="ORTHO"
    bpy.context.view_layer.update()
    inverse=camera.matrix_world.inverted()
    projected=[inverse @ (obj.matrix_world @ Vector(vertex)) for obj in editable.objects for vertex in obj.bound_box]
    left,right=min(v.x for v in projected),max(v.x for v in projected)
    low,high=min(v.y for v in projected),max(v.y for v in projected)
    camera.location+=camera.matrix_world.to_quaternion() @ Vector(((left+right)/2,(low+high)/2,0))
    camera.data.ortho_scale=1.14*max(right-left,(high-low)*(720/630))
    scene.camera=camera
    bpy.ops.object.light_add(type="SUN",rotation=(.52,-.30,-.45))
    bpy.context.object.data.energy=2.2
    bpy.context.object.data.color=(1.,.925,.84)
    world=bpy.data.worlds.new("Yumuşak yerel ışık")
    world.use_nodes=True;world.node_tree.nodes["Background"].inputs[0].default_value=(.102,.15,.20,1.)
    scene.world=world
    scene.render.engine="CYCLES"
    scene.cycles.device="CPU";scene.cycles.samples=24;scene.cycles.use_denoising=False
    scene.render.resolution_x=720;scene.render.resolution_y=630;scene.render.resolution_percentage=100
    bpy.ops.wm.save_as_mainfile(filepath=str(output/"oyku-mekani.blend"))
    bpy.ops.object.select_all(action="DESELECT")
    for obj in editable.objects:obj.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(output/"oyku-mekani.glb"),export_format="GLB",
                              use_selection=True,export_extras=True,export_animations=False)


if __name__=="__main__":
    story,path,expected,out=sys.argv[sys.argv.index("--")+1:]
    with Path(story).open("rb") as source:
        plan=parse_story(source.read(32_769))
    level,_,_=read_level(Path(path),plan["locations"],approved_sha=expected)
    create(level,Path(out))
