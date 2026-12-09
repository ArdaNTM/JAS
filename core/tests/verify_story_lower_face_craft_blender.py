"""Reopen the full authored roster and measure localized lower-face sculpture."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

import bmesh
import bpy
from mathutils import Vector

HERE=Path(__file__).resolve().parent
sys.path[:0]=[str(HERE),str(HERE.parent/"scripts")]
from character_lower_face_craft import MAX_RELIEF, PROFILE, TAG
from story_character_face_craft import LAYER, embedded_colors
from story_character_gaze import vec3
from story_dialogue_glb import chunks
from verify_story_lip_craft_blender import checked_file, digest, manifest, open_blend, open_glb, require
from verify_story_oral_craft_blender import ear_topology

GUARDED={"neck","hair","hair-lock","iris","iris-edge","pupil","eye","eye-glint","lash","lid","brow",
         "lip-upper","lip-lower","lip-seam"}
PROTECTED_ROLE=("kisi-3","kisi-20","kisi-25")


def owned(scene):
    result=[obj for obj in scene.objects if obj.type=="MESH" and obj.get("aura_portrait_part")=="face"]
    require(len(result)==1,"Tam bir gerçek işlenebilir yüz olmalı.")
    return result[0]


def capture(item):
    mesh=item.data
    shapes=mesh.shape_keys.key_blocks
    paint=mesh.color_attributes.get(LAYER)
    return {
        "points":tuple(tuple(v.co) for v in mesh.vertices),
        "faces":tuple(tuple(p.vertices) for p in mesh.polygons),
        "shape_names":tuple(k.name for k in shapes),
        "shapes":tuple(tuple(tuple(v.co) for v in k.data) for k in shapes),
        "colors":tuple(tuple(v.color) for v in paint.data) if paint else (),
        "stamp":item.get(TAG),
    }


def physical(new,old):
    require(new["stamp"]==PROFILE and old["stamp"] is None,"Yeni yanak/cene çözümü yetkiyle eşleşmiyor.")
    require(new["faces"]==old["faces"] and len(new["points"])==len(old["points"])==960,
            "Yüz düzenlemeye hazır eski ana ağı ve dikişleri kaybetti.")
    require(new["shape_names"]==old["shape_names"] and len(new["shape_names"])==4,
            "Gülümseme/yanak/çene hareket kanalları değişti.")
    require(len(old["colors"])==len(new["colors"])==960,"Düzenlenebilir gerçek ten pigmenti eksik.")
    H=max(z for _,_,z in old["points"])/.998
    parts={"sol_yanak":[],"sag_yanak":[],"cene":[]}
    colors={}
    for i,((x,y,z),(a,b,c)) in enumerate(zip(old["points"],new["points"],strict=True)):
        require(x==a and z==c,"Yanak topolojisi özgün yatay/dikey iskelet noktalarına dokundu.")
        dx=x/H;dy=y/H;dz=z/H-.922
        lift=(b-y)/H
        changed=(x,y,z)!=(a,b,c)
        old_tint=old["colors"][i]
        revised=new["colors"][i]
        pigment=max(abs(m-n) for m,n in zip(old_tint,revised,strict=True))
        require(abs(lift)<=MAX_RELIEF+1e-6 and abs(revised[3]-old_tint[3])<1.e-6,
                "Fiziksel yer değiştirme veya opak tene güvenli sınır dışı uygulama.")
        cheek=(.02199<abs(dx)<.04801 and -.04901<dz<-.01499 and dy<-.02999)
        chin=(.0<abs(dx)<.02801 and -.06801<dz<-.04349 and dy<-.02549)
        # Pigment may still change at the very slight signed zero crossing
        # of two physical bands, but never outside the same artist region.
        if changed or old_tint!=revised:
            require(cheek or chin,f"Yanak veya çene dışı ten/çapa: {(dx,dy,dz)!r}, hareket={lift!r}, pigment={pigment!r}.")
            label="cene" if chin and not cheek else "sol_yanak" if x<0. else "sag_yanak"
            parts[label].append(lift*H*1000.)
            colors[label]=max(colors.get(label,0.),pigment)
        else:
            require((x,y,z)==(a,b,c) and old_tint==revised,
                    "Yüzün seçili bölge dışındaki tam değerleri korumadı.")
        for ns,os in zip(new["shapes"][1:],old["shapes"][1:],strict=True):
            for actual,previous,axis_base_new,axis_base_old in zip(ns[i],os[i],(a,b,c),(x,y,z),strict=True):
                require(abs((actual-axis_base_new)-(previous-axis_base_old))<2.1e-7,
                        "Yerel yanak eklentisi yüz ifadesinin gerçek hareket vektörünü değiştirdi.")
    for label,delta in parts.items():
        require(len(delta)>=3 and min(delta)<-.38 and max(delta)>.38 and colors[label]>.0038,
                f"{label}: fiziksel bölgesel yükselti/oyuk ve farklı pigment birlikte ölçülemedi {delta!r}.")
    return {k:{"noktalar":len(v),"oyuk_mm":round(max(v),3),"kabarti_mm":round(-min(v),3),
               "yerel_pigment":round(colors[k],5)} for k,v in parts.items()}


def checked_native(face):
    obj=face
    bm=bmesh.new()
    try:
        bm.from_mesh(obj.data)
        require(all(edge.is_manifold for edge in bm.edges) and bm.calc_volume(signed=True)>1.e-7,
                "Gerçek düzenlenebilir yüz kapalı tek hacim olmaktan çıktı.")
    finally:
        bm.free()
    require(any(m.type=="ARMATURE" and m.object is not None for m in obj.modifiers),
            "Fiziksel yüz, mevcut canlı baş iskeletine bağlı değil.")


def find_glb(raw,approved):
    doc,data=chunks(raw)
    nodes=[n for n in doc["nodes"] if n.get("extras",{}).get("aura_portrait_part")=="face"]
    require(len(nodes)==1 and nodes[0].get("skin")==0,"Taşınabilir yüz bağımsız iskeleti olmadı.")
    node=nodes[0]
    require((node.get("extras",{}).get(TAG)==PROFILE)==approved,"GLB gerçek yeni yüz işçiliği onayı uyuşmuyor.")
    source=doc["meshes"][node["mesh"]]
    require(len(source.get("primitives",[]))==1,"Tek düzenlenebilir yüz gerçek GPU ilkeli değişti.")
    p=source["primitives"][0]
    n=doc["accessors"][p["attributes"]["POSITION"]]["count"]
    coordinates=tuple(vec3(doc,data,p["attributes"]["POSITION"],n))
    require(len(p.get("targets",[]))==3,"Üç ayrı taşınabilir yüz ifadesi eksik.")
    colors=embedded_colors(doc,data,p["attributes"]["COLOR_0"],n)
    return coordinates,colors


def portable_delta(prior,patched):
    old,a=find_glb(prior,False); new,b=find_glb(patched,True)
    require(len(old)==len(new) and len(old)>=960,"Taşınabilir yüz sayısında açıklanamayan değişiklik.")
    moved=[]
    for p,q in zip(old,new,strict=True):
        require(p[0]==q[0] and p[1]==q[1],
                "GLB, yüzün yanal/yukarı fiziksel çapasını değiştirmiş.")
        if p[2]!=q[2]:
            moved.append(q[2]-p[2])
    require(len(moved)>=10 and len(moved)<220 and min(moved)<-.00028 and max(moved)>.00028,
            "Bağımsız GLB gerçek yerel yanak/çene geometri farkını taşımadı.")
    require(9<=sum(x!=y for x,y in zip(a,b,strict=True))<250,
            "GLB yeni koyu/aydınlık şekil ile asıl sınırlı pigment ilişkisini kaybetti.")
    return len(moved)


def verify(before,after,limited,limited_before):
    old,new=(manifest(folder) for folder in (before,after))
    require(old.keys()==new.keys() and len(old)==25,"Gerçek 25 karakter paketi aynı değil.")
    result={}
    if limited:
        current_limited,old_limited=(manifest(folder) for folder in (limited,limited_before))
        require(current_limited.keys()==old_limited.keys()==old.keys(),"Ayrık onay farklı kadro getirdi.")
    for role,entry in old.items():
        updated=new[role]
        require(entry.get("local_hair_attachment")==updated.get("local_hair_attachment"),
                "Onay dışı saç yerleşimi sonucu değişti.")
        original=open_blend(checked_file(before,entry,"blend")[0]).scene
        guard=(digest(original,GUARDED),ear_topology(original))
        baseline=capture(owned(original))
        patched=open_blend(checked_file(after,updated,"blend")[0]).scene
        candidate=owned(patched)
        require((digest(patched,GUARDED),ear_topology(patched))==guard,
                f"{role}: göz, ağız, saç, boyun veya kulak değişti.")
        checked_native(candidate)
        quality=physical(capture(candidate),baseline)
        glb=checked_file(after,updated,"glb")
        portable=portable_delta(checked_file(before,entry,"glb")[1],glb[1])
        if role in PROTECTED_ROLE:
            imported=owned(open_glb(glb[0]).scene)
            require(imported.get(TAG)==PROFILE and imported.data.color_attributes and
                    imported.data.shape_keys and len(imported.data.shape_keys.key_blocks)==4,
                    "Bağımsız Blender içe aktarması gerçek yüz yüzeyini korumadı.")
        if limited and role not in ("kisi-1","kisi-11","kisi-25"):
            previous=open_blend(checked_file(limited_before,old_limited[role],"blend")[0]).scene
            a=capture(owned(previous))
            observed=open_blend(checked_file(limited,current_limited[role],"blend")[0]).scene
            b=capture(owned(observed))
            require(a==b and b["stamp"] is None,f"{role}: onay kapsamı dışındaki yüz değişti.")
        result[role]={"blender":quality,"tasima_noktasi":portable}
    return result


def render(folder,out,role,tag):
    scene=open_blend(folder/f"karakter-{role}.blend").scene
    head=owned(scene)
    height=max(v.co.z for v in head.data.vertices)/.998
    # Anchor to the shared unchanged mouth position and camera distances.
    center=head.matrix_world@Vector((0.,-.056*height,.890*height))
    world=bpy.data.worlds.new("Yanak ve çene karşılaştırma fonu")
    world.use_nodes=True
    world.node_tree.nodes["Background"].inputs[0].default_value=(.105,.13,.169,1.)
    world.node_tree.nodes["Background"].inputs[1].default_value=.22
    scene.world=world
    for where,power,rgb in (
        ((-.40,-.33,.16),38,(1.,.92,.84)),((.42,-.57,.14),19,(.78,.86,1.))):
        bpy.ops.object.light_add(type="AREA",location=center+Vector(where))
        light=bpy.context.object
        light.rotation_euler=(center-light.location).to_track_quat("-Z","Y").to_euler()
        light.data.energy=power
        light.data.size=.27
        light.data.color=rgb
    bpy.ops.object.camera_add()
    camera=bpy.context.object;scene.camera=camera
    camera.data.type="ORTHO";camera.data.ortho_scale=.205
    scene.render.engine="CYCLES";scene.cycles.samples=22
    scene.cycles.device="CPU";scene.cycles.use_denoising=False
    scene.render.resolution_x=360;scene.render.resolution_y=272;scene.render.resolution_percentage=100
    scene.render.image_settings.file_format="PNG"
    scene.render.image_settings.color_mode="RGB"
    for label,offset in (("on",(0.,-.70,.015)),("ceyrek",(.37,-.66,.025))):
        camera.location=center+Vector(offset)
        camera.rotation_euler=(center-camera.location).to_track_quat("-Z","Y").to_euler()
        scene.render.filepath=str(out/f"{role}-{label}-{tag}.png")
        bpy.ops.render.render(write_still=True)


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--once",type=Path,required=True)
    parser.add_argument("--sonra",type=Path,required=True)
    parser.add_argument("--sinirli",type=Path)
    parser.add_argument("--sinirli-once",type=Path)
    parser.add_argument("--render",type=Path)
    args=parser.parse_args(sys.argv[sys.argv.index("--")+1:])
    if bool(args.sinirli)!=bool(args.sinirli_once):
        parser.error("Sınırlı onayın önceki ve yeni paketi birlikte verilmeli.")
    result=verify(args.once,args.sonra,args.sinirli,args.sinirli_once)
    if args.render:
        args.render.mkdir()
        for role in ("kisi-20","kisi-25"):
            for tag,folder in (("once",args.once),("sonra",args.sonra)):
                render(folder,args.render,role,tag)
    print("AURA_LOWER_FACE_NATIVE_OK",json.dumps(result,ensure_ascii=False))


if __name__=="__main__":
    main()
