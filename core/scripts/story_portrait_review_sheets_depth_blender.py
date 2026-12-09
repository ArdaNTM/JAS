"""Measure the nearest first hit of the exact selected face mesh in Blender."""
from pathlib import Path

import bpy
from bpy_extras.object_utils import world_to_camera_view

from story_portrait_review_sheets import MAX_MANIFEST, decode, regular
from story_portrait_review_sheets_blender import load, stop
from story_portrait_review_sheets_depth_map import NearestFace, ray_bytes, sample
from story_portrait_review_sheets_pair import inspect_alignment
from story_portrait_review_sheets_silhouette_blender import apply_camera, evaluated_geometry


def rays(glb:Path,actor:str,settings:dict,dest:Path,side:str):
    scene=load(glb)
    active=[(co,polys) for region,co,polys in evaluated_geometry(scene,actor) if region=="face"]
    stop(len(active)==1,"Derinlik ölçümü için tek gerçek yüz ağı gerekli.")
    coords,faces=active[0]
    data=bpy.data.cameras.new("Onaylı ortak portre derinlik kamerası")
    data.type="ORTHO"
    data.clip_start=.03
    data.clip_end=8.
    camera=bpy.data.objects.new("Onaylı ortak portre derinlik kamerası",data)
    scene.collection.objects.link(camera)
    scene.camera=camera
    scene.render.resolution_x=320
    scene.render.resolution_y=320
    scene.render.resolution_percentage=100
    scene.render.pixel_aspect_x=1.
    scene.render.pixel_aspect_y=1.
    for i,angle in enumerate(settings["kameralar"],start=1):
        apply_camera(scene,angle,settings["olcek_um"],camera)
        projected=[sample(world_to_camera_view(scene,camera,point)) for point in coords]
        field=NearestFace()
        for a,b,c in faces:
            field.add(projected[a],projected[b],projected[c])
        with (dest/f"{side}-{i:02}.ray").open("xb") as writer:
            writer.write(ray_bytes(field.depth))


def depth_pair(previous:Path,following:Path,actor:str,proof:Path,dest:Path):
    fixed=inspect_alignment(decode(regular(proof,MAX_MANIFEST)))
    rays(previous,actor,fixed,dest,"once")
    rays(following,actor,fixed,dest,"sonra")
    print("AURA_PORTRE_DERINLIK_OK",flush=True)
