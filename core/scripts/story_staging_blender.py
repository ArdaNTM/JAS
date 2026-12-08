"""Make movable cast anchors and a native Blender shot from the checked plans."""
from __future__ import annotations

import math

from story_staging_plan import CUT_FPS, SHOT_ROLES, camera_point, final_frame, shot_role, shots


def authored_shot(scene, collection, root, plan, sha, ordinal=None):
    root["aura_staging_sha256"]=sha
    if ordinal is not None:root["aura_staging_sequence"]=ordinal
    cameras=[]
    for index,cut in enumerate(shots(plan)):
        camera=create_camera(scene,collection,root,cut,index,plan["surum"]==2)
        cameras.append(camera)
        if plan["surum"]==2:
            marker=scene.timeline_markers.new(f"Kamera · kare {cut['kare']}",frame=cut["kare"])
            marker.camera=camera
    scene.camera=cameras[0]
    scene.render.resolution_x=960
    scene.render.resolution_y=720
    if plan["surum"]==2:
        scene.render.fps=CUT_FPS
        scene.render.fps_base=1.
        scene.frame_start=1
        scene.frame_end=final_frame(plan)
        scene.frame_set(1)
    return cameras[0]


def create_camera(scene, collection, root, cut, index, cinematic):
    import bpy
    from mathutils import Vector
    camera=cut["kamera"]
    anchors={}
    for role,fields in SHOT_ROLES.items():
        anchor=bpy.data.objects.new("Mizansen · "+shot_role(index,role),None)
        anchor.empty_display_type="PLAIN_AXES"
        anchor.empty_display_size=.22
        anchor.location=camera_point(camera,fields)
        anchor["aura_stage_shot"]=shot_role(index,role)
        if cinematic:anchor["aura_stage_frame"]=cut["kare"]
        anchor["aura_stage_fov"]=camera["aci"]
        anchor.parent=root
        collection.objects.link(anchor)
        anchors[role]=anchor
    # Camera is editable .blend source, but intentionally not a camera
    # object in the portable file; Godot uses the two approved GLB anchors.
    name="Mizansen kamerası"+(f" · {cut['kare']}" if cinematic else "")
    camera_data=bpy.data.cameras.new(name)
    camera_data.sensor_fit="VERTICAL"
    camera_data.lens_unit="FOV"
    camera_data.angle_y=math.radians(camera["aci"])
    obj=bpy.data.objects.new(name,camera_data)
    scene.collection.objects.link(obj)
    obj.location=anchors["kamera"].location
    obj.rotation_euler=(Vector(anchors["hedef"].location)-Vector(obj.location)).to_track_quat("-Z","Y").to_euler()
    copy=obj.constraints.new("COPY_LOCATION")
    copy.target=anchors["kamera"]
    aim=obj.constraints.new("TRACK_TO")
    aim.target=anchors["hedef"]
    aim.track_axis="TRACK_NEGATIVE_Z"
    aim.up_axis="UP_Y"
    return obj
