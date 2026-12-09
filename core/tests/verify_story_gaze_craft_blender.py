"""Measure optical layers against the actual saved sclera triangles in Blender."""
import argparse
from bisect import bisect_right
import json
import math
from pathlib import Path
import sys

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE=Path(__file__).parent
sys.path[:0]=[str(HERE),str(HERE.parent/"scripts")]
from character_gaze_craft import PROFILE,TAG,TRAVEL,RAIL_INSET
from story_character_gaze import GAZE_PROFILE,GAZE_TARGETS,GAZE_PARTS,inspect_gaze
from story_dialogue_glb import chunks
from verify_story_blink_craft_blender import optical_count
from verify_story_lip_craft_blender import checked_file,digest,manifest,open_blend,require
from verify_story_oral_craft_blender import ear_topology

SELECTED={"kisi-1","kisi-11","kisi-25"}
PROTECTED={"face","neck","hair","hair-lock","eye","brow","lid","lash","lip-upper","lip-lower","lip-seam"}


def lookup(scene):
    optics={}
    for obj in scene.objects:
        if obj.type!="MESH":continue
        part=obj.get("aura_portrait_part")
        if part not in GAZE_PARTS|{"eye"}:continue
        name=obj.get("aura_face_side"),part
        require(name not in optics,"Her göz için aynı yüzey iki kez kaydedilemez.")
        optics[name]=obj
    require(set(optics)=={(s,p) for s in "LR" for p in GAZE_PARTS|{"eye"}},
            "İki gerçek göz akı ve sekiz ayrı optik yüzey gerekli.")
    return optics


def archive(obj):
    m=obj.data
    return (tuple(tuple(v.co) for v in m.vertices),
            tuple(tuple(face.vertices) for face in m.polygons),
            tuple(tuple((g.group,g.weight) for g in v.groups) for v in m.vertices),
            tuple(material.name for material in m.materials),
            {layer.name:tuple(tuple(v.color) for v in layer.data) for layer in m.color_attributes},
            {key.name:tuple(tuple(v.co) for v in key.data) for key in m.shape_keys.key_blocks})


def sclera_surface(sclera,travel):
    # Derive rail envelope from the actual reopen, independently of generator and GLB validator.
    sclera.data.calc_loop_triangles()
    coords=[tuple(v.co) for v in sclera.data.vertices]
    edges={}
    for x,y,z in coords:
        edges.setdefault(x,set()).add(z)
    axis=sorted(edges)
    rows=[(min(edges[x]),max(edges[x])) for x in axis]
    four=BVHTree.FromPolygons(coords,[tuple(t.vertices) for t in sclera.data.loop_triangles],all_triangles=True)
    along=Vector((0.,1.,0.))
    require(len(axis)==25,"Gerçek göz akı 25 ölçülebilir sütundan oluşmalı.")

    def sampled(x,z):
        j=bisect_right(axis,x)
        require(0<j<len(axis),"Bakış bağımsız göz kenarı sınırını geçti.")
        lo,hi=axis[j-1:j+1]
        q=(x-lo)/(hi-lo)
        low=rows[j-1][0]+q*(rows[j][0]-rows[j-1][0])
        high=rows[j-1][1]+q*(rows[j][1]-rows[j-1][1])
        edge=RAIL_INSET*travel/TRAVEL
        z=min(high-edge,max(low+edge,z))
        hit,*_=four.ray_cast(Vector((x,-.55,z)),along,1.)
        require(hit is not None,"Kaydedilmiş gerçek göz akı temas noktası bulunamadı.")
        return hit.y
    return sampled


def measure(scene,selected):
    optics=lookup(scene)
    measurements={}
    for side in "LR":
        entries={identity:obj for (s,identity),obj in optics.items() if s==side and identity!="eye"}
        sample=entries["pupil"]
        travel=sample.data.shape_keys.key_blocks["Bakış sol"].data[0].co.x-sample.data.vertices[0].co.x
        require(.0037<travel<.0085,"Bakış büyüklüğü yerel yüz ölçeği dışında.")
        near=sclera_surface(optics[(side,"eye")],travel)
        for part,obj in entries.items():
            stamp=obj.get(TAG)
            require((stamp==PROFILE)==selected and
                    any(m.type=="ARMATURE" and m.object==obj.parent for m in obj.modifiers),
                    "Optik derinlik onayı veya düzenlenebilir yerel baş bağı değişti.")
            data=archive(obj)
            points=data[-1]["Temel"]
            baseline=[near(x,z)-y for x,y,z in points]
            stats=[]
            motions=[]
            for name,direction in GAZE_TARGETS:
                residual=[]
                depth_motion=[]
                for (x,y,z),(a,b,c),d in zip(points,data[-1][name],baseline,strict=True):
                    require(abs(a-x-travel*direction)<.000003 and abs(c-z)<.000001,
                            "Gözün özgün yatay hızı veya düşey konumu değişti.")
                    new=near(a,c)-b
                    residual.append(abs(new-d))
                    depth_motion.append(abs(b-y))
                stats.append(max(residual))
                motions.append(max(depth_motion))
            measurements[f"{side}-{part}"]={"max":stats,"derinlik":motions,"noktalar":len(points)}
    return measurements


def portable(raw,expected,selected,mutate=False):
    doc,data=chunks(raw)
    nodes=doc["nodes"]
    tagged=[node for node in nodes if node.get("extras",{}).get(TAG)==PROFILE]
    require(len(tagged)==(8 if expected else 0),"Taşınabilir kavisli bakış onay kapsamı eşleşmedi.")
    if not selected:return
    rig=next(node["extras"] for node in nodes if node.get("extras",{}).get("aura_eye_gaze")==GAZE_PROFILE
             and node.get("extras",{}).get("aura_portrait_part") not in GAZE_PARTS)
    require(inspect_gaze(doc,data,nodes,rig,GAZE_PROFILE),"Taşınabilir gerçek göz akı ve sekiz optik yüzey ayrıştı.")
    if not mutate:return
    one=tagged[0]
    target=doc["meshes"][one["mesh"]]["primitives"][0]["targets"]
    for entry,label,malformed in ((one["extras"],TAG,"uydurma"),
                                  (rig,"aura_face_craft",None),
                                  (one,"skin",8),
                                  (target[1],"POSITION",target[2]["POSITION"])):
        old=entry[label]
        try:
            entry[label]=malformed
            try:
                inspect_gaze(doc,data,nodes,rig,GAZE_PROFILE)
            except ValueError:
                continue
            raise AssertionError(f"Eksik veya yanlış kavisli bakış yükü reddedilmedi: {label}.")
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
        old_geometry={p:archive(obj) for p,obj in lookup(old).items() if p[1]!="eye"}
        original=measure(old,False)
        new=open_blend(checked_file(updated,rows[1][role],"blend")[0]).scene
        require(guard==(digest(new,PROTECTED),ear_topology(new)) and
                rows[1][role].get("local_hair_attachment")==base.get("local_hair_attachment"),
                "Bakış korunan yüz, göz akı, göz kapağı, kaş, boyun, dudak, saç veya kulak yapısını değiştirdi.")
        changed=measure(new,True)
        for key,obj in lookup(new).items():
            if key[1]=="eye":continue
            reviewed=archive(obj)
            previous=old_geometry[key]
            require(reviewed[:-1]==previous[:-1] and reviewed[-1]["Temel"]==previous[-1]["Temel"]
                    and reviewed[-1]["Göz kapama"]==previous[-1]["Göz kapama"],
                    "Arşiv göz biçimi, pigment, geometri, kapalı hedef veya iskelet taşındı.")
        report[role]={}
        for label in changed:
            old_max=max(original[label]["max"])
            new_max=max(changed[label]["max"])
            move=max(changed[label]["derinlik"])
            require(old_max>.00008 and move>.00008 and new_max<.000055 and new_max<.25*old_max,
                    f"{role}/{label}: gerçek cilt mesafesi düzelmedi {old_max:.7f}/{new_max:.7f}/{move:.7f}.")
            report[role][label]={"once_mm":round(old_max*1e3,4),"sonra_mm":round(new_max*1e3,4),
                                 "noktalar":changed[label]["noktalar"]}
        if role in {"kisi-11","kisi-25"}:
            for side in "LR":
                for look in (-1.,1.):
                    closed=optical_count(new,side,1.,look)
                    require(closed["optic"]==0 and closed["lid"]>=625,
                            "Gerçek tam kırpma, en uç kavisli bakışı örtmedi.")
        old_small=open_blend(checked_file(old_limited,rows[2][role],"blend")[0]).scene
        previous=digest(old_small,GAZE_PARTS)
        new_small=open_blend(checked_file(limited,rows[3][role],"blend")[0]).scene
        if role not in SELECTED:
            require(digest(new_small,GAZE_PARTS)==previous,"Çifte onay dışında kaynak bakış değişti.")
        else:
            require(all(obj.get(TAG)==PROFILE for key,obj in lookup(new_small).items() if key[1]!="eye"),
                    "Sınırlı onay gerçek kavisli bakış üretmedi.")
        portable(checked_file(updated,rows[1][role],"glb")[1],True,True,role=="kisi-25")
        portable(checked_file(limited,rows[3][role],"glb")[1],role in SELECTED,
                 role in SELECTED or role=="kisi-16")
    return report


def raster(folder,out,role,tag):
    row=manifest(folder)[role]
    scene=open_blend(checked_file(folder,row,"blend")[0]).scene
    head=next(obj for obj in scene.objects if obj.get("aura_portrait_part")=="face")
    optics=lookup(scene)
    height=max(v.co.z for v in head.data.vertices)/.998
    center=head.matrix_world@Vector((0.,-.052*height,.935*height))
    parts=PROTECTED|GAZE_PARTS|{"ear","helix"}
    for obj in scene.objects:
        if obj.type=="LIGHT" or (obj.type=="MESH" and obj.get("aura_portrait_part") not in parts):
            obj.hide_render=True
    world=bpy.data.worlds.new("Bakış yakın planı · nötr fon")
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
    camera.data.type="ORTHO";camera.data.ortho_scale=.178
    camera.location=center+Vector((-.15,-.65,.017))
    camera.rotation_euler=(center-camera.location).to_track_quat("-Z","Y").to_euler()
    scene.render.engine="CYCLES";scene.cycles.samples=20
    scene.cycles.device="CPU";scene.cycles.use_denoising=False
    scene.render.resolution_x=400;scene.render.resolution_y=272;scene.render.resolution_percentage=100
    scene.render.image_settings.file_format="PNG"
    scene.render.image_settings.color_mode="RGB"
    for label,sign in (("notr",0),("sag",-1),("sol",1)):
        for (side,part),piece in optics.items():
            if part not in GAZE_PARTS:continue
            for key,direction in GAZE_TARGETS:
                piece.data.shape_keys.key_blocks[key].value=float(sign==direction)
        scene.render.filepath=str(out/f"{role}-{label}-{tag}.png")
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
    print("AURA_BENT_GAZE_BLENDER_OK: "+json.dumps(report,ensure_ascii=False))
