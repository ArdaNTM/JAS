"""Measure preserved mouth-to-skin depth in real reopened editable Blender files."""
import argparse
import json
import math
from pathlib import Path
import sys

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE=Path(__file__).parent
sys.path[:0]=[str(HERE),str(HERE.parent/"scripts")]
from character_smile_attachment import PROFILE,TAG
from story_character_face_craft import inspect_face_craft
from story_dialogue_glb import chunks
from story_dialogue_plan import POSES
from verify_story_lip_craft_blender import checked_file,digest,manifest,open_blend,part_lookup,require
from verify_story_oral_craft_blender import ear_topology

SELECTED={"kisi-1","kisi-11","kisi-25"}
PROTECTED={"face","neck","hair","hair-lock","iris","iris-edge","pupil","eye","eye-glint","brow","lid","lash"}


def face_of(scene):
    selected=[obj for obj in scene.objects if obj.type=="MESH" and obj.get("aura_portrait_part")=="face"]
    require(len(selected)==1,"Gülümsemeyi taşıyan tam bir fiziksel yüz gerekli.")
    return selected[0]


def close(a,b,tolerance=2.2e-7):
    return abs(a-b)<=tolerance


def capture(obj):
    mesh=obj.data
    source={
        "base":tuple(tuple(v.co) for v in mesh.vertices),
        "faces":tuple(tuple(face.vertices) for face in mesh.polygons),
        "groups":tuple((group.name,group.index) for group in obj.vertex_groups),
        "weights":tuple(tuple((g.group,g.weight) for g in v.groups) for v in mesh.vertices),
        "colors":{attribute.name:tuple(tuple(v.color) for v in attribute.data)
                  for attribute in mesh.color_attributes},
        "materials":tuple(mat.name for mat in mesh.materials),
        "keys":tuple(key.name for key in mesh.shape_keys.key_blocks),
        "poses":{shape.name:tuple(tuple(k.co) for k in shape.data) for shape in mesh.shape_keys.key_blocks},
        "stamp":obj.get(TAG),
    }
    return source


def tree(face,blend):
    mesh=face.data
    mesh.calc_loop_triangles()
    basis=mesh.shape_keys.key_blocks[0]
    smile=mesh.shape_keys.key_blocks["Gülümseme"]
    points=[a.co.lerp(b.co,blend) for a,b in zip(basis.data,smile.data,strict=True)]
    return BVHTree.FromPolygons(points,[tuple(p.vertices) for p in mesh.loop_triangles],all_triangles=True)


def gap(mesh,point):
    x,y,z=point
    location,*_=mesh.ray_cast(Vector((x,-.55,z)),Vector((0.,1.,0.)),1.)
    require(location is not None,"Ön cildin gerçek üçgeni bulunamadı.")
    return location.y-y


def skin_gaps(face,mouth):
    default=tree(face,0.)
    smile=tree(face,1.)
    return {element:tuple(gap(smile,p)-gap(default,b) for b,p in zip(data["base"],data["poses"]["Gülümseme"],strict=True))
            for element,data in mouth.items()}


def approved_scene(scene):
    mouth=part_lookup(scene)
    require(all(obj.get(TAG)==PROFILE and obj.parent.type=="ARMATURE" and
                any(m.type=="ARMATURE" and m.object==obj.parent for m in obj.modifiers) for obj in mouth.values()),
            "Üç düzenlenebilir dudak/iç yüzey gerçek başa bağlı olmalı.")
    return mouth


def unchanged(before,after):
    a=before.copy();b=after.copy()
    a.pop("stamp");b.pop("stamp")
    targets_a=a.pop("poses")
    targets_b=b.pop("poses")
    smile_a=targets_a["Gülümseme"]
    smile_b=targets_b["Gülümseme"]
    require(a==b and {k:v for k,v in targets_a.items() if k!="Gülümseme"}==
            {k:v for k,v in targets_b.items() if k!="Gülümseme"},
            "Dudak kaynak yapısı, kapalı şekli, teni, kemikleri veya konuşma hedefleri değişti.")
    dz=[]
    for p,q in zip(smile_a,smile_b,strict=True):
        require(close(p[0],q[0]) and close(p[2],q[2]),"Gülümsemenin görünen X/Z ifadesi yeniden şekillendi.")
        dz.append(q[1]-p[1])
    require(max(map(abs,dz))>.001 and sum(abs(change)>.00035 for change in dz)>=25,
            "Gerçek düzenlenebilir dudak hedefi fiziksel cilt derinliği düzeltmesini taşımadı.")


def mixture(face,mouth,name):
    # The independent manual smile and recorded vowel remain separate.
    # A bounded mixed check exercises simultaneous actual triangle and lip
    # targets without claiming a correct arbitrary multi-expression scan.
    neutral=tree(face,0.)
    smiling=tree(face,.57)
    result=[]
    for obj in mouth.values():
        values=capture(obj)["poses"]
        for base,smile,vowel in zip(values["Temel"],values["Gülümseme"],values[name],strict=True):
            plain=tuple(b+.68*(v-b) for b,v in zip(base,vowel,strict=True))
            combined=tuple(p+.57*(s-b) for p,s,b in zip(plain,smile,base,strict=True))
            diff=abs(gap(smiling,combined)-gap(neutral,plain))
            result.append(diff)
    result.sort()
    return [result[len(result)//2],result[int((len(result)-1)*.95)]]


def portable(raw,expected,mutate=False):
    doc,data=chunks(raw)
    nodes=doc["nodes"]
    tagged=[node for node in nodes if node.get("extras",{}).get(TAG)==PROFILE]
    require(len(tagged)==(3 if expected else 0),"Taşınabilir gülümseme onay kapsamı eşleşmedi.")
    if not expected:return
    rig=next(node["extras"] for node in nodes if node.get("extras",{}).get("aura_face_craft")=="ten-mimik-1"
             and node.get("extras",{}).get("aura_portrait_part")!="face")
    require(inspect_face_craft(doc,data,nodes,rig,"ten-mimik-1")=="ten-mimik-1",
            "Taşınabilir gerçek ağız ve yüz derisi birlikte doğrulanmadı.")
    if not mutate:return
    surface=doc["meshes"][tagged[0]["mesh"]]["primitives"][0]
    for entry,label,malformed in ((tagged[0]["extras"],TAG,"uydurma"),
                                  (rig,"aura_face_craft",None),
                                  (tagged[1]["extras"],"aura_portrait_part",tagged[0]["extras"]["aura_portrait_part"]),
                                  (surface["targets"][0],"POSITION",surface["targets"][2]["POSITION"])):
        old=entry[label]
        try:
            entry[label]=malformed
            try:
                inspect_face_craft(doc,data,nodes,rig,"ten-mimik-1")
            except ValueError:
                continue
            raise AssertionError(f"Eksik veya yanlış gülümseme geometrisi reddedilmedi: {label}.")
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
        baseline=part_lookup(old)
        old_faces={p:capture(obj) for p,obj in baseline.items()}
        prior_gaps=skin_gaps(face_of(old),old_faces)
        prior_mix={code:mixture(face_of(old),baseline,POSES[code]) for code in ("a","e","o","m")} if role=="kisi-25" else {}
        new=open_blend(checked_file(updated,rows[1][role],"blend")[0]).scene
        require(guard==(digest(new,PROTECTED),ear_topology(new)) and
                rows[1][role].get("local_hair_attachment")==base.get("local_hair_attachment"),
                "Gülümseme yüz, göz, kaş, boyun, saç veya kulak kaynağını değiştirdi.")
        mouth=approved_scene(new)
        data={p:capture(obj) for p,obj in mouth.items()}
        gaps=skin_gaps(face_of(new),data)
        metrics={}
        for p,row in data.items():
            unchanged(old_faces[p],row)
            old_max=max(map(abs,prior_gaps[p]))
            new_max=max(map(abs,gaps[p]))
            old_rms=math.sqrt(sum(v*v for v in prior_gaps[p])/len(prior_gaps[p]))
            new_rms=math.sqrt(sum(v*v for v in gaps[p])/len(gaps[p]))
            require(old_max>.001 and old_rms>.00037 and new_max<.00028 and new_rms<old_rms*.08,
                    f"{role}/{p}: gülümseme fiziksel cilt uzaklığını düzeltmedi: {old_max:.7f}/{new_max:.7f}.")
            metrics[p]={"once_mm":round(old_max*1e3,4),"sonra_mm":round(new_max*1e3,4),"noktalar":len(row["base"])}
        if prior_mix:
            updated_mix={code:mixture(face_of(new),mouth,POSES[code]) for code in prior_mix}
            comparative={}
            for code,after in updated_mix.items():
                a=prior_mix[code]
                require(after[1]<a[1] and after[1]<.0022,
                        f"Bağımsız gülümseme ve konuşma {code} karışımı ciltte daha çok taşma üretti: {a} -> {after}.")
                comparative[code]=[round(a[1]*1e3,3),round(after[1]*1e3,3)]
            metrics["birlesik_p95_mm"]=comparative
        report[role]=metrics
        old_small=open_blend(checked_file(old_limited,rows[2][role],"blend")[0]).scene
        source=digest(old_small,set(data))
        new_small=open_blend(checked_file(limited,rows[3][role],"blend")[0]).scene
        if role not in SELECTED:
            require(digest(new_small,set(data))==source,"Açıkça seçilmeyen aktörün özgün gülümsemesi değişti.")
        else:
            require({p:capture(obj) for p,obj in approved_scene(new_small).items()}==data,
                    "Sınırlı onay daha farklı ağız hedefi üretti.")
        portable(checked_file(updated,rows[1][role],"glb")[1],True,role=="kisi-25")
        portable(checked_file(limited,rows[3][role],"glb")[1],role in SELECTED)
    return report


def raster(folder,out,role,tag):
    row=manifest(folder)[role]
    scene=open_blend(checked_file(folder,row,"blend")[0]).scene
    head=face_of(scene)
    height=max(v.co.z for v in head.data.vertices)/.998
    center=head.matrix_world@Vector((0.,-.056*height,.890*height))
    mouth=part_lookup(scene)
    roles=PROTECTED|set(mouth)|{"ear","helix"}
    for obj in scene.objects:
        if obj.type=="LIGHT" or (obj.type=="MESH" and obj.get("aura_portrait_part") not in roles):
            obj.hide_render=True
    world=bpy.data.worlds.new("Ağız yakın planı · nötr fon")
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
    camera.data.type="ORTHO";camera.data.ortho_scale=.147
    camera.location=center+Vector((.12,-.66,.018))
    camera.rotation_euler=(center-camera.location).to_track_quat("-Z","Y").to_euler()
    scene.render.engine="CYCLES";scene.cycles.samples=20
    scene.cycles.device="CPU";scene.cycles.use_denoising=False
    scene.render.resolution_x=400;scene.render.resolution_y=272;scene.render.resolution_percentage=100
    scene.render.image_settings.file_format="PNG"
    scene.render.image_settings.color_mode="RGB"
    states=[("notr",0.,0.),("gulumse",1.,0.)]
    if role=="kisi-25":states.append(("karisik",.57,.68))
    for label,smile,vowel in states:
        for obj in [head,*mouth.values()]:
            blocks=obj.data.shape_keys.key_blocks
            blocks["Gülümseme"].value=smile
            if blocks.get(POSES["a"]):blocks[POSES["a"]].value=vowel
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
    print("AURA_SMILE_ATTACHMENT_BLENDER_OK: "+json.dumps(report,ensure_ascii=False))
