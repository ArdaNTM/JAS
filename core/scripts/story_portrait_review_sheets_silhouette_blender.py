"""Evaluate the approved fictional portrait's actual skinned meshes in Blender."""
from __future__ import annotations

from pathlib import Path

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix

from story_portrait_review_sheets import MAX_MANIFEST, decode, regular
from story_portrait_review_sheets_blender import face_bounds, load, stop
from story_portrait_review_sheets_pair import Q, inspect_alignment, quantize
from story_portrait_review_sheets_silhouette_mask import (
    MAX_TRIANGLES, Coverage, binary, fixed_point, union_fits,
)

MAX_VERTEX = 160_000
PARTS = {"face","ear","concha","tragus","helix","hair","hair-lock","hairline"}


def evaluated_geometry(scene,actor):
    # This applies the known zero/key-neutral pose and checks the physical face
    # bounds; it does not modify on-disk files or bind a preview microphone.
    face_bounds(scene,actor)
    parent=next(obj for obj in scene.objects if obj.type=="ARMATURE" and obj.get("aura_story_id")==actor)
    revision=bpy.context.evaluated_depsgraph_get()
    result=[]
    vertices_total=0
    triangles_total=0
    for node in scene.objects:
        part=node.get("aura_portrait_part")
        if (node.type!="MESH" or part not in PARTS or
            not any(mod.type=="ARMATURE" and mod.object==parent for mod in node.modifiers)):
            continue
        instance=node.evaluated_get(revision)
        mesh=instance.to_mesh()
        if mesh is None:
            raise ValueError("Portre ağı yerel Blender sahnesinde okunamadı.")
        try:
            mesh.calc_loop_triangles()
            vertices_total+=len(mesh.vertices)
            triangles_total+=len(mesh.loop_triangles)
            stop(vertices_total<=MAX_VERTEX and triangles_total<=MAX_TRIANGLES,
                 "Portre ağları karşılaştırma bütçesini aşıyor.")
            points=tuple(instance.matrix_world@vertex.co for vertex in mesh.vertices)
            faces=tuple(tuple(face.vertices) for face in mesh.loop_triangles)
            if points and faces:
                result.append((part,points,faces))
        finally:
            instance.to_mesh_clear()
    stop(sum(part=="face" for part,_,_ in result)==1 and sum(part=="ear" for part,_,_ in result)==2 and
         any(part=="hair" for part,_,_ in result),"Tek yüz, bağlı saç ve iki kulak ağı doğrulanamadı.")
    return result


def apply_camera(scene,settings,scale,camera):
    row=settings["matris_q"]
    camera.matrix_world=Matrix(tuple(tuple(row[4*j+k]/Q for k in range(4)) for j in range(4)))
    camera.data.ortho_scale=scale/Q
    bpy.context.view_layer.update()
    measured=quantize(x for line in camera.matrix_world for x in line)
    stop(all(abs(a-b)<=4 for a,b in zip(row,measured,strict=True)) and
         abs(round(camera.data.ortho_scale*Q)-scale)<=2,
         "Blender siluet kamerası onaylı ortak kadrajla eşleşmiyor.")


def overlays(glb:Path,actor:str,settings:dict,dest:Path,side:str):
    scene=load(glb)
    geometry=evaluated_geometry(scene,actor)
    data=bpy.data.cameras.new("Onaylı ortak siluet kamerası")
    data.type="ORTHO"
    data.clip_start=.03
    data.clip_end=8.
    camera=bpy.data.objects.new("Onaylı ortak siluet kamerası",data)
    scene.collection.objects.link(camera)
    scene.camera=camera
    scene.render.resolution_x=320
    scene.render.resolution_y=320
    scene.render.resolution_percentage=100
    scene.render.pixel_aspect_x=1.
    scene.render.pixel_aspect_y=1.
    for i,angle in enumerate(settings["kameralar"],start=1):
        apply_camera(scene,angle,settings["olcek_um"],camera)
        face=Coverage()
        surrounding=Coverage()
        for region,coords,faces in geometry:
            layer=face if region=="face" else surrounding
            projected=[fixed_point(world_to_camera_view(scene,camera,point)) for point in coords]
            for a,b,c in faces:
                layer.add(projected[a],projected[b],projected[c])
        face_mask=binary(bytes(face.data))
        head_mask=bytes(a|b for a,b in zip(face_mask,surrounding.data,strict=True))
        stop(union_fits(head_mask,face_mask),"Portre başı, aynı kameradaki yüz izdüşümünü kapsamıyor.")
        for region,mask in (("bas",head_mask),("yuz",face_mask)):
            with (dest/f"{side}-{i:02}-{region}.maske").open("xb") as writer:
                writer.write(mask)


def project_both(previous:Path,following:Path,actor:str,proof:Path,dest:Path):
    fixed=inspect_alignment(decode(regular(proof,MAX_MANIFEST)))
    overlays(previous,actor,fixed,dest,"once")
    overlays(following,actor,fixed,dest,"sonra")
    print("AURA_PORTRE_SILUET_OK",flush=True)
