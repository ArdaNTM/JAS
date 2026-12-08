"""Bake first-party reviewed level pieces with portable materials into .blend and GLB."""
from __future__ import annotations

from pathlib import Path
import sys

import math

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).resolve().parent))
from build_story_game_assets_blender import parse_story
from story_level_plan import Leaf, Ramp, geometry, point, ramp_mesh, read_level
from story_level_floorcraft import FINISH, mesh_data
from story_level_dressing import DressPiece, LIGHTS, dressing_geometry, read_dressing

TINTS={
    "kilit-panel":((.075,.118,.137,1.),.52),
    "kilit-sinyal":((.91,.236,.041,1.),.35),
    "kanat-ahsap":((.352,.158,.061,1.),.66),
    "kanat-boyalimetal":((.124,.233,.280,1.),.51),
    "tavan-siva":((.54,.56,.52,1.),.92),
    "tavan-ahsap":((.28,.157,.081,1.),.72),
    "pencere-cerceve":((.076,.125,.139,1.),.43),
    "pencere-cam":((.48,.78,.85,.23),.18),
    "rampa":((.20,.31,.35,1.),.78),
    "tas":((.22,.25,.23,1.),.86), "ahsap":((.31,.15,.073,1.),.77),
    "seramik":((.098,.23,.26,1.),.54), "beton":((.27,.28,.30,1.),.92),
    "dis":((.205,.245,.30,1.),.86), "ic":((.34,.36,.33,1.),.85),
    "pervaz":((.21,.30,.34,1.),.69), "lento":((.30,.38,.43,1.),.73),
    "esik":((.52,.35,.13,1.),.62), "kose":((.242,.288,.32,1.),.81),
}


def paint(key,dress=None):
    color,rough=TINTS[key] if dress is None else (dress.color,dress.rough)
    item=bpy.data.materials.new("Mimari yüzey · "+key)
    item.diffuse_color=color
    item.use_nodes=True
    shader=item.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value=color
    shader.inputs["Roughness"].default_value=rough
    shader.inputs["Metallic"].default_value=.48 if key=="pencere-cerceve" else 0. if dress is None else dress.metallic
    if key=="kilit-sinyal":
        shader.inputs["Emission Color"].default_value=color
        shader.inputs["Emission Strength"].default_value=.55
    if key=="pencere-cam":
        item.surface_render_method="BLENDED"
        shader.inputs["Alpha"].default_value=color[3]
    if dress and dress.light:
        shader.inputs["Emission Color"].default_value=dress.color
        shader.inputs["Emission Strength"].default_value=.55+dress.light.power/150.

    return item


def block_object(piece,tone):
    mesh=bpy.data.meshes.new(piece.id)
    if isinstance(piece,Ramp):
        vertices,faces=ramp_mesh(piece)
        mesh.from_pydata(vertices,[],faces);mesh.update()
    else:
        data=bmesh.new()
        try:
            bmesh.ops.create_cube(data,size=1.)
            for vertex in data.verts:
                vertex.co=Vector(tuple(c*size for c,size in zip(vertex.co,piece.extent,strict=True)))
            if isinstance(piece,Leaf):
                for vertex in data.verts:vertex.co+=Vector(piece.offset)
            if isinstance(piece,(DressPiece,Leaf)):
                bmesh.ops.bevel(data,geom=list(data.edges),offset=min(piece.bevel if isinstance(piece,DressPiece) else .009,min(piece.extent)*.38),
                               offset_type="OFFSET",segments=2,profile=.66,affect="EDGES")
                bmesh.ops.recalc_face_normals(data,faces=list(data.faces))
            data.to_mesh(mesh)
        finally:
            data.free()
    mesh.materials.append(tone)
    obj=bpy.data.objects.new(piece.id,mesh)
    obj.location=piece.hinge if isinstance(piece,Leaf) else piece.center
    obj["aura_level_part"]=piece.id
    obj["aura_level_kind"]=piece.kind
    if isinstance(piece,DressPiece):
        obj.rotation_euler.z=math.radians(piece.rotation)
        obj["aura_level_collision"]=piece.collider
        if piece.light:
            obj["aura_level_light_power"]=piece.light.power
            obj["aura_level_light_color"]=LIGHTS[piece.light.tone]
            obj["aura_level_light_room"]=piece.light.room
    else:
        obj["aura_level_collision"]=piece.kind in {"zemin","duvar","rampa","pencere-cerceve","tavan","kapi-kanat"}
        if isinstance(piece,Leaf):
            obj["aura_gate_toward"]=piece.spec.toward
            obj.rotation_euler.z=0.
            obj.keyframe_insert(data_path="rotation_euler",frame=1)
            obj.rotation_euler.z=math.radians(piece.rotation)
            obj.keyframe_insert(data_path="rotation_euler",frame=16)
            obj.rotation_euler.z=0.

    return obj


def finish_floors(scene,level):
    collection=bpy.data.collections.new("Düzenlenebilir döşeme kaplamaları")
    scene.collection.children.link(collection)
    swatches={}
    for room in level.rooms:
        if room.floor not in swatches:
            palette,rough,metal=FINISH[room.floor]
            swatches[room.floor]=[]
            for index,rgb in enumerate(palette):
                name=f"Döşeme · {room.floor} · {index+1}"
                material=bpy.data.materials.new(name)
                material.use_nodes=True
                shader=material.node_tree.nodes["Principled BSDF"]
                material.diffuse_color=(*rgb,1.)
                shader.inputs["Base Color"].default_value=material.diffuse_color
                shader.inputs["Roughness"].default_value=rough
                shader.inputs["Metallic"].default_value=metal
                swatches[room.floor].append(material)
        vertices,faces,shades=mesh_data(room)
        key="kaplama-"+room.id
        mesh=bpy.data.meshes.new(key);mesh.from_pydata(vertices,[],faces);mesh.update()
        for material in swatches[room.floor]:mesh.materials.append(material)
        mesh.polygons.foreach_set("material_index",shades)
        obj=bpy.data.objects.new(key,mesh)
        obj.location=point(room)
        obj["aura_level_part"]=key
        obj["aura_level_kind"]="kaplama"
        obj["aura_level_collision"]=False
        obj["aura_floor_room"]=room.id
        obj["aura_floor_style"]=room.floor
        collection.objects.link(obj)
    return collection


def create(level,output,dressing=None):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.unit_settings.system="METRIC"
    editable=bpy.data.collections.new("Düzenlenebilir oda zemini ve ortak duvarlar")
    scene.collection.children.link(editable)
    roofs=bpy.data.collections.new("Düzenlenebilir tavan ve tepe açıklıkları")
    scene.collection.children.link(roofs)
    surfaces={key:paint(key) for key in TINTS}
    for piece in geometry(level):
        obj=block_object(piece,surfaces[piece.tone])
        (roofs if piece.kind=="tavan" else editable).objects.link(obj)
    for piece in dressing_geometry(level,dressing):
        key="Döşeme · "+piece.tone+" · "+"-".join(f"{c:.5f}" for c in piece.color)
        if piece.light:key+=" · "+str(piece.light.power)
        if key not in surfaces:
            surfaces[key]=paint(key,piece)
        obj=block_object(piece,surfaces[key])
        editable.objects.link(obj)
        if piece.light:
            light=bpy.data.lights.new("Pratik ışık · "+piece.light.room,"POINT")
            light.color=piece.color[:3]
            light.energy=piece.light.power
            light.shadow_soft_size=.23
            lamp=bpy.data.objects.new(light.name,light)
            scene.collection.objects.link(lamp)
            lamp.location=Vector(piece.center)+Vector((0,0,-.17))
            lamp["aura_level_light_room"]=piece.light.room
    floors=finish_floors(scene,level)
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
    scene.frame_set(1)
    bpy.ops.wm.save_as_mainfile(filepath=str(output/"oyku-mekani.blend"))
    bpy.ops.object.select_all(action="DESELECT")
    for obj in (*editable.objects,*floors.objects,*roofs.objects):obj.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(output/"oyku-mekani.glb"),export_format="GLB",
                              use_selection=True,export_extras=True,export_animations=False)


if __name__=="__main__":
    story,path,expected,out,*extra=sys.argv[sys.argv.index("--")+1:]
    with Path(story).open("rb") as source:
        plan=parse_story(source.read(32_769))
    level,_,_=read_level(Path(path),plan["locations"],approved_sha=expected)
    dressing=read_dressing(Path(extra[0]),level,level_sha=expected,approved_sha=extra[1])[0] if extra else None
    create(level,Path(out),dressing)
