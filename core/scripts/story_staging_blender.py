"""Make movable cast anchors and a native Blender shot from the checked plans."""
from __future__ import annotations

import math

from story_staging_plan import SHOT_ROLES,camera_point


def authored_shot(scene, collection, root, plan, sha):
    import bpy
    from mathutils import Vector
    root["aura_staging_sha256"]=sha
    camera=plan["kamera"]
    anchors={}
    for role,fields in SHOT_ROLES.items():
        anchor=bpy.data.objects.new("Mizansen · "+role,None)
        anchor.empty_display_type="PLAIN_AXES"
        anchor.empty_display_size=.22
        anchor.location=camera_point(camera,fields)
        anchor["aura_stage_shot"]=role
        anchor["aura_stage_fov"]=camera["aci"]
        anchor.parent=root
        collection.objects.link(anchor)
        anchors[role]=anchor
    # Camera is editable .blend source, but intentionally not a camera
    # object in the portable file; Godot uses the two approved GLB anchors.
    camera_data=bpy.data.cameras.new("Mizansen kamerası")
    camera_data.sensor_fit="VERTICAL"
    camera_data.lens_unit="FOV"
    camera_data.angle_y=math.radians(camera["aci"])
    obj=bpy.data.objects.new("Mizansen kamerası",camera_data)
    scene.collection.objects.link(obj)
    obj.location=anchors["kamera"].location
    obj.rotation_euler=(Vector(anchors["hedef"].location)-Vector(obj.location)).to_track_quat("-Z","Y").to_euler()
    copy=obj.constraints.new("COPY_LOCATION")
    copy.target=anchors["kamera"]
    aim=obj.constraints.new("TRACK_TO")
    aim.target=anchors["hedef"]
    aim.track_axis="TRACK_NEGATIVE_Z"
    aim.up_axis="UP_Y"
    scene.camera=obj
    scene.render.resolution_x=960
    scene.render.resolution_y=720
    return obj
