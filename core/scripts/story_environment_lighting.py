"""Artwork-only local environment lights and camera frames; nothing is sent to GLB."""
from __future__ import annotations

import hashlib
from pathlib import Path

PROFILES = ("gunduz", "aksam", "gece")
# Normalized RGB in Blender's linear working color space and background strength.
AMBIENT = {
    "gunduz": ((.23,.38,.60), .62),
    "aksam": ((.28,.24,.41), .42),
    "gece": ((.095,.16,.34), .18),
}
SUN = {
    "gunduz": ((.99,.89,.76), 2.45, (-5.,-4.,8.)),
    "aksam": ((1.,.47,.22), 1.65, (5.,-4.,3.0)),
    "gece": ((.40,.56,1.), .68, (-5.,-5.,7.)),
}
DETAIL_CAMERA = {
    "entry": ((-3.1,-3.0,1.94),(-.84,1.16,1.38),33),
    "workshop": ((-.25,-2.52,1.88),(-.94,.76,1.18),44),
    "roof": ((.83,-2.53,1.77),(1.54,.60,.99),41),
}
# Visible softbox/strip positions match their practical area emitters rather than
# a fake color overlay. Add only to the non-exported Blender review collection.
PRACTICALS = {
    "entry": (((-2.7,.26,2.77),(1.08,.12),(.98,.68,.38),180),
              ((2.5,.65,2.77),(1.08,.12),(.98,.68,.38),150)),
    "workshop": (((-1.42,.34,2.52),(1.64,.18),(.77,.90,1.),245),
                 ((1.97,1.39,2.48),(1.24,.15),(.72,.86,1.),165)),
    "roof": (((-1.30,1.47,1.12),(.28,.11),(1.,.70,.41),26),
             ((2.16,-.05,1.15),(.30,.12),(1.,.70,.41),31)),
}


def point_at(item, coordinates):
    from mathutils import Vector
    item.rotation_euler = (Vector(coordinates)-item.location).to_track_quat("-Z","Y").to_euler()


def add_light(collection, name, kind, color, energy, location, look_at):
    import bpy
    data = bpy.data.lights.new(name, kind)
    light = bpy.data.objects.new(name, data)
    collection.objects.link(light)
    data.energy, data.color = energy,color
    light.location = location
    point_at(light,look_at)
    return light


def practical(collection, location, size, color, power, index):
    import bpy
    light = add_light(collection, f"Mekân lambası {index}", "AREA", color, power,
                      location,(location[0],location[1],0))
    light.data.shape = "RECTANGLE"
    light.data.size, light.data.size_y = size
    x,y,z = location
    dx,dy = (v/2 for v in size)
    dz=.026
    corners=[(x+i*dx,y+j*dy,z+k*dz) for k in (0,1) for i,j in ((-1,-1),(1,-1),(1,1),(-1,1))]
    polygons=[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]
    mesh=bpy.data.meshes.new(f"Lamba gövdesi {index}")
    mesh.from_pydata(corners,[],polygons)
    mesh.update()
    shape=bpy.data.objects.new(mesh.name,mesh)
    collection.objects.link(shape)
    mat=bpy.data.materials.new(f"Lamba camı {index}")
    mat.use_nodes=True
    shader=mat.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value=(*color,1.)
    shader.inputs["Emission Color"].default_value=(*color,1.)
    shader.inputs["Emission Strength"].default_value=min(4.,.26+power*.011)
    shader.inputs["Roughness"].default_value=.31
    mesh.materials.append(mat)


def set_art_direction(scene, preview, kind, profile):
    import bpy
    if profile not in PROFILES:
        raise ValueError("Mekân ışığı profili desteklenmiyor.")
    # Keep the original overall camera pose exactly, so before/after comparison
    # changes the illumination rather than perspective.
    wide=scene.camera
    wide["aura_camera_view"]="genel"
    wide.name="Genel bakış"
    pos,target,lens=DETAIL_CAMERA[kind]
    data=bpy.data.cameras.new("Ayrıntı kamerası")
    detail=bpy.data.objects.new(data.name,data)
    preview.objects.link(detail)
    detail.location=pos
    point_at(detail,target)
    data.lens=lens
    data.clip_start=.08
    detail["aura_camera_view"]="ayrinti"
    # Replace the legacy generic preview lights; these do not touch authored GLB objects.
    for obj in list(preview.objects):
        if obj.type=="LIGHT":
            bpy.data.objects.remove(obj,do_unlink=True)
    env, strength=AMBIENT[profile]
    background=scene.world.node_tree.nodes.get("Background")
    background.inputs["Color"].default_value=(*env,1.)
    background.inputs["Strength"].default_value=strength
    color,energy,position=SUN[profile]
    if kind=="workshop":
        # Interior: broad light enters beside the doorway in place of exterior sun.
        area=add_light(preview,"Kapıdan gelen ışık","AREA",color,{"gunduz":1050,"aksam":480,"gece":95}[profile],
                       (2.40,-4.40,3.54),(0,.62,1.05))
        area.data.shape="RECTANGLE"
        area.data.size,area.data.size_y=2.4,2.7
    else:
        sky=add_light(preview,"Dış ortam ışığı","SUN",color,energy,position,(0,.6,.4))
        sky.data.angle={"gunduz":.065,"aksam":.12,"gece":.16}[profile]
    for i,(p,d,rgb,w) in enumerate(PRACTICALS[kind],1):
        dim={"gunduz":.19,"aksam":.73,"gece":1.0}[profile]
        practical(preview,p,d,rgb,w*dim,i)
    scene["aura_lighting_profile"]=profile
    scene.camera=wide
    scene.render.resolution_x=720
    scene.render.resolution_y=480
    scene.cycles.samples=24
    return {"genel":wide,"ayrinti":detail}


def render_views(scene, cameras, target):
    """Render two PNGs with camera provenance; active Blender camera stays general."""
    import bpy
    original_camera=scene.camera
    original_path=scene.render.filepath
    export={}
    try:
        for shot,camera in cameras.items():
            path=Path(f"{target}-{shot}.png")
            scene.camera=camera
            scene.render.filepath=str(path)
            bpy.ops.render.render(write_still=True)
            with path.open("rb") as reader:
                checksum=hashlib.file_digest(reader,"sha256").hexdigest()
            export[shot]={"file":path.name,"bytes":path.stat().st_size,"sha256":checksum,
                          "camera":camera.name,
                          "lens_mm":camera.data.lens if camera.data.type=="PERSP" else None,
                          "ortho_m":camera.data.ortho_scale if camera.data.type=="ORTHO" else None}
    finally:
        scene.camera=original_camera
        scene.render.filepath=original_path
    return export
