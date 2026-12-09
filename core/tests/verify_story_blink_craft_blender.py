"""Measure optical coverage and editable blink surface in saved native actors."""
import argparse
import json
from pathlib import Path
import math
import sys

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE=Path(__file__).parent
sys.path[:0]=[str(HERE),str(HERE.parent/"scripts")]
from character_blink_craft import PROFILE, TAG
from story_character_lids import inspect_lids
from story_dialogue_glb import chunks
from verify_story_lip_craft_blender import checked_file,digest,manifest,open_blend,require
from verify_story_oral_craft_blender import ear_topology

SELECTED={"kisi-1","kisi-11","kisi-25"}
PROTECTED={"face","neck","hair","hair-lock","iris","iris-edge","pupil","eye","eye-glint","brow",
           "lip-upper","lip-lower","lip-seam"}
OPTICAL={"eye","iris","iris-edge","eye-glint","pupil"}
LOCAL={"lid","lash"}|OPTICAL


def capture(obj, *, skip_close=False):
    mesh=obj.data
    source={
        "base":tuple(tuple(v.co) for v in mesh.vertices),
        "faces":tuple(tuple(face.vertices) for face in mesh.polygons),
        "groups":tuple((group.name,group.index) for group in obj.vertex_groups),
        "weights":tuple(tuple((g.group,g.weight) for g in v.groups) for v in mesh.vertices),
        "colors":{attribute.name:tuple(tuple(v.color) for v in attribute.data)
                  for attribute in mesh.color_attributes},
        "materials":tuple(mat.name for mat in mesh.materials),
        "deltas":{shape.name:tuple(tuple(k.co) for k in shape.data) for shape in mesh.shape_keys.key_blocks
                  if not skip_close or shape.name!="Göz kapama"},
    }
    return source


def key(obj):
    part=obj.get("aura_portrait_part")
    side=obj.get("aura_face_side")
    if part=="lid":
        return side,"upper" if obj.name.startswith("Üst ") else "lower"
    return side,part


def bits(scene):
    face=[obj for obj in scene.objects if obj.type=="MESH" and obj.get("aura_portrait_part")=="face"]
    eyes={key(obj):obj for obj in scene.objects if obj.type=="MESH" and obj.get("aura_portrait_part") in LOCAL}
    require(len(face)==1 and len(eyes)==16,"Yüz ve her gözde ayrı ayrı tam sekiz kaynak ağı gerekli.")
    return face[0],eyes


def applied(obj,blink,gaze):
    mesh=obj.data
    if not mesh.shape_keys:return tuple(tuple(v.co) for v in mesh.vertices)
    blocks=mesh.shape_keys.key_blocks
    close=blocks.get("Göz kapama")
    travel=blocks.get("Bakış sol" if gaze>0. else "Bakış sağ")
    if travel is None and len(blocks)>1 and obj.get("aura_portrait_part") in OPTICAL and obj.get("aura_eye_gaze"):
        travel=blocks[2 if gaze>0. else 3]
    rest=blocks[0]
    points=[]
    for i,origin in enumerate(rest.data):
        point=origin.co.copy()
        if close and blink:point+=(close.data[i].co-origin.co)*blink
        if travel and gaze:point+=(travel.data[i].co-origin.co)*abs(gaze)
        points.append(tuple(point))
    return points


def tree_for(obj,blink=0.,gaze=0.):
    return BVHTree.FromPolygons(applied(obj,blink,gaze),[tuple(p.vertices) for p in obj.data.polygons])


def optical_count(scene,side,blink,gaze=0.):
    face,eyes=bits(scene)
    pieces=[("face",tree_for(face))]
    for (role,part),obj in eyes.items():
        if role==side:pieces.append((part,tree_for(obj,blink,gaze)))
    sclera=eyes[(side,"eye")]
    points=[tuple(v.co) for v in sclera.data.vertices]
    minx,maxx=min(p[0] for p in points),max(p[0] for p in points)
    minz,maxz=min(p[2] for p in points),max(p[2] for p in points)
    forward=Vector((0.,1.,0.))
    counts={"optic":0,"lid":0}
    for i in range(35):
        x=minx+(maxx-minx)*(.07+.86*i/34)
        for j in range(25):
            z=minz+(maxz-minz)*(.025+.95*j/24)
            source=Vector((x,-.55,z))
            near=(2.,"")
            for part,index in pieces:
                location,_,_,distance=index.ray_cast(source,forward,1.)
                if location is not None and distance<near[0]:near=(distance,part)
            if near[1] in OPTICAL:counts["optic"]+=1
            if near[1] in ("upper","lower","lash"):counts["lid"]+=1
    return counts


def measure(scene,gaze):
    face,eyes=bits(scene)
    out={}
    for side in "LR":
        op1=optical_count(scene,side,0.,0.)
        op2=optical_count(scene,side,.63,0.)
        op3=optical_count(scene,side,1.,0.)
        entry={"acik":op1,"ara":op2,"kapali":op3}
        if gaze:
            entry["sola"]=optical_count(scene,side,1.,.72)
            entry["saga"]=optical_count(scene,side,1.,-.72)
        out[side]=entry
    return out


def exact_geometry(scene):
    _,eyes=bits(scene)
    return {f"{side}-{identity}":capture(obj,skip_close=identity in ("upper","lower","lash"))
            for (side,identity),obj in eyes.items()}


def sealed_meshes(scene):
    _,eyes=bits(scene)
    tagged={part:mesh for part,mesh in eyes.items() if mesh.get(TAG)==PROFILE}
    require(set(tagged)=={(s,p) for s in "LR" for p in ("upper","lower","lash")},
            "Yalnız dört kapak ve iki kirpik onaylı çizgide hareket edebilir.")
    for mesh in tagged.values():
        require(mesh.parent.type=="ARMATURE" and any(m.type=="ARMATURE" and m.object==mesh.parent for m in mesh.modifiers)
                and mesh.data.shape_keys.key_blocks.get("Göz kapama") is not None,
                "Fiziksel kırpma özgün baş iskeletinde düzenlenebilir değil.")
    return tagged


def portable(raw,expected,selected,mutate=False):
    doc,data=chunks(raw)
    nodes=doc["nodes"]
    tagged=[node for node in nodes if node.get("extras",{}).get(TAG)==PROFILE]
    require(len(tagged)==(6 if expected else 0),"Taşınabilir onay kapsamı eşleşmedi.")
    if not selected:return
    rig=next(node["extras"] for node in nodes if node.get("extras",{}).get("aura_lid_expression")=="goz-acikligi-1"
             and node.get("extras",{}).get("aura_lid_role") is None)
    require(inspect_lids(doc,data,nodes,rig,"goz-acikligi-1"),"Bağımsız GLB çoklu kırpmayı taşımadı.")
    if not mutate:return
    target=doc["meshes"][tagged[0]["mesh"]]["primitives"][0]["targets"]
    collision=next(node for node in tagged[1:] if
                   node["extras"]["aura_face_side"]==tagged[0]["extras"]["aura_face_side"])
    for entry,label,malformed in ((tagged[0]["extras"],TAG,"uydurma"),
                                  (rig,"aura_face_craft",None),
                                  (collision["extras"],"aura_lid_role",tagged[0]["extras"]["aura_lid_role"]),
                                  (target[0],"POSITION",target[2]["POSITION"])):
        old=entry[label]
        try:
            entry[label]=malformed
            try:
                inspect_lids(doc,data,nodes,rig,"goz-acikligi-1")
            except ValueError:
                continue
            raise AssertionError(f"Eksik onaylı veya yanlış kapak geometrisi reddedilmedi: {label}.")
        finally:
            entry[label]=old


def run(before,updated,old_limited,limited):
    rows=[manifest(directory) for directory in (before,updated,old_limited,limited)]
    require(rows[0].keys()==rows[1].keys()==rows[2].keys()==rows[3].keys() and len(rows[0])==25,
            "Karşılaştırmanın aynı 25 özgün kurgusal oyuncuyu kullanması gerekir.")
    report={}
    for role,base in rows[0].items():
        old=open_blend(checked_file(before,base,"blend")[0]).scene
        guard=(digest(old,PROTECTED),ear_topology(old))
        base_eyes=exact_geometry(old)
        old_visibility=measure(old,role=="kisi-25")
        new=open_blend(checked_file(updated,rows[1][role],"blend")[0]).scene
        require(guard==(digest(new,PROTECTED),ear_topology(new)) and exact_geometry(new)==base_eyes and
                rows[1][role].get("local_hair_attachment")==base.get("local_hair_attachment"),
                "Kırpma düzeltmesi sabit açık göz, bakış, kaş, boyun, dudak, saç veya cildi değiştirdi.")
        sealed_meshes(new)
        new_visibility=measure(new,role=="kisi-25")
        for side in "LR":
            original,observed=old_visibility[side],new_visibility[side]
            require(observed["acik"]==original["acik"] and observed["acik"]["optic"]>=340
                    and 20<observed["ara"]["optic"]<observed["acik"]["optic"],
                    f"{role}/{side}: açık göz aynı kalmadı veya yarım kırpma kayboldu: {observed}")
            require(observed["kapali"]["optic"]==0 and observed["kapali"]["lid"]>=625
                    and observed["kapali"]["optic"]<original["kapali"]["optic"],
                    f"{role}/{side}: gerçek kapalı gözde göz akı/iris sızıntısı kaldı: {original} -> {observed}")
            if role=="kisi-25":
                require(max(observed["sola"]["optic"],observed["saga"]["optic"])==0,
                        "Kırpma gerçek yatay bakışla birlikte gözü sızdırdı.")
        report[role]={"once":old_visibility,"sonra":new_visibility}
        old_small=open_blend(checked_file(old_limited,rows[2][role],"blend")[0]).scene
        source=digest(old_small,{"lid","lash"})
        new_small=open_blend(checked_file(limited,rows[3][role],"blend")[0]).scene
        if role not in SELECTED:
            require(digest(new_small,{"lid","lash"})==source,"Çifte onay dışında kaynak kırpma kımıldadı.")
        else:
            sealed_meshes(new_small)
        portable(checked_file(updated,rows[1][role],"glb")[1],True,True,role=="kisi-25")
        portable(checked_file(limited,rows[3][role],"glb")[1],role in SELECTED,
                 role in SELECTED or role=="kisi-16")
    return report


def raster(folder,out,role,tag):
    entry=manifest(folder)[role]
    scene=open_blend(checked_file(folder,entry,"blend")[0]).scene
    head,eyes=bits(scene)
    height=max(v.co.z for v in head.data.vertices)/.998
    center=head.matrix_world@Vector((0.,-.054*height,.935*height))
    portrait_parts=LOCAL|{"face","brow","ear","helix","hair","hair-lock","neck","lip-seam","lip-upper","lip-lower"}
    for obj in scene.objects:
        if obj.type=="LIGHT" or (obj.type=="MESH" and obj.get("aura_portrait_part") not in portrait_parts):
            obj.hide_render=True
    world=bpy.data.worlds.new("Göz yakın planı · nötr fon")
    world.use_nodes=True
    world.node_tree.nodes["Background"].inputs[0].default_value=(.102,.128,.164,1.)
    world.node_tree.nodes["Background"].inputs[1].default_value=.21
    scene.world=world
    for offset,power,tint,size in (
        ((-.35,-.28,.19),17,(1.,.89,.77),.20),((.48,-.41,.03),12,(.78,.86,1.),.29)):
        bpy.ops.object.light_add(type="AREA",location=center+Vector(offset))
        lamp=bpy.context.object
        lamp.rotation_euler=(center-lamp.location).to_track_quat("-Z","Y").to_euler()
        lamp.data.energy=power
        lamp.data.size=size
        lamp.data.color=tint
    bpy.ops.object.camera_add()
    camera=bpy.context.object
    scene.camera=camera
    camera.data.type="ORTHO";camera.data.ortho_scale=.177
    camera.location=center+Vector((0.,-.65,.021))
    camera.rotation_euler=(center-camera.location).to_track_quat("-Z","Y").to_euler()
    scene.render.engine="CYCLES";scene.cycles.samples=20
    scene.cycles.device="CPU";scene.cycles.use_denoising=False
    scene.render.resolution_x=400;scene.render.resolution_y=272;scene.render.resolution_percentage=100
    scene.render.image_settings.file_format="PNG"
    scene.render.image_settings.color_mode="RGB"
    for pose,weight in (("acik",0.),("ara",.63),("kapali",1.)):
        for obj in eyes.values():obj.data.shape_keys.key_blocks["Göz kapama"].value=weight
        scene.render.filepath=str(out/f"{role}-{pose}-{tag}.png")
        bpy.ops.render.render(write_still=True)


if __name__=="__main__":
    cli=argparse.ArgumentParser()
    for flag in ("once","sonra","sinirli-once","sinirli-sonra"):
        cli.add_argument("--"+flag,type=Path,required=True)
    cli.add_argument("--render",type=Path)
    opt=cli.parse_args(sys.argv[sys.argv.index("--")+1:])
    report=run(opt.once,opt.sonra,opt.sinirli_once,opt.sinirli_sonra)
    if opt.render:
        opt.render.mkdir()
        for role in ("kisi-11","kisi-25"):
            for folder,label in ((opt.once,"old"),(opt.sonra,"new")):
                raster(folder,opt.render,role,label)
    print("AURA_BLINK_CRAFT_BLENDER_OK: "+json.dumps(report,ensure_ascii=False))
