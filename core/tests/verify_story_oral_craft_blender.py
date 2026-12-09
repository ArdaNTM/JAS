"""Reopen the authored dialogue with real Blender mesh rays and renders."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE=Path(__file__).resolve().parent
sys.path[:0]=[str(HERE),str(HERE.parent/"scripts")]
from character_oral_craft import LAYER, PROFILE, TAG
from story_dialogue_glb import chunks, validate_dialogue
from verify_story_lip_craft_blender import checked_file, digest, manifest, open_blend, open_glb, part_lookup, require
from verify_story_dialogue_blender import geometry

ACTOR="kisi-25"
BONE_PARTS={"eye","iris","pupil","face","ear","hair","hair-lock","neck","lip-upper","lip-lower","lip-seam"}
BASE=148
CROWNS=8*52
GUM=232
COUNT=918
CODE=("dinlen","a","o","m")


def connected(mesh):
    bm=bmesh.new()
    try:
        bm.from_mesh(mesh)
        require(all(edge.is_manifold for edge in bm.edges),"Ağız içi Blender ağı kapalı kenar değil.")
        bm.verts.ensure_lookup_table()
        visited=set();summary=[]
        for start in bm.verts:
            if start.index in visited:
                continue
            members=[]
            pending=[start]
            visited.add(start.index)
            while pending:
                point=pending.pop()
                members.append(point.index)
                for edge in point.link_edges:
                    next_point=edge.other_vert(point)
                    if next_point.index not in visited:
                        visited.add(next_point.index)
                        pending.append(next_point)
            summary.append((min(members),len(members)))
        require(bm.calc_volume(signed=True)>1.e-13,"Kapalı ağız içi hacmi yönü ters.")
        return sorted(summary)
    finally:
        bm.free()


def ear_topology(scene):
    """BMesh legacy spheres can enumerate equal faces in a different order."""
    canonical=[]
    for item in scene.objects:
        if item.type!="MESH" or item.get("aura_portrait_part")!="ear":
            continue
        def cycle(face):
            corners=tuple(tuple(item.data.vertices[i].co) for i in face.vertices)
            return min(corners[n:]+corners[:n] for n in range(len(corners)))
        points=sorted((tuple(v.co),tuple((w.group,w.weight) for w in v.groups)) for v in item.data.vertices)
        surfaces=sorted((face.material_index,cycle(face)) for face in item.data.polygons)
        palette=sorted((m.name,tuple(m.diffuse_color)) for m in item.data.materials)
        canonical.append((item.name,points,surfaces,palette))
    return sorted(canonical)


def protected(root,changed,legacy,chosen,job):
    old_rows=manifest(root); new_rows=manifest(changed)
    off_rows=manifest(legacy) if legacy else {}
    require(old_rows.keys()==new_rows.keys() and len(new_rows)==25,"Son onaylı 25 portreden birinin yeri değişti.")
    if legacy:
        require(off_rows.keys()==new_rows.keys(),"Ayrık onay gerçek kadroyu değiştirdi.")
    for role,row in new_rows.items():
        old_path=checked_file(root,old_rows[role],"blend")[0]
        new_path=checked_file(changed,row,"blend")[0]
        parts=BONE_PARTS-{"lip-seam"} if role==chosen else BONE_PARTS
        scene=open_blend(old_path).scene
        guard=(digest(scene,parts-{"ear"}),ear_topology(scene))
        old_seam=digest(scene,{"lip-seam"}) if role==chosen else ""
        stage=open_blend(new_path).scene
        scope=part_lookup(stage)["lip-seam"]
        require((digest(stage,parts-{"ear"}),ear_topology(stage))==guard,f"{role}: onaylı tek ağız içi dışında geometri değişti.")
        require((scope.get(TAG)==PROFILE)==(role==chosen),f"{role}: yanlış onay kapsamı.")
        before=checked_file(root,old_rows[role],"glb")[1]
        after=checked_file(changed,row,"glb")[1]
        if role!=chosen:
            # Blender may reorder nonsemantic buffers between independent
            # processes; retain exact native geometry and reject oral tags.
            doc,_=chunks(after)
            require(not any(TAG in n.get("extras",{}) for n in doc["nodes"]),f"{role}: GLB iç ağız etiketi sızdı.")
            continue
        require(digest(stage,{"lip-seam"})!=old_seam,"Onaylı karakter hâlâ eski düz ağız ayırımında.")
        doc,data=chunks(after)
        validate_dialogue(doc,data,job)
        original_doc,_=chunks(before)
        old=find_material_tag(original_doc,False)
        new=find_material_tag(doc,True)
        require(old==148 and COUNT<=new<1600,"Taşınan ağız sayımına iç geometri eklenmedi.")
        if legacy:
            off=checked_file(legacy,off_rows[role],"glb")[1]
            desc,channel=chunks(off)
            validate_dialogue(desc,channel,job)
            require(find_material_tag(desc,False)==100,
                    "Yalnız diyalog onayı, yüz işçiliği olmadan iç malzeme üretti.")


def find_material_tag(doc,approved):
    for node in doc["nodes"]:
        extra=node.get("extras",{})
        if extra.get("aura_dialogue_part")!="lip-seam":
            continue
        primitive,=doc["meshes"][node["mesh"]]["primitives"]
        attrs=primitive["attributes"]
        require((extra.get(TAG)==PROFILE)==approved and ("COLOR_0" in attrs)==approved,
                "GLB ağız içi şekli ve gerçek opak renk alanı eşleşmedi.")
        npoints=doc["accessors"][attrs["POSITION"]]["count"]
        if approved:
            require(doc["accessors"][attrs["COLOR_0"]]["count"]==npoints
                    and len(primitive.get("targets",[]))==7
                    and "JOINTS_0" in attrs and "WEIGHTS_0" in attrs,
                    "Ağız içi gerçek renk/şekil/iskelet bağları eksik.")
        return npoints
    raise AssertionError("GLB iç ağız kanalı eksik.")


def real_mesh(obj):
    evaluation=obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    stage=evaluation.to_mesh()
    try:
        stage.calc_loop_triangles()
        points=[evaluation.matrix_world@p.co for p in stage.vertices]
        faces=[(tuple(t.vertices),t.polygon_index) for t in stage.loop_triangles]
        bvh=BVHTree.FromPolygons(points,[ids for ids,_ in faces],all_triangles=True)
        return bvh,points,faces
    finally:
        evaluation.to_mesh_clear()


def face_rays(scene,objects,height,*,styled,profile_angle=0.):
    direction=Vector((profile_angle,1.,0.)).normalized()
    right=Vector((direction.y,-direction.x,0.))
    face=next(o for o in scene.objects if o.get("aura_portrait_part")=="face")
    fields=[(role,*real_mesh(obj)) for role,obj in (("face",face),*objects.items())]
    by={role:(bvh,points,faces) for role,bvh,points,faces in fields}
    pivot=Vector((0.,-.060*height,.890*height))
    result={"dis":0,"dis-eti":0,"dil":0,"arka":0,"yuz":0,"dudak":0}
    seen_groups=set()
    for row in range(65):
        z=(-.015+.025*row/64)*height
        for col in range(123):
            x=(-.026+.052*col/122)*height
            origin=pivot+right*x+Vector((0.,0.,z))-.55*direction
            hit=None
            for role,(bvh,_,tris) in by.items():
                pos,_,i,distance=bvh.ray_cast(origin,direction,.95)
                if i is not None and (hit is None or distance<hit[0]):
                    hit=distance,role,tris[i][0]
            if hit is None:
                continue
            _,role,tri=hit
            if role=="face":
                result["yuz"]+=1
            elif role!="lip-seam":
                result["dudak"]+=1
            else:
                start=min(tri)
                if not styled or start<BASE:
                    result["arka"]+=1
                elif start<BASE+CROWNS:
                    result["dis"]+=1
                    seen_groups.add((start-BASE)//52)
                elif start<BASE+CROWNS+GUM:
                    result["dis-eti"]+=1
                else:
                    result["dil"]+=1
    result["ayri_dis"]=len(seen_groups)
    return result


def animate(blend,path,job,output,*,styled):
    base=open_blend(blend)
    scene=base.scene
    measurements,parts=geometry(job,True)
    seam=parts["lip-seam"]
    palette=seam.data.color_attributes.get(LAYER)
    require((palette is not None)==styled,"Düzenlenebilir yerel pigmentin gerçek onay kapsamı değişti.")
    if styled:
        require(len(palette.data)==COUNT,"Düzenlenebilir iç renkler ve ağ noktaları eşleşmedi.")
        require(connected(seam.data)==[(0,BASE)]+[(BASE+i*52,52) for i in range(8)]
                +[(BASE+CROWNS,GUM),(BASE+CROWNS+GUM,122)],
                "Sekiz ayrı diş, tek diş eti, dil ve arkadaki ayırım tek tek düzenlenebilmeli.")
    height=max(v.co.z for v in next(o for o in scene.objects if o.get("aura_portrait_part")=="face").data.vertices)/.998
    times={row["agiz"]:row["kare"] for row in reversed(job["kareler"])}
    readings={}
    for pose in CODE:
        scene.frame_set(times[pose])
        readings[pose]={name:face_rays(scene,parts,height,styled=styled,profile_angle=angle)
                        for name,angle in (("on",0.),("ceyrek",.43))}
    if output:
        render(scene,job,output,height,styled)
    scene=open_glb(path).scene
    other,imported_parts=geometry(job,False)
    for group in measurements:
        for role,old in measurements[group].items():
            require(max(abs(a-b) for a,b in zip(old,other[group][role],strict=True))<.00028,
                    "Bağımsız Blender içe aktarması tutarlı ağız ölçüsünü korumadı.")
    imported=imported_parts["lip-seam"]
    if styled:
        require(len(imported.data.color_attributes)>=1 and len(imported.data.vertices)>=COUNT,
                "Gerçek içe aktarılan ağız ağında fiziksel pigment ya da kas ağı eksik.")
    return readings


def render(scene,job,output,height,styled):
    center=Vector((0.,-.062*height,.890*height))
    scene.world=bpy.data.worlds.new("Ağız içi karşılaştırma fonu")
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
    scene.render.engine="CYCLES";scene.cycles.samples=24
    scene.cycles.device="CPU";scene.cycles.use_denoising=False
    scene.render.resolution_x=380;scene.render.resolution_y=272;scene.render.resolution_percentage=100
    scene.render.image_settings.file_format="PNG"
    scene.render.image_settings.color_mode="RGB"
    for label,offset in (("on",(0.,-.70,.015)),("ceyrek",(.37,-.66,.025))):
        camera.location=center+Vector(offset)
        camera.rotation_euler=(center-camera.location).to_track_quat("-Z","Y").to_euler()
        for pose in CODE:
            scene.frame_set(next(r["kare"] for r in job["kareler"] if r["agiz"]==pose))
            scene.render.filepath=str(output/f"{label}-{pose}-{'sonra' if styled else 'once'}.png")
            bpy.ops.render.render(write_still=True)


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--once",type=Path,required=True)
    parser.add_argument("--sonra",type=Path,required=True)
    parser.add_argument("--diyalog",type=Path,required=True)
    parser.add_argument("--ayrik-onay",type=Path)
    parser.add_argument("--render",type=Path)
    args=parser.parse_args(sys.argv[sys.argv.index("--")+1:])
    job=json.loads(args.diyalog.read_bytes())
    role=job["karakter"]
    require(role==ACTOR,"Bu tanık açıkça onaylanmış yerel kurgusal oyuncuyu sınar.")
    protected(args.once,args.sonra,args.ayrik_onay,role,job)
    if args.render:
        args.render.mkdir()
    results={}
    for styled,root in ((False,args.once),(True,args.sonra)):
        row=manifest(root)[role]
        results["sonra" if styled else "once"]=animate(checked_file(root,row,"blend")[0],
                checked_file(root,row,"glb")[0],job,args.render,styled=styled)
    for angle in ("on","ceyrek"):
        for closed in ("dinlen","m"):
            readings=results["sonra"][closed][angle]
            require(readings["dis"]+readings["dis-eti"]+readings["dil"]==0,
                    "Kapalı gerçek dudak arkasından açık renkli iç parça taşıyor.")
        opened=results["sonra"]["a"][angle]
        original=results["once"]["a"][angle]
        require(opened["dis"]>20 and opened["dil"]>4 and opened["ayri_dis"]>=3,
                "Açık gerçek pozda ayrı diş biçimleri ve dil görünür değil.")
        require(opened["arka"]<original["arka"],"Gerçek açılmada eski düz karanlık yüzey hâlâ baskın.")
    print("AURA_ORAL_CRAFT_NATIVE_OK",json.dumps(results,ensure_ascii=False))


if __name__=="__main__":
    main()
