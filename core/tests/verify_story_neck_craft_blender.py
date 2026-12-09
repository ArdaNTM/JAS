"""Independent reopen of actual native actor files; not just authoring metadata."""
import argparse
import json
from pathlib import Path
import struct
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

HERE=Path(__file__).parent
sys.path[:0]=[str(HERE),str(HERE.parent/"scripts")]
from character_neck_craft import LAYER, MAX_OFFSET, PROFILE, TAG
from story_character_face_craft import embedded_colors, inspect_neck_craft
from story_dialogue_glb import chunks
from verify_story_lip_craft_blender import checked_file,digest,manifest,open_blend,require
from verify_story_oral_craft_blender import ear_topology

HELD={"kisi-1","kisi-11","kisi-25"}
PARTS={"face","hair","hair-lock","iris","iris-edge","pupil","eye","eye-glint","lash","lid","brow",
       "lip-upper","lip-lower","lip-seam"}


def neck(scene):
    meshes=[obj for obj in scene.objects if obj.type=="MESH" and obj.get("aura_portrait_part")=="neck"]
    require(len(meshes)==1,"Tek düzenlenebilir boyun kaynağı gerekli.")
    return meshes[0]


def capture(item):
    mesh=item.data
    paint=mesh.color_attributes.get(LAYER)
    return {
        "coords":tuple(tuple(v.co) for v in mesh.vertices),
        "faces":tuple(tuple(p.vertices) for p in mesh.polygons),
        "groups":tuple(group.name for group in item.vertex_groups),
        "weights":tuple(tuple((item.vertex_groups[g.group].name,g.weight) for g in v.groups) for v in mesh.vertices),
        "skin":tuple(mesh.materials[0].diffuse_color),
        "points":tuple(tuple(v.color) for v in paint.data) if paint else (),
        "marker":item.get(TAG),
    }


def flex_probe(mesh):
    # Deliberately move the actual original armature in the reopened actor;
    # all edits are local in-memory and restored without saving.
    rig=next(m.object for m in mesh.modifiers if m.type=="ARMATURE" and m.object)
    bones=[rig.pose.bones[name] for name in ("boyun","bas")]
    saved=[bone.matrix_basis.copy() for bone in bones]

    def snapshot():
        bpy.context.view_layer.update()
        copy=mesh.evaluated_get(bpy.context.evaluated_depsgraph_get())
        return [v.co.copy() for v in copy.data.vertices]

    original=snapshot()
    try:
        bones[0].matrix_basis=saved[0]@Matrix.Rotation(.16,4,"X")
        bones[1].matrix_basis=saved[1]@Matrix.Rotation(-.35,4,"Y")
        moved=snapshot()
    finally:
        for bone,matrix in zip(bones,saved,strict=True):bone.matrix_basis=matrix
    restored=snapshot()
    require(max((a-b).length for a,b in zip(original,restored,strict=True))<2.e-6,
            "Deneme eklem dönüşü gerçek sahne kaynağına sızdı.")
    return [(b-a).length for a,b in zip(original,moved,strict=True)]


def check_native(item,before):
    now=capture(item)
    require(now["marker"]==PROFILE and not before["marker"],"Onaylı boyun yüzeyi eklenmemiş.")
    require(len(now["coords"])==322 and before["faces"]==now["faces"] and len(now["faces"])==352,
            "Boyun orijinal bağlı ve düzenlenebilir topolojisini kaybetti.")
    require(now["weights"]==before["weights"] and now["groups"]==before["groups"] and
            set(now["groups"])=={"bas","govde","boyun"},
            "Baş/gövde/boyun hareket transferinde özgün ağırlık değişti.")
    require(any(m.type=="ARMATURE" and m.object for m in item.modifiers) and not item.data.shape_keys,
            "Boyun bağımsız donmuş model veya ek animasyon kanalı olmamalı.")
    require(sum(len(weights)==3 for weights in now["weights"])>=28,
            "Boğaza özgü kademeli üç kemik bağlantısı bulunamadı.")
    check=bmesh.new()
    try:
        check.from_mesh(item.data)
        require(all(edge.is_manifold for edge in check.edges) and check.calc_volume(signed=True)>1e-6,
                "Boyun kapalı tek hacim olmaktan çıktı.")
    finally:
        check.free()
    height=now["coords"][-1][2]/.868
    left,right,valleys,changed={},{},{},0
    for i,(old,new,rgba) in enumerate(zip(before["coords"],now["coords"],now["points"],strict=True)):
        require(old[0]==new[0] and old[2]==new[2] and rgba[3]==1.,"Boyun X/Z bağlantısı veya opak pigment değişti.")
        dy=(new[1]-old[1])/height
        require(abs(dy)<MAX_OFFSET+.000001,"Yerel kabartma çok yüksek.")
        if i//32 not in range(3,8) or old[1]/height>=-.011:
            require(old==new and rgba==before["skin"],"Baş/gövde birleşimi veya arka cilt değişti.")
        if dy<-.00055 and abs(old[0])/height>.004:
            (left if old[0]<0 else right)[i]=dy
        if dy>.00034:
            valleys[i]=dy
        changed+=old!=new
    require(len(left)>=4 and len(right)>=4 and len(valleys)>=3 and 46<=changed<=77,
            "İki gerçek kas çizgisi ve aradaki oyuklar seçilebilir değil.")
    return {"noktalar":changed,"kas_mm":round(-height*1000.*min(*left.values(),*right.values()),3),
            "girinti_mm":round(height*1000.*max(valleys.values()),3),"kemikler":now["groups"]}


def glb_check(raw,height,where,mutations=False):
    doc,data=chunks(raw)
    nodes=doc["nodes"]
    tagged=[row for row in nodes if row.get("extras",{}).get(TAG)==PROFILE]
    require(len(tagged)==int(where),"GLB yüzey kapsamı onayla eşleşmiyor.")
    inspect_neck_craft(doc,data,nodes,height)
    if not tagged:return 0
    node=tagged[0]
    source=doc["meshes"][node["mesh"]]["primitives"][0]
    color_col=source["attributes"]["COLOR_0"]
    attr=doc["accessors"][color_col]
    colors=embedded_colors(doc,data,color_col,attr["count"])
    if mutations:
        # Keep the tag intact but corrupt the actual bounded payload.
        pos=doc["accessors"][source["attributes"]["POSITION"]]
        view=doc["bufferViews"][pos["bufferView"]]
        damaged=bytearray(data)
        offset=pos.get("byteOffset",0)+view.get("byteOffset",0)
        struct.pack_into("<f",damaged,offset+8,9.0)
        reject(lambda:inspect_neck_craft(doc,damaged,nodes,height))
        saved=node["skin"]
        node["skin"]=44
        reject(lambda:inspect_neck_craft(doc,data,nodes,height))
        node["skin"]=saved
        source["attributes"].pop("COLOR_0")
        reject(lambda:inspect_neck_craft(doc,data,nodes,height))
        source["attributes"]["COLOR_0"]=color_col
        reject(lambda:inspect_neck_craft(doc,data,nodes+[dict(node)],height))
    return len(colors)


def reject(call):
    try:
        call()
    except ValueError:
        return
    raise AssertionError("Taşınabilir boyun sahte veya değiştirilmiş yükü kabul etti.")


def verify(base,edited,limited):
    files=(manifest(base),manifest(edited),manifest(limited))
    require(files[0].keys()==files[1].keys()==files[2].keys() and len(files[0])==25,
            "Aynı kontrol edilmiş 25 oyuncu gerekli.")
    stats={}
    for role,original in files[0].items():
        old_b=checked_file(base,original,"blend")[0]
        new_b=checked_file(edited,files[1][role],"blend")[0]
        limited_b=checked_file(limited,files[2][role],"blend")[0]
        previous=open_blend(old_b).scene
        guard=(digest(previous,PARTS),ear_topology(previous))
        old=capture(neck(previous))
        witness=role in {"kisi-1","kisi-20","kisi-25"}
        reference_flex=flex_probe(neck(previous)) if witness else ()
        height=old["coords"][-1][2]/.868
        candidate=open_blend(new_b).scene
        require(guard==(digest(candidate,PARTS),ear_topology(candidate)),
                "Boyun işi yüz, saç, göz veya ağız vektörlerine dokundu.")
        require(original.get("local_hair_attachment")==files[1][role].get("local_hair_attachment"),
                "Bilinen kaynak saç koruması değişti.")
        stats[role]=check_native(neck(candidate),old)
        if witness:
            rig_flex=flex_probe(neck(candidate))
            maximum=max(rig_flex)
            require(.012<maximum<.10 and max(rig_flex[:32])<.15*maximum
                    and max(abs(a-b) for a,b in zip(reference_flex,rig_flex,strict=True))<.003,
                    "Gerçek baş/boyun dönüşünde temas halkaları veya kas geçişi koptu.")
            stats[role]["canli_egim_mm"]=round(maximum*1000.,2)
        only=open_blend(limited_b).scene
        if role in HELD:
            require(check_native(neck(only),old)=={k:v for k,v in stats[role].items() if k!="canli_egim_mm"},"Sınırlı onay aynı seçilen boyun dokusunu taşımadı.")
        else:
            require(capture(neck(only))==old,"Seçilmemiş karakter boynu değişti.")
        stats[role]["glb_noktalar"]=glb_check(checked_file(edited,files[1][role],"glb")[1],height,True,role=="kisi-25")
        glb_check(checked_file(limited,files[2][role],"glb")[1],height,role in HELD)
    return stats


def raster(folder,out,role,tag):
    assets=manifest(folder)
    scene=open_blend(checked_file(folder,assets[role],"blend")[0]).scene
    item=neck(scene)
    height=item.data.vertices[-1].co.z/.868
    for obj in scene.objects:
        if obj.type=="MESH" and obj.get("aura_portrait_part") not in {"neck","face"}:
            obj.hide_render=True
        if obj.type=="LIGHT":obj.hide_render=True
    center=item.matrix_world@Vector((0.,-.032*height,.814*height))
    world=bpy.data.worlds.new("Boyun · karşılaştırma fonu")
    world.use_nodes=True
    world.node_tree.nodes["Background"].inputs[0].default_value=(.105,.13,.169,1.)
    world.node_tree.nodes["Background"].inputs[1].default_value=.22
    scene.world=world
    for where,power,rgb,size in (
        ((-.38,-.24,.15),32,(1.,.92,.84),.21), ((.49,-.50,.075),13,(.78,.86,1.),.29)):
        bpy.ops.object.light_add(type="AREA",location=center+Vector(where))
        light=bpy.context.object
        light.rotation_euler=(center-light.location).to_track_quat("-Z","Y").to_euler()
        light.data.energy=power
        light.data.size=size
        light.data.color=rgb
    bpy.ops.object.camera_add()
    camera=bpy.context.object;scene.camera=camera
    camera.data.type="ORTHO";camera.data.ortho_scale=.20
    scene.render.engine="CYCLES";scene.cycles.samples=24
    scene.cycles.device="CPU";scene.cycles.use_denoising=False
    scene.render.resolution_x=360;scene.render.resolution_y=272;scene.render.resolution_percentage=100
    scene.render.image_settings.file_format="PNG"
    scene.render.image_settings.color_mode="RGB"
    for label,offset in (("9",(0.,-.70,-.035)),("10",(.36,-.62,-.016))):
        camera.location=center+Vector(offset)
        camera.rotation_euler=(center-camera.location).to_track_quat("-Z","Y").to_euler()
        scene.render.filepath=str(out/f"{role}-{label}-{tag}.png")
        bpy.ops.render.render(write_still=True)


if __name__=="__main__":
    cli=argparse.ArgumentParser()
    for flag in ("once","sonra","sinirli"):
        cli.add_argument("--"+flag,type=Path,required=True)
    cli.add_argument("--render",type=Path)
    opt=cli.parse_args(sys.argv[sys.argv.index("--")+1:])
    report=verify(opt.once,opt.sonra,opt.sinirli)
    if opt.render:
        opt.render.mkdir()
        for role in ("kisi-1","kisi-25"):
            for folder,label in ((opt.once,"once"),(opt.sonra,"sonra")):
                raster(folder,opt.render,role,label)
    print("AURA_NECK_CRAFT_NATIVE_OK: "+json.dumps(report,ensure_ascii=False))
