"""Reopen the authored character; prove true editable lip roll and stable other work."""
from __future__ import annotations

import argparse
import hashlib
import json
import math
from pathlib import Path
import struct
import sys

import bmesh
import bpy
from mathutils import Vector

SCRIPTS=Path(__file__).resolve().parents[1]/"scripts"
sys.path.insert(0,str(SCRIPTS))
from character_lip_craft import COLUMNS, LAYER, PROFILE, ROLLS, TAG
from character_oral_craft import LAYER as ORAL_LAYER, PROFILE as ORAL_PROFILE, TAG as ORAL_TAG
from story_dialogue_glb import chunks

PARTS=("lip-upper","lip-lower","lip-seam")
PROTECTED={"face","ear","iris","pupil","neck","hair","hair-lock","left-lid","right-lid","lid","brow"}
WITNESSES=("kisi-3","kisi-6","kisi-18","kisi-20","kisi-25")


def require(ok,message):
    if not ok:
        raise AssertionError(message)


def open_blend(path):
    bpy.ops.wm.open_mainfile(filepath=str(path),use_scripts=False)
    return bpy.context

def open_glb(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    return bpy.context


def part_lookup(scene):
    result={}
    for obj in scene.objects:
        if obj.type!="MESH":
            continue
        part=obj.get("aura_portrait_part")
        if part in PARTS:
            require(part not in result,f"Yinelenen dudak yüzeyi: {part}")
            result[part]=obj
    require(set(result)==set(PARTS),"Üç düzenlenebilir dudak yüzeyi bulunmalı.")
    return result


def scalar(data,*values):
    data.update(struct.pack("<%sf"%len(values),*values))


def digest(scene,parts):
    h=hashlib.sha256()
    for obj in sorted(scene.objects,key=lambda o:o.name):
        if obj.type!="MESH" or obj.get("aura_portrait_part") not in parts:
            continue
        h.update(obj.name.encode()+b"\x00")
        scalar(h,len(obj.data.vertices),len(obj.data.polygons))
        for vertex in obj.data.vertices:
            scalar(h,*vertex.co)
            for bind in vertex.groups:
                scalar(h,bind.group,bind.weight)
        for face in obj.data.polygons:
            scalar(h,face.material_index,*face.vertices)
        for finish in obj.data.materials:
            h.update(finish.name.encode()+b"\x00")
            scalar(h,*finish.diffuse_color)
        for attributes in obj.data.color_attributes:
            h.update(attributes.name.encode()+b"\x00")
            for point in attributes.data:
                scalar(h,*point.color)
        if obj.data.shape_keys:
            for shape in obj.data.shape_keys.key_blocks:
                h.update(shape.name.encode()+b"\x00")
                for point in shape.data:
                    scalar(h,*point.co)
    return h.hexdigest()


def manifest(path):
    doc=json.loads((path/"manifest.json").read_bytes())
    return {row["id"]:row for row in doc["characters"]}


def checked_file(folder,row,kind):
    item=row["files"][kind]
    path=folder/item["file"]
    raw=path.read_bytes()
    require(len(raw)==item["bytes"] and hashlib.sha256(raw).hexdigest()==item["sha256"],
            f"{row['id']}: yerel kaynak paketindeki {kind} değişmiş.")
    return path,raw


def closed(obj):
    m=bmesh.new()
    try:
        m.from_mesh(obj.data)
        require(all(edge.is_manifold for edge in m.edges),"Dudak kabuğu açık kenar içeremez.")
        require(m.calc_volume(signed=True)>1.e-10,"Dudak kabuğunu yönü veya hacmi geçersiz.")
        require(min(face.calc_area() for face in m.faces)>1.e-10,
                "Dudak düzenlenebilirliğini bozan dejenere yüz.")
    finally:
        m.free()


def closeness(a,b,error=.00002):
    return max(abs(x-y) for x,y in zip(a,b,strict=True))<error


def validate_native(scene,height,*,styled):
    by=part_lookup(scene)
    rig=next(r for r in scene.objects if r.type=="ARMATURE" and r.get("aura_story_id"))
    head=next(obj for obj in scene.objects if obj.get("aura_portrait_part")=="face")
    tone=tuple(head.data.materials[0].diffuse_color)
    observed={}
    for part,obj in by.items():
        closed(obj)
        require(any(mod.type=="ARMATURE" and mod.object==rig for mod in obj.modifiers),
                "Ağız bağı gerçek düzenlenebilir baş iskeletine yönelmedi.")
        require(all(abs(sum(g.weight for g in v.groups)-1.)<2e-6 for v in obj.data.vertices),
                "Dudak iskelet ağırlığı kayboldu.")
        key=obj.data.shape_keys.key_blocks
        require("Gülümseme" in key and "Temel" in key,"Düzenlenebilir gülümseme kanalı eksik.")
        require((obj.get(TAG)==PROFILE)==styled,"Dudak geometri kapsamı onayla eşleşmiyor.")
        points=[v.co.copy() for v in obj.data.vertices]
        n=len(points)//2
        expected_columns=COLUMNS if styled else 25
        expected_rows=(2 if part=="lip-seam" else len(ROLLS) if styled else 4)
        oral=part=="lip-seam" and obj.get(ORAL_TAG)==ORAL_PROFILE
        if oral:
            require(styled and obj.get("aura_dialogue_part")==part and len(points)==918
                    and ORAL_LAYER in obj.data.color_attributes,
                    "Onaylı diyalog için ağız içi kası veya malzemesi eksik.")
        else:
            require(n==expected_columns*expected_rows,"Ağ örnekleri iç ve dış bölgelerle eşleşmedi.")
        mid=(expected_columns-1)//2
        width=points[expected_columns-1].x-points[0].x
        rise=key["Gülümseme"].data[0].co.z-points[0].z
        require(.032*height<width<.045*height and .005*height<rise<.007*height,
                "Dudak genişliği veya gülümsemenin köşe hareketi değişti.")
        require(abs(key["Gülümseme"].data[mid].co.z-points[mid].z)<.00001,"Gülümseme ağzın merkezini kaldırdı.")
        if styled and part!="lip-seam":
            channel=obj.data.color_attributes.get(LAYER)
            require(channel and channel.domain=="POINT" and channel.data_type=="FLOAT_COLOR",
                    "Yüzey malzemesi düzenlenebilir doğrusal alan taşımıyor.")
            require(len(channel.data)==len(points),"Pigment ile ağın sayısal bağı yanlış.")
            values=[tuple(v.color) for v in channel.data]
            require(all(closeness(values[(expected_rows-1)*COLUMNS+col],tone) for col in range(COLUMNS)),
                    "Pigment ten sınırına sönümlenmiyor.")
            require(all(closeness(values[row*COLUMNS],tone) and closeness(values[row*COLUMNS+COLUMNS-1],tone)
                        for row in range(expected_rows)),"Köşe rengi gerçek tene bağlanmadı.")
            require(math.dist(values[mid],tone)>.011 and math.dist(values[mid],values[3*COLUMNS+mid])>.010,
                    "Üst/alt dudakta iç-dış pigment farkı görünmüyor.")
            require(all(closeness(values[i],tone) for i in range(n,2*n)),
                    "İç kabuk düzenlenirken arka pigmenti saklanmadı.")
            edge=[abs(points[n-COLUMNS+col].z-points[col].z) for col in range(COLUMNS)]
            style=max(edge[:mid])-edge[mid] if part=="lip-upper" else edge[mid]-edge[mid+8]
            lower=.00086 if part=="lip-upper" else .00045
            require(style>lower*height,"Yaylı üst dudak veya dolgun alt dudak oyulmadı.")
            observed[part]={"katman_noktalari":len(channel.data),"bicim_mm":round(style*1000.,3),
                            "genislik_mm":round(width*1000.,3)}
        elif not styled:
            require(obj.data.color_attributes.get(LAYER) is None,"Onaysız portreye pigment yazıldı.")
    if styled:
        a,b=(by[label].data.vertices for label in PARTS[:2])
        for i in range(COLUMNS):
            require((a[i].co-b[i].co).length<.000003,"Nötr ortak ağız çizgisi ayrıştı.")
        closure=by["lip-seam"].data.vertices
        require(closure[mid].co.z < a[mid].co.z < closure[COLUMNS+mid].co.z,
                "Nötr iç kapama ortak çizgiyi tamamen örtmedi.")
    return observed


def actual_color_attributes(doc,blob,*,styled):
    by={}
    for node in doc["nodes"]:
        extra=node.get("extras",{});part=extra.get("aura_portrait_part")
        if part not in PARTS:
            continue
        require(part not in by,"GLB iki aynı ağız parçası taşıyor.")
        primitive,=doc["meshes"][node["mesh"]]["primitives"]
        oral=part=="lip-seam" and extra.get(ORAL_TAG)==ORAL_PROFILE
        require(not oral or (styled and extra.get("aura_dialogue_part")==part and len(primitive.get("targets",[]))==7),
                "Ağız içi yanlış yetki veya farklı klibe taşındı.")
        require(("COLOR_0" in primitive["attributes"])==(styled and (part!="lip-seam" or oral)),
                "Godot için taşınan standart glTF pigment kanalı uyuşmuyor.")
        require((extra.get(TAG)==PROFILE)==styled,"GLB geometri kapsamı onayla eşleşmiyor.")
        require("JOINTS_0" in primitive["attributes"] and "WEIGHTS_0" in primitive["attributes"],
                "Dudak iskelet dışa aktarımı eksik.")
        require(len(primitive.get("targets",[]))>=1,"Düzenlenebilir gülümseme taşınmadı.")
        if "COLOR_0" in primitive["attributes"]:
            a=doc["accessors"][primitive["attributes"]["COLOR_0"]]
            view=doc["bufferViews"][a["bufferView"]]
            require((918<=a["count"]<=1600) if oral else (2*COLUMNS*len(ROLLS)<=a["count"]<=1200),
                    "Taşınan renk verisi gerçek ağ yerine tek düz renge dönüştü.")
            length=view["byteLength"]; start=view.get("byteOffset",0)+a.get("byteOffset",0)
            require(start+length<=len(blob) and length>3000,"Dışa aktarılmış renk dizisi eksik.")
            by[part]=a["count"]
        else:
            by[part]=0
    require(set(by)==set(PARTS),"Bağımsız GLB'de üç ağız ağı birden gerekli.")
    return by


def render(folder,style,target,out):
    """Fixed local Cycles camera around the mouth for true evidence, no UI/files uploaded."""
    path=folder/f"karakter-{target}.blend"
    scene=open_blend(path).scene
    # Derive a common fixture-independent center from unchanged head pivot.
    rig=next(r for r in scene.objects if r.type=="ARMATURE" and r.get("aura_story_id")==target)
    skull=next(obj for obj in scene.objects if obj.get("aura_portrait_part")=="face")
    height=max(v.co.z for v in skull.data.vertices)/(.922+.076)
    center=rig.matrix_world@Vector((0.,-.061*height,.883*height))
    scene.world=bpy.data.worlds.new("Dudak karşılaştırma fonu")
    scene.world.use_nodes=True
    scene.world.node_tree.nodes["Background"].inputs[0].default_value=(.105,.13,.169,1.)
    scene.world.node_tree.nodes["Background"].inputs[1].default_value=.30
    for where,power,rgb in (
        ((-.29,-.47,.40),55,(1.,.90,.81)),((.45,-.66,.08),29,(.76,.86,1.))):
        bpy.ops.object.light_add(type="AREA",location=center+Vector(where))
        light=bpy.context.object
        light.rotation_euler=(center-light.location).to_track_quat("-Z","Y").to_euler()
        light.data.energy=power
        light.data.size=.37
        light.data.color=rgb
    bpy.ops.object.camera_add()
    camera=bpy.context.object;scene.camera=camera
    camera.data.type="ORTHO";camera.data.ortho_scale=.140
    scene.render.engine="CYCLES";scene.cycles.samples=18
    scene.cycles.device="CPU";scene.cycles.use_denoising=False
    scene.render.resolution_x=380;scene.render.resolution_y=272;scene.render.resolution_percentage=100
    scene.render.image_settings.file_format="PNG"
    scene.render.image_settings.color_mode="RGB"
    for label,offset in (("on",(0.,-.70,.015)),("uc-ceyrek",(.37,-.66,.025))):
        camera.location=center+Vector(offset)
        camera.rotation_euler=(center-camera.location).to_track_quat("-Z","Y").to_euler()
        scene.render.filepath=str(out/f"{target}-{label}-{style}.png")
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
        parser.error("Sınırlı onay karşılaştırması için aynı kapsamın önceki ve yeni paketi birlikte gereklidir.")
    history=manifest(args.once);future=manifest(args.sonra)
    require(history.keys()==future.keys() and len(future)==25,"Gerçek 25 karakter paketinde kapsam değişti.")
    results={} # authoring volumes, colors and unaffected parts are checked independently
    for role,old_row in history.items():
        new_row=future[role]
        old_bytes=checked_file(args.once,old_row,"glb")[1]
        new_file,new_bytes=checked_file(args.sonra,new_row,"glb")
        doc,data=chunks(old_bytes)
        actual_color_attributes(doc,data,styled=False)
        doc,data=chunks(new_bytes)
        exported=actual_color_attributes(doc,data,styled=True)
        old_file=checked_file(args.once,old_row,"blend")[0]
        new_native=checked_file(args.sonra,new_row,"blend")[0]
        old_scene=open_blend(old_file).scene
        guard=digest(old_scene,PROTECTED)
        before_mouth=digest(old_scene,PARTS)
        new_scene=open_blend(new_native).scene
        require(digest(new_scene,PROTECTED)==guard,f"{role}: etkilenen dudak dışına yazıldı.")
        require(digest(new_scene,PARTS)!=before_mouth,f"{role}: eski düz dudak kullanılıyor.")
        face=next(obj for obj in new_scene.objects if obj.get("aura_portrait_part")=="face")
        height=max(v.co.z for v in face.data.vertices)/(.922+.076)
        observed=validate_native(new_scene,height,styled=True)
        if role in WITNESSES:
            parts=part_lookup(open_glb(new_file).scene)
            for part,obj in parts.items():
                require(obj.get(TAG)==PROFILE,"Yeniden açılan GLB ayrıntı işaretini kaybetti.")
                require(len(obj.data.vertices)>=2*COLUMNS*(2 if part=="lip-seam" else len(ROLLS)),
                        "Yeniden açılan GLB bezeme yerine temel ağı açtı.")
                if part!="lip-seam":
                    require(len(obj.data.color_attributes)>=1,"Bağımsız Blender içe aktarma pigmenti kaybetti.")
        results[role]={"portre":observed,"gltf":exported}
    if args.sinirli:
        approved=("kisi-1","kisi-11","kisi-25")
        selected=manifest(args.sinirli)
        selected_history=manifest(args.sinirli_once)
        require(selected.keys()==selected_history.keys()==future.keys(),"Sınırlı onayda gerçek kadro değiştirildi.")
        for role,row in selected.items():
            _,blob=checked_file(args.sinirli,row,"glb")
            doc,data=chunks(blob)
            actual_color_attributes(doc,data,styled=role in approved)
            stage=open_blend(checked_file(args.sinirli,row,"blend")[0]).scene
            face=next(obj for obj in stage.objects if obj.get("aura_portrait_part")=="face")
            validate_native(stage,max(v.co.z for v in face.data.vertices)/(.922+.076),styled=role in approved)
            if role not in approved:
                untouched=digest(stage,PARTS)
                baseline=checked_file(args.sinirli_once,selected_history[role],"blend")[0]
                require(digest(open_blend(baseline).scene,PARTS)==untouched,f"{role}: onaysız geometri değişti.")
    if args.render:
        args.render.mkdir()
        for role in ("kisi-3","kisi-20"):
            for name,folder in (("once",args.once),("sonra",args.sonra)):
                render(folder,name,role,args.render)
    print("AURA_LIP_CRAFT_NATIVE_OK",json.dumps(results,ensure_ascii=False))


if __name__=="__main__":
    main()
