"""Reopen all exact native rows; compare eyelid sculpt, portable morphs and eyes."""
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
from character_lid_craft import BANDS, COLUMNS, LAYER, PROFILE, REGION, TAG
from story_character_face_craft import embedded_colors
from story_dialogue_glb import chunks
from verify_story_lip_craft_blender import checked_file, digest, manifest, open_blend, open_glb, require
from verify_story_lids_blender import measure
from verify_story_oral_craft_blender import ear_topology

GUARDED={"face","ear","iris","iris-edge","pupil","eye","eye-glint","lash","brow","neck","hair","hair-lock",
         "lip-upper","lip-lower","lip-seam"}
PARTS={(side,region) for side in "LR" for region in ("ust","alt")}
EXP=tuple(["Göz kapama","Göz kısma","Gözü geniş açma"])
EXACT_WITNESSES=("kisi-3","kisi-20","kisi-25")


def owned(scene):
    rows={}
    for obj in scene.objects:
        if obj.type!="MESH" or obj.get("aura_portrait_part")!="lid":
            continue
        side=str(obj.get("aura_face_side"))
        region="ust" if obj.name.startswith("Üst ") else "alt" if obj.name.startswith("Alt ") else ""
        key=(side,region)
        require(key in PARTS and key not in rows,"Dört gerçek düzenlenebilir göz kapağı gerekli.")
        rows[key]=obj
    require(set(rows)==PARTS,"Sağ/sol üst ve alt göz kapağı eksik.")
    return rows


def geometry(obj,expected,k,skin):
    side,region=k
    require((obj.get(TAG)==PROFILE and obj.get(REGION)==region)==expected,"Gerçek göz kapağı yetkisi eşleşmedi.")
    mesh=obj.data
    cols=COLUMNS
    rows=len(BANDS) if expected else 4
    n=rows*cols
    require(len(mesh.vertices)==2*n,"Düzenlenebilir göz kapağının gerçek çözünürlüğü değişti.")
    bm=bmesh.new()
    try:
        bm.from_mesh(mesh)
        require(all(edge.is_manifold for edge in bm.edges) and bm.calc_volume(signed=True)>1.e-9,
                "Göz kapağı eğrisi kapalı hacim değil.")
    finally:
        bm.free()
    require(any(m.type=="ARMATURE" and m.object.type=="ARMATURE" for m in obj.modifiers),
            "Göz kapağının gerçek iskelet bağlantısı yok.")
    require(all(abs(sum(g.weight for g in v.groups)-1.)<2e-6 for v in mesh.vertices),
            "Göz açıklığında iskelet ağırlığı bozuldu.")
    points=tuple(v.co.copy() for v in mesh.vertices)
    shapes=mesh.shape_keys.key_blocks
    keys=tuple(k.name for k in shapes)[1:]
    require(keys in (EXP[:1],EXP),"İzinli ifade dışında yeni göz şekli var.")
    boundaries={}
    for key in ("Temel",*keys):
        boundaries[key]=tuple(tuple(shapes[key].data[i].co) for step in (0,n-cols,n,2*n-cols)
                                for i in range(step,step+cols))
    paint=mesh.color_attributes.get(LAYER)
    require((paint is not None)==expected,"Opak düzenlenebilir ten tonu onay kapsamı dışında çıktı.")
    if not expected:
        return points,keys,boundaries
    require(paint.domain=="POINT" and paint.data_type=="FLOAT_COLOR" and len(paint.data)==len(points),
            "Göz kapağı rengi düzenlenebilir ağ üzerinde değil.")
    raw=[tuple(tone.color) for tone in paint.data]
    close=lambda target: max(abs(a-b) for a,b in zip(target,skin,strict=True))<2.e-6
    require(all(close(raw[n-cols+c]) for c in range(cols))
            and all(close(raw[j*cols+i]) for j in range(rows) for i in (0,cols-1)),
            "Yeni ten tonu göz kenarı ya da ten birleşiminden sızıyor.")
    require(all(close(color) for color in raw[n:]),"Arka kabuk aynı tenin bir parçası olmalı.")
    require(len(set(raw[:n]))>=32 and max(v[0] for v in raw)-min(v[0] for v in raw)>.021,
            "Düzenlenebilir iç koyuluk ve yumuşak rim ayrı pigmentler değil.")
    return points,keys,boundaries


def lhs_at(original,column,f):
    samples=(0.,.20,.61,1.)
    for k in range(len(samples)-1):
        a,b=samples[k:k+2]
        if a<=f<=b:
            return original[k*COLUMNS+column].lerp(original[(k+1)*COLUMNS+column],(f-a)/(b-a))
    raise AssertionError("Nominal eski kabuk örneği bulunamadı.")


def diffs(old,new,k):
    rolls=[]; pockets=[]
    for col in range(8,17):
        near=BANDS.index(.27)*COLUMNS+col
        hollow=BANDS.index(.62)*COLUMNS+col
        rolls.append(lhs_at(old,col,.27).y-new[near].y)
        pockets.append(new[hollow].y-lhs_at(old,col,.62).y)
    continuous=any(all(value>.00023 for value in pockets[i:i+3]) for i in range(len(pockets)-2))
    require(min(rolls)>.00063 and continuous and max(pockets)>.00040,
            f"{k}: kabartma={rolls!r} ve oyuk={pockets!r}, gerçek göz kabuğu sınırı.")
    return {"kabartma_mm":round(max(rolls)*1000.,3),"yiva_mm":round(max(pockets)*1000.,3)}


def glb_check(path,approved,expression):
    doc,data=chunks(path.read_bytes())
    seen={}
    for node in doc["nodes"]:
        extra=node.get("extras",{})
        if extra.get("aura_portrait_part")!="lid":
            require(TAG not in extra,f"{path.name}: göz kapağı dışına ten tonu yazıldı.")
            continue
        label=node["name"]
        region="ust" if label.startswith("Üst ") else "alt" if label.startswith("Alt ") else ""
        k=(extra.get("aura_face_side"),region)
        require(k in PARTS and k not in seen and node.get("skin")==0,
                "Gerçek taşınabilir göz yüzeyi farklı bir kafaya ya da çift parçaya bağlandı.")
        mesh=doc["meshes"][node["mesh"]]
        primitive,=mesh["primitives"]
        attrs=primitive["attributes"]
        has=extra.get(TAG)==PROFILE and extra.get(REGION)==region
        require(has==approved and ("COLOR_0" in attrs)==approved,
                "GLB göz kapağı kapsamı onayla veya gerçek renk dizisiyle eşleşmedi.")
        keys=mesh.get("extras",{}).get("targetNames",[])
        require(keys==list(EXP if expression else EXP[:1]),
                "Kırpma/daralma/açılma taşınabilir biçimleri değişti.")
        count=doc["accessors"][attrs["POSITION"]]["count"]
        if approved:
            require(500<=count<=900 and "JOINTS_0" in attrs and "WEIGHTS_0" in attrs,
                    "Taşınabilir göz kapağı yalnızca düz decal olarak dışa aktarıldı.")
            colors=embedded_colors(doc,data,attrs["COLOR_0"],count)
            require(len(set(colors))>=32,"Dışa aktarılan ton tek renk oldu.")
        else:
            require(200<=count<=280,"Klasik göz kapağı için GLB yoğunluğu değişti.")
        seen[k]=count
    require(set(seen)==PARTS,"Bağımsız GLB'de dört gerçek göz kapağı yok.")
    return seen


def discover(stage,k,approved):
    face=next(obj for obj in stage.objects if obj.get("aura_portrait_part")=="face")
    c=(tuple(face.data.materials[0].diffuse_color) if not approved else
       next(tuple(p.color) for p in face.data.color_attributes.active_color.data))
    if approved:
        # The source pigment is taken from the linked native unpainted region
        # rather than the active facial tint material's white GLTF multiplier.
        c=tuple(next(o for o in stage.objects if o.get("aura_portrait_part")=="neck").data.materials[0].diffuse_color)
    return {key:geometry(obj,approved,key,c) for key,obj in owned(stage).items()}


def scope(before,after,limited,limited_before,out):
    old_rows=manifest(before);new_rows=manifest(after)
    before_limited=manifest(limited_before) if limited_before else {}
    subset=manifest(limited) if limited else {}
    require(old_rows.keys()==new_rows.keys() and len(new_rows)==25,"Onaylanan portre kadrosu değişti.")
    if limited:
        require(subset.keys()==before_limited.keys()==old_rows.keys(),"Ayrık yüz onayı farklı kadroya sızdı.")
    results={}
    for role,old in old_rows.items():
        new=new_rows[role]
        require(old["local_hair_attachment"]==new["local_hair_attachment"],"Saç yerleşimi sonucu değişti.")
        old_stage=open_blend(checked_file(before,old,"blend")[0]).scene
        guard=(digest(old_stage,GUARDED-{"ear"}),ear_topology(old_stage))
        original=discover(old_stage,role,False)
        new_b=checked_file(after,new,"blend")[0]
        new_stage=open_blend(new_b).scene
        require((digest(new_stage,GUARDED-{"ear"}),ear_topology(new_stage))==guard,
                f"{role}: onaylanan göz kapağı dışında geometri değişti.")
        actual=discover(new_stage,role,True)
        measures={}
        for key,(old_points,old_keys,old_boundary) in original.items():
            current,new_keys,new_boundary=actual[key]
            require(old_keys==new_keys,"Gerçek göz kapağı biçim düğümleri değişti.")
            require(old_boundary==new_boundary,f"{role} {key}: açılma veya kirpik/ten birleşimi kaydı.")
            measures["-".join(key)]=diffs(old_points,current,key)
        new_g=checked_file(after,new,"glb")[0]
        published=glb_check(new_g,True,"local_lid_expression" in new)
        if role in EXACT_WITNESSES:
            imported=open_glb(new_g).scene
            for key,mesh in owned(imported).items():
                require(mesh.get(TAG)==PROFILE and len(mesh.data.color_attributes)>=1
                        and len(mesh.data.vertices)>=published[key],
                        "Blender ikinci içe aktarması gerçek göz yüzeyini korumadı.")
        if role=="kisi-25":
            poses=[]
            for filepath in (checked_file(before,old,"blend")[0],new_b,new_g):
                stage=open_blend(filepath) if filepath.suffix==".blend" else open_glb(filepath)
                poses.append(measure(role))
            require(all(abs(item[key]-poses[0][key])<.000003 for item in poses[1:] for key in poses[0]),
                    "Sıkılmış/genişletilmiş gerçek göz akı açıklığı değişti.")
        if limited and role not in ("kisi-1","kisi-11","kisi-25"):
            previous=open_blend(checked_file(limited_before,before_limited[role],"blend")[0]).scene
            old_lid=digest(previous,{"lid"})
            observed=open_blend(checked_file(limited,subset[role],"blend")[0]).scene
            require(digest(observed,{"lid"})==old_lid,f"{role}: onaylanmayan göz kapağı değişti.")
            discover(observed,role,False)
            glb_check(checked_file(limited,subset[role],"glb")[0],False,"local_lid_expression" in subset[role])
        results[role]=measures
    return results


def render(folder,out,role,tag,pose):
    scene=open_blend(folder/f"karakter-{role}.blend").scene
    head=owned(scene)
    eye=head["R","ust"]
    face=next(o for o in scene.objects if o.get("aura_portrait_part")=="face")
    h=max(v.co.z for v in face.data.vertices)/.998
    # Hold the exact preexisting opening row's center to get matched cameras.
    center=eye.matrix_world@Vector(tuple(eye.data.vertices[COLUMNS//2].co))
    center.y-=.0010*h
    center.z-=.0038*h
    if pose=="kisma":
        for obj in scene.objects:
            if obj.type=="MESH" and obj.get("aura_face_side")=="R" and obj.get("aura_lid_expression"):
                obj.data.shape_keys.key_blocks["Göz kısma"].value=1.
        bpy.context.view_layer.update()
    world=bpy.data.worlds.new("Sabit göz portre fonu");world.use_nodes=True
    world.node_tree.nodes["Background"].inputs[0].default_value=(.105,.13,.169,1.)
    world.node_tree.nodes["Background"].inputs[1].default_value=.28
    scene.world=world
    for where,power,rgb in (
        ((-.34,-.43,.30),41,(1.,.89,.81)),((.32,-.61,.14),19,(.78,.86,1.))):
        bpy.ops.object.light_add(type="AREA",location=center+Vector(where))
        light=bpy.context.object
        light.rotation_euler=(center-light.location).to_track_quat("-Z","Y").to_euler()
        light.data.energy=power
        light.data.size=.30
        light.data.color=rgb
    bpy.ops.object.camera_add()
    camera=bpy.context.object;scene.camera=camera
    camera.data.type="ORTHO";camera.data.ortho_scale=.100
    scene.render.engine="CYCLES";scene.cycles.samples=20
    scene.cycles.device="CPU";scene.cycles.use_denoising=False
    scene.render.resolution_x=360;scene.render.resolution_y=272;scene.render.resolution_percentage=100
    scene.render.image_settings.file_format="PNG"
    scene.render.image_settings.color_mode="RGB"
    for label,offset in (("on",(0.,-.70,.015)),("ceyrek",(.37,-.66,.025))):
        camera.location=center+Vector(offset)
        camera.rotation_euler=(center-camera.location).to_track_quat("-Z","Y").to_euler()
        scene.render.filepath=str(out/f"{role}-{pose}-{label}-{tag}.png")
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
        parser.error("Sınırlı onay öncesi ve sonrası birlikte gerekli.")
    result=scope(args.once,args.sonra,args.sinirli,args.sinirli_once,args.render)
    if args.render:
        args.render.mkdir()
        for role,pose in (("kisi-20","notr"),("kisi-25","notr"),("kisi-25","kisma")):
            for tag,folder in (("once",args.once),("sonra",args.sonra)):
                render(folder,args.render,role,tag,pose)
    print("AURA_LID_CRAFT_NATIVE_OK",json.dumps(result,ensure_ascii=False))


if __name__=="__main__":
    main()
