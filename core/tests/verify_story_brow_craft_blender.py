"""Reopen paired authorized actor files and measure each physical fitted brow."""
import argparse
import json
from pathlib import Path
import math
import sys

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE=Path(__file__).parent
sys.path[:0]=[str(HERE),str(HERE.parent/"scripts")]
from character_brow_craft import COLUMNS, LAYER, PROFILE, ROWS, TAG
from story_character_brows import inspect_brows
from story_dialogue_glb import chunks
from verify_story_lip_craft_blender import checked_file,digest,manifest,open_blend,require
from verify_story_oral_craft_blender import ear_topology

EXPECTED={"kisi-1","kisi-11","kisi-25"}
PROTECTED={"face","neck","hair","hair-lock","iris","iris-edge","pupil","eye","eye-glint","lash","lid",
           "lip-upper","lip-lower","lip-seam"}
SHAPES=("Temel","Kaş kaldır","Kaş çatma","Kaş kavisleme")


def scene_parts(scene):
    face=[obj for obj in scene.objects if obj.type=="MESH" and obj.get("aura_portrait_part")=="face"]
    brows={obj.get("aura_face_side"):obj for obj in scene.objects
           if obj.type=="MESH" and obj.get("aura_portrait_part")=="brow"}
    require(len(face)==1 and set(brows)=={"L","R"},"Yüz ve iki yerel kaş kaynağı gerekli.")
    return face[0],brows


def coordinates(obj):
    return tuple(tuple(v.co) for v in obj.data.vertices)


def ghost_map(face):
    points=coordinates(face)
    polygons=[list(p.vertices) for p in face.data.polygons]
    tree=BVHTree.FromPolygons(points,polygons)
    def depth(p):
        x,y,z=p
        result,*_=tree.ray_cast(Vector((x,-.55,z)),Vector((0.,1.,0.)),1.)
        require(result is not None,"Kaş noktası gerçek alın ağını bulmadı.")
        return result.y-y  # Positive = visible before the forehead.
    return depth


def attachment(points,depth,check):
    h=len(points)//2
    require(h>60 and h*2==len(points),"Arka yüzüyle aynı kaş gerekli.")
    front=[depth(p) for p in points[:h]]
    back=[depth(p) for p in points[h:]]
    raised=sum(.00007<y<.0035 for y in front)
    contact=sum(-.006<y<-.000015 for y in back)
    if check:
        require(raised/h>=.94 and contact/h>=.94 and all(-.0008<y<.0044 for y in front),
                f"Gerçek alın yüzüne yaklaşım taşmış: {raised}/{h}, {contact}/{h}, "
                f"ön aralık [{min(front):.5f},{max(front):.5f}].")
    return raised,contact,h


def lerp_pose(data, weights):
    v=data[0]
    return [tuple(k+sum(w*(part[i][d]-k) for w,part in zip(weights,data[1:],strict=True))
                  for d,k in enumerate(value)) for i,value in enumerate(v)]


def isolated_point_arrays(obj):
    return [tuple(tuple(v.co) for v in key.data) for key in obj.data.shape_keys.key_blocks]


def dynamic_measure(piece,depth,approved):
    values=isolated_point_arrays(piece)
    if approved:
        require(tuple(key.name for key in piece.data.shape_keys.key_blocks)==SHAPES,
                "Fiziksel kaş önceki üç düzenlenebilir işlemi korumadı.")
    require(len(values)==4,"Karşılaştırılan kaşın mevcut üç şekli gerekli.")
    stats={}
    for name,p in (("notr",(0.,0.,0.)),("kaldir",(1.,0.,0.)),("cat",(0.,1.,0.)),
                   ("kavis",(0.,0.,1.)),("ara",(0.3,.7,0.))):
        points=lerp_pose(values,p)
        front,back,total=attachment(points,depth,approved)
        stats[name]=[front,back,total]
    return stats


def check_native(item,old):
    mat=item.data.materials[0]
    require(item.get(TAG)==PROFILE and old is not None,"Seçilmiş iki gerçek lif kapağı oluşmadı.")
    require(len(item.data.vertices)==2*COLUMNS*len(ROWS) and len(item.data.polygons)==516,
            "Tek kapalı kaş ağı gerçek fiziksel lif yapısını taşımalı.")
    require(item.parent and item.parent.type=="ARMATURE" and
            any(m.type=="ARMATURE" and m.object==item.parent for m in item.modifiers),
            "Kaş baş iskeletinde düzenlenebilir değil.")
    require(len(item.vertex_groups)==1 and item.vertex_groups[0].name=="bas" and
            all(len(v.groups)==1 and v.groups[0].weight==1. for v in item.data.vertices),
            "Ayrık lifler baş hareketine bağlı değil.")
    require(old[0]==item.data.shape_keys.key_blocks[0].name,
            "Eski kaş düzenleme semantiği korunmadı.")
    colored=item.data.color_attributes.get(LAYER)
    require(colored and colored.domain=="POINT" and len(colored.data)==len(item.data.vertices),
            "Liflerin gerçek düzenlenebilir yerel pigmenti eksik.")
    palette=[tuple(v.color) for v in colored.data]
    require(len({tuple(round(v,3) for v in c) for c in palette})>=22 and
            all(c[3]==1. and all(math.isfinite(x) and 0.<x<=1. for x in c) for c in palette),
            "Opak tuvallerde bölgesel saç dokusu eksik.")
    linked=mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].links[0].from_node
    require(linked.type=="VERTEX_COLOR" and linked.layer_name==LAYER,
            "Renk katmanı gerçek cilt malzemesine bağlı değil.")
    bm=bmesh.new()
    try:
        bm.from_mesh(item.data)
        bm.verts.index_update()
        components={v.index for v in bm.verts}
        trail=[next(iter(bm.verts))]
        while trail:
            node=trail.pop()
            if node.index not in components:continue
            components.remove(node.index)
            trail.extend(edge.other_vert(node) for edge in node.link_edges)
        require(not components and all(e.is_manifold for e in bm.edges) and bm.calc_volume(signed=True)>1e-8,
                "Kaş, kopyalanabilir kapalı tek nesne yerine dağınık liflerden oluşuyor.")
    finally:
        bm.free()
    return len(palette)


def bundle_portable(raw,expected,opts,inject=False):
    doc,data=chunks(raw)
    nodes=doc["nodes"]
    tagged=[n for n in nodes if n.get("extras",{}).get(TAG)==PROFILE]
    require(len(tagged)==(2 if expected else 0),"Taşınabilir lif onay kapsamı eşleşmiyor.")
    if not opts:return
    rig=next(n["extras"] for n in nodes if n.get("extras",{}).get("aura_brow_expression")=="kas-kavis-1"
             and n.get("extras",{}).get("aura_portrait_part")!="brow")
    require(inspect_brows(doc,data,nodes,rig,"kas-kavis-1"),"Bağımsız GLB kaş hareketlerini taşıyamadı.")
    if not inject:return
    requires=[
        (tagged[0]["extras"],TAG,"uydurma"),
        (rig,"aura_face_craft",None),
        (tagged[0],"skin",8),
        (tagged[1]["extras"],"aura_face_side",tagged[0]["extras"]["aura_face_side"]),
    ]
    for item,label,replacement in requires:
        before=item[label]
        try:
            item[label]=replacement
            try:
                inspect_brows(doc,data,nodes,rig,"kas-kavis-1")
            except ValueError:
                continue
            raise AssertionError("Onay dışı işçilik veya sahte kaş verisi reddedilmedi.")
        finally:
            item[label]=before


def run(before,updated,old_limited,limited):
    rows=[manifest(directory) for directory in (before,updated,old_limited,limited)]
    require(rows[0].keys()==rows[1].keys()==rows[2].keys()==rows[3].keys() and len(rows[0])==25,
            "Karşılaştırmanın aynı 25 özgün kurgusal oyuncuyu kullanması gerekir.")
    measures={}
    for role,base in rows[0].items():
        old=open_blend(checked_file(before,base,"blend")[0]).scene
        face,brows=scene_parts(old)
        base_depth=ghost_map(face)
        base_attachment={side:dynamic_measure(item,base_depth,False) for side,item in brows.items()}
        # Blender ID references are invalid after independently reopening.
        old_shapes={side:tuple(key.name for key in v.data.shape_keys.key_blocks) for side,v in brows.items()}
        guarded=(digest(old,PROTECTED),ear_topology(old))
        new=open_blend(checked_file(updated,rows[1][role],"blend")[0]).scene
        require(guarded==(digest(new,PROTECTED),ear_topology(new)) and
                rows[1][role].get("local_hair_attachment")==base.get("local_hair_attachment"),
                "Kaş şekli gözler, cilt, boyun, dudak, kulak veya saç kaynağını değiştirdi.")
        face,sculpted=scene_parts(new)
        new_brow_data={side:coordinates(item) for side,item in sculpted.items()}
        focus=ghost_map(face)
        report={}
        for side,item in sculpted.items():
            report[side]={"noktalar":check_native(item,old_shapes[side]),"bagli":dynamic_measure(item,focus,True),
                          "once":base_attachment[side]}
        measures[role]=report
        small_old=open_blend(checked_file(old_limited,rows[2][role],"blend")[0]).scene
        limited_old_digest=digest(small_old,{"brow"})
        small_new=open_blend(checked_file(limited,rows[3][role],"blend")[0]).scene
        if role in EXPECTED:
            _,selected=scene_parts(small_new)
            require(all(item.get(TAG)==PROFILE and coordinates(item)==new_brow_data[side]
                        for side,item in selected.items()),"Çifte onayla aynı seçili yüzey üretilmedi.")
        else:
            require(digest(small_new,{"brow"})==limited_old_digest,
                    "Yalnız bir onayı olan veya seçilmeyen oyuncunun kaşı değişti.")
        bundle_portable(checked_file(updated,rows[1][role],"glb")[1],True,True,role=="kisi-25")
        bundle_portable(checked_file(limited,rows[3][role],"glb")[1],role in EXPECTED,
                        role in EXPECTED or role=="kisi-16")
    return measures


def raster(folder,out,role,tag,pose):
    entry=manifest(folder)[role]
    scene=open_blend(checked_file(folder,entry,"blend")[0]).scene
    head,brows=scene_parts(scene)
    height=max(v.co.z for v in head.data.vertices)/.998
    center=head.matrix_world@Vector((0.,-.051*height,.947*height))
    if pose=="mimik":
        brows["L"].data.shape_keys.key_blocks["Kaş çatma"].value=.86
        brows["R"].data.shape_keys.key_blocks["Kaş kavisleme"].value=.91
    for obj in scene.objects:
        if obj.type=="LIGHT":obj.hide_render=True
    world=bpy.data.worlds.new("Kaş yüzeyi nötr fonu")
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
    camera.location=center+Vector((.21 if pose=="mimik" else 0.,-.65,.025))
    camera.rotation_euler=(center-camera.location).to_track_quat("-Z","Y").to_euler()
    scene.render.engine="CYCLES";scene.cycles.samples=28
    scene.cycles.device="CPU";scene.cycles.use_denoising=False
    scene.render.resolution_x=400;scene.render.resolution_y=272;scene.render.resolution_percentage=100
    scene.render.image_settings.file_format="PNG"
    scene.render.image_settings.color_mode="RGB"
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
            for folder,label in ((opt.once,"once"),(opt.sonra,"sonra")):
                for pose in ("notr","mimik"):
                    raster(folder,opt.render,role,label,pose)
    print("AURA_BROW_CRAFT_BLENDER_OK: "+json.dumps(report,ensure_ascii=False))
