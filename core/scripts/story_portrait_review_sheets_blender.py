"""Render only a proven AURA portrait's self-contained GLB with a clean Blender."""
from __future__ import annotations

import itertools
import math
from pathlib import Path
import sys

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).resolve().parent))
from story_portrait_review_sheets import VIEWS, encode
from story_portrait_review_sheets_pair import camera_origin, lights_spec, Q, quantize, shared_crop
from story_portrait_review_sheets_png import HEIGHT, WIDTH


def stop(condition: bool,text: str):
    if not condition:
        raise ValueError(text)


def face_bounds(scene,actor: str):
    rigs=[item for item in scene.objects if item.type=="ARMATURE" and item.get("aura_role")=="character-rig"]
    stop(len(rigs)==1 and rigs[0].get("aura_story_id")==actor,"Seçilen karakterin iskeleti Blender’da doğrulanamadı.")
    rig=rigs[0]
    stop("bas" in rig.data.bones and len(scene.objects)<=390,"Portre sahnesi doğrulanmış boyutun dışında.")
    # No imported actor action, pose preset or motion is selected. Every
    # camera looks at the same authored mesh at rest.
    rig.animation_data_clear()
    rig.data.pose_position="REST"
    for mesh in scene.objects:
        if mesh.type=="MESH" and mesh.data.shape_keys:
            mesh.data.shape_keys.animation_data_clear()
            for key in list(mesh.data.shape_keys.key_blocks)[1:]:
                key.value=0.
    bpy.context.view_layer.update()
    chosen=[obj for obj in scene.objects if obj.type=="MESH" and obj.get("aura_portrait_part")=="face"
            and any(modifier.type=="ARMATURE" and modifier.object==rig for modifier in obj.modifiers)]
    stop(len(chosen)==1,"Seçilen oyuncuda doğrulanmış tek bir bağlı yüz bulunmalı.")
    face=chosen[0]
    points=[face.matrix_world@Vector(point) for point in face.bound_box]
    stop(all(math.isfinite(value) for point in points for value in point),"Portre ölçümleri sonlu değil.")
    lower=Vector(tuple(min(point[i] for point in points) for i in range(3)))
    upper=Vector(tuple(max(point[i] for point in points) for i in range(3)))
    middle=(lower+upper)/2
    extents=upper-lower
    stop(.11<=extents.z<=.41 and .08<=extents.x<=.34 and .07<=extents.y<=.40
         and abs(middle.x)<.1 and .60<=middle.z<=2.45,
         "Bağlı yüz çözünürlüğü veya duruşu çalışma sınırının dışında.")
    return middle,extents


def aim(obj,target):
    obj.rotation_euler=(target-obj.location).to_track_quat("-Z","Y").to_euler()


def lamp(scene,name,position,target,power,size,color):
    data=bpy.data.lights.new(name,"AREA")
    data.energy=power
    data.shape="DISK"
    data.size=size
    data.color=color
    obj=bpy.data.objects.new(name,data)
    scene.collection.objects.link(obj)
    obj.location=position
    aim(obj,target)
    return obj


def light_set(scene,target,heading,scale,form=False):
    for obj in [obj for obj in scene.objects if obj.type=="LIGHT"]:
        bpy.data.objects.remove(obj,do_unlink=True)
    view=Vector((math.sin(heading),-math.cos(heading),0.))
    camera_right=Vector((math.cos(heading),math.sin(heading),0.))
    up=Vector((0.,0.,1.))
    # Each camera uses the same relative set and calibrated distances, so a
    # darker far profile is not mistaken for a sculpt defect.
    key=target+scale*(view*1.35-camera_right*(1.9 if form else .95)+up*.95)
    fill=target+scale*(view*.88+camera_right*1.3+up*.20)
    edge=target+scale*(-view*1.1+camera_right*.55+up*1.25)
    scale_energy=(scale/.22)**2
    lamp(scene,"Biçim ana ışığı" if form else "Yumuşak ana ışık",
         key,target,22.*scale_energy,scale*(.45 if form else 1.65),(1.,.945,.89))
    lamp(scene,"Dolgu",fill,target,(4. if form else 10.)*scale_energy,scale*1.2,(.86,.93,1.))
    lamp(scene,"Kenar",edge,target,16.*scale_energy,scale*.86,(.89,.94,1.))


def load(glb:Path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    bpy.ops.import_scene.gltf(filepath=str(glb))
    return scene


def measure_pair_input(glb: Path,actor: str):
    scene=load(glb)
    face_center,face_size=face_bounds(scene,actor)
    rig=next(node for node in scene.objects if node.type=="ARMATURE" and node.get("aura_story_id")==actor)
    parts={"face","ear","concha","tragus","helix","hair","hair-lock","hairline"}
    selected=[obj for obj in scene.objects
              if obj.type=="MESH" and obj.get("aura_portrait_part") in parts
              and any(modifier.type=="ARMATURE" and modifier.object==rig for modifier in obj.modifiers)]
    stop(any(node.get("aura_portrait_part")=="hair" for node in selected) and
         sum(node.get("aura_portrait_part")=="ear" for node in selected)==2,
         "Ortak kadraj için bağlı saç ve iki kulak bulunmalı.")
    points=[node.matrix_world@Vector(coord) for node in selected for coord in node.bound_box]
    stop(all(math.isfinite(x) for pt in points for x in pt),"Ortak kadrajda portre sınırı sonlu değil.")
    low=[min(point[i] for point in points) for i in range(3)]
    high=[max(point[i] for point in points) for i in range(3)]
    extent=[b-a for a,b in zip(low,high,strict=True)]
    stop(all(face_size[i]*.99<=extent[i]<=face_size[i]*2.7 for i in range(3)) and
         all(abs((a+b)/2-face_center[i])<.12 for i,(a,b) in enumerate(zip(low,high,strict=True))),
         "Bağlı baş parçaları ortak portre ölçüsü içinde kalmalı.")
    root=quantize(x for row in rig.matrix_world for x in row)
    stop(all(abs(x)<=Q for x in root),"Portre iskeletinin yerel başlangıç matrisi geçersiz.")
    return (low,high),root


def actual_setup(identity: str,scene,camera,lamps,corners):
    bpy.context.view_layer.update()
    screen=[world_to_camera_view(scene,camera,Vector(corner)) for corner in corners]
    stop(all(.05<=p.x<=.95 and .05<=p.y<=.95 and p.z>.04 for p in screen),
         "İki başın ortak sınırlayıcısı güvenli görüntü alanının dışında.")
    return {"kimlik":identity,"matris_q":quantize(x for row in camera.matrix_world for x in row),
            "isiklar":[{"konum_um":quantize(node.matrix_world.translation),
                        "guc_q":round(node.data.energy*Q),"boyut_um":round(node.data.size*Q)} for node in lamps]}


def render(glb:Path,actor:str,dest:Path,*,common=None,corners=()):
    scene=load(glb)
    target,extents=face_bounds(scene,actor)
    if common is not None:
        source_target, source_scale=common
        target=Vector([x/Q for x in source_target])
        optics=source_scale/Q
    else:
        # Keep the existing single-edition crop.
        target.z+=.11*extents.z
        scale=max(extents)
        optics=scale*1.64
    camera_data=bpy.data.cameras.new("Sabit portre kadrajı")
    camera_data.type="ORTHO"
    camera_data.ortho_scale=optics
    camera_data.clip_start=.03
    camera_data.clip_end=8.
    camera=bpy.data.objects.new("Sabit portre kadrajı",camera_data)
    scene.collection.objects.link(camera)
    scene.camera=camera

    world=bpy.data.worlds.new("Sade portre arka planı")
    world.use_nodes=True
    world.node_tree.nodes["Background"].inputs[0].default_value=(.085,.102,.127,1)
    world.node_tree.nodes["Background"].inputs[1].default_value=.35
    scene.world=world
    scene.render.engine="CYCLES"
    scene.cycles.device="CPU"
    scene.cycles.samples=30
    scene.cycles.seed=71
    scene.cycles.use_denoising=False
    scene.cycles.max_bounces=4
    scene.render.threads_mode="FIXED"
    scene.render.threads=2
    scene.render.image_settings.file_format="PNG"
    scene.render.image_settings.color_mode="RGB"
    scene.render.image_settings.color_depth="8"
    scene.render.film_transparent=False
    scene.view_settings.view_transform="AgX"
    scene.view_settings.exposure=-.86
    scene.render.resolution_x=WIDTH
    scene.render.resolution_y=HEIGHT
    scene.render.resolution_percentage=100
    scene.render.use_file_extension=True

    measured=[]
    for identity,filename,_,degrees in VIEWS:
        h=math.radians(degrees)
        form=identity=="on-bicim"
        if common is None:
            camera.location=target+scale*Vector((math.sin(h)*3.,-math.cos(h)*3.,.13))
            aim(camera,target)
            light_set(scene,target,h,scale,form)
        else:
            camera.location=camera_origin(target,optics,degrees)
            aim(camera,target)
            for obj in [obj for obj in scene.objects if obj.type=="LIGHT"]:
                bpy.data.objects.remove(obj,do_unlink=True)
            rig=[lamp(scene,name,Vector(pos),target,power,size,color)
                 for name,(pos,power,size,color) in zip(("Ana ışık","Dolgu","Kenar"),
                      lights_spec(target,optics,degrees,form),strict=True)]
            measured.append(actual_setup(identity,scene,camera,rig,corners))
        scene.render.filepath=str(dest/filename)
        bpy.ops.render.render(write_still=True)
    if common is None:
        print("AURA_PORTRE_KARELERI_OK",flush=True)
        return None
    return {"hedef_um":quantize(target),"olcek_um":round(camera_data.ortho_scale*Q),"kameralar":measured}


def render_pair(before: Path,after: Path,actor: str,first: Path,last: Path,measurement: Path):
    beginning,rig_left=measure_pair_input(before,actor)
    ending,rig_right=measure_pair_input(after,actor)
    # Spatially offset or rotated editions require new source alignment, not
    # a silent alignment that could conceal an authored shape change.
    stop(all(abs(a-b)<=250 for a,b in zip(rig_left,rig_right,strict=True)),
         "İki portre aynı yerel iskelet duruşuna bağlı değil; hizalama değiştirilmedi.")
    shared=shared_crop([beginning,ending])
    corners=[*itertools.product(*zip(*beginning,strict=True)),*itertools.product(*zip(*ending,strict=True))]
    measured={"once":render(before,actor,first,common=shared,corners=corners),
              "sonra":render(after,actor,last,common=shared,corners=corners)}
    with measurement.open("xb") as file:
        file.write(encode(measured))
    print("AURA_PORTRE_CIFTI_OK",flush=True)


if __name__=="__main__":
    args=sys.argv[sys.argv.index("--")+1:]
    if args[0]=="--agiz":
        from story_portrait_review_sheets_mouth_blender import mouth_pair
        _,before,after,actor,proof,dest=args
        mouth_pair(Path(before),Path(after),actor,Path(proof),Path(dest))
    elif args[0]=="--malzeme":
        from story_portrait_review_sheets_material_blender import material_pair
        _,before,after,actor,dest=args
        material_pair(Path(before),Path(after),actor,Path(dest))
    elif args[0]=="--derinlik":
        from story_portrait_review_sheets_depth_blender import depth_pair
        _,before,after,actor,proof,dest=args
        depth_pair(Path(before),Path(after),actor,Path(proof),Path(dest))
    elif args[0]=="--siluet":
        from story_portrait_review_sheets_silhouette_blender import project_both
        _,before,after,actor,proof,dest=args
        project_both(Path(before),Path(after),actor,Path(proof),Path(dest))
    elif args[0]=="--cift":
        _,before,after,actor,first,last,evidence=args
        render_pair(Path(before),Path(after),actor,Path(first),Path(last),Path(evidence))
    else:
        glb,actor,dest=args
        render(Path(glb),actor,Path(dest))
