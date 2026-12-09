"""Measure actual geometry on approved .blend and re-imported .glb, not render labels."""
from __future__ import annotations

from collections import Counter
import hashlib
import json
from pathlib import Path
import math
import struct
import sys

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from character_hair_attachment import CONTACT, PRESENT, PROFILE, RING_SECTIONS, TAG
from character_haircraft_blender import LOD_COUNTS
from story_dialogue_glb import chunks

ARTS={"hair","hair-lock"}
UNCHANGED={"face","ear","iris","pupil","lip-seam","neck"}


def asset(package,actor):
    manifest=package/"manifest.json"
    verified=json.loads(manifest.read_bytes())
    row=next(row for row in verified["characters"] if row["id"]==actor)
    files={}
    for ext in ("blend","glb"):
        item=row["files"][ext]
        file=package/item["file"]
        assert file.stat().st_size==item["bytes"]
        assert hashlib.sha256(file.read_bytes()).hexdigest()==item["sha256"]
        files[ext]=file
    return verified["brief_sha256"],row,files


def geometry(obj,world=False):
    mapping=obj.matrix_world if world else None
    positions=[mapping@v.co if world else v.co.copy() for v in obj.data.vertices]
    obj.data.calc_loop_triangles()
    faces=[tuple(row.vertices) for row in obj.data.loop_triangles]
    return positions,faces


def surface(obj,world=False):
    pos,faces=geometry(obj,world)
    return BVHTree.FromPolygons(pos,faces,all_triangles=True)


def signed(tree,q):
    p,n,_,d=tree.find_nearest(q)
    assert p is not None and n is not None and math.isfinite(d)
    return (q-p).dot(n)


def outer_distance_samples(owner,face,positions):
    # The first half contains the actual exposed original outer shell. Probe
    # every native triangle's center and edge mids too; vertices alone missed
    # the long clipped patches in old profile views.
    count=len(positions)//2
    probes=[(q,None) for q in positions[:count]]
    owner.data.calc_loop_triangles()
    for tri in owner.data.loop_triangles:
        ids=tuple(tri.vertices)
        if max(ids)>=count:
            continue
        a,b,c=(positions[i] for i in ids)
        near=[(a+b+c)/3,(a+b)/2,(b+c)/2,(c+a)/2]
        probes.extend((q,ids) for q in near)
    return [signed(face,q) for q,where in probes],count


def check_manifold(obj):
    mesh=bmesh.new()
    try:
        mesh.from_mesh(obj.data)
        assert all(e.is_contiguous and e.is_manifold for e in mesh.edges)
        assert mesh.calc_volume(signed=True)>0
    finally:
        mesh.free()


def depth_counts(points):
    front=sum(1 for distance in points if distance>0.)
    return front,len(points)-front


def native(filepath,recipe,height,*,fitted):
    bpy.ops.wm.open_mainfile(filepath=str(filepath),use_scripts=False)
    members=[o for o in bpy.context.scene.objects if o.type=="MESH"]
    skin=next(o for o in members if o.get("aura_portrait_part")=="face")
    scalp=next(o for o in members if o.get("aura_portrait_part")=="hair")
    assert skin.parent.type=="ARMATURE" and scalp.parent==skin.parent
    rig=skin.parent
    assert rig["aura_haircraft_texture"]==recipe["sac_dokusu"] and rig["aura_haircraft_part"]==recipe["sac_ayrimi"]
    assert rig["aura_haircraft_volume"]==recipe["sac_hacmi"]
    assert (rig.get(TAG)==PROFILE)==fitted and (scalp.get(TAG)==PROFILE)==fitted
    check_manifold(scalp)
    outer=[v.co.copy() for v in scalp.data.vertices]
    face=surface(skin)
    base=surface(scalp)
    skins,outer_count=outer_distance_samples(scalp,face,outer)
    assert len(outer)==2*outer_count and outer_count==480
    thickness=[(a-b).length for a,b in zip(outer[:outer_count],outer[outer_count:],strict=True)]
    assert min(thickness)>.001 and max(thickness)<.020
    strands=[o for o in members if o.get("aura_portrait_part")=="hair-lock"]
    tones={}; rings=Counter(); gaps=[]; s_coverage=[]; canopy=[]; counts=[]
    for o in strands:
        count=int(o["aura_haircraft_count"])
        assert (o.get(TAG)==PROFILE)==fitted
        assert o.parent==rig and o.modifiers["Baş kemiği"].object==rig
        verts=[v.co.copy() for v in o.data.vertices]
        assert all(o.vertex_groups["bas"].weight(i)==1. for i in range(len(verts)))
        structure=(o["aura_haircraft_zone"],o["aura_haircraft_tone"])
        assert structure not in tones
        probes_per_strand=19 if recipe["sac_dokusu"]=="kivircik" else 15
        stride=probes_per_strand*RING_SECTIONS
        assert len(verts)==stride*count
        tones[structure]=(count,len(verts),len(o.data.polygons),
                          o.data.materials[0].name,tuple(o.data.materials[0].diffuse_color))
        check_manifold(o)
        # Native vertex order is eight explicitly authored section points;
        # use fresh signed distance queries, never fit metadata for support.
        for lock in range(count):
            values=verts[lock*stride:(lock+1)*stride]
            counts.append(count)
            for section in range(probes_per_strand):
                p=values[section*RING_SECTIONS:(section+1)*RING_SECTIONS]
                d=[signed(base,q) for q in p]
                if section in (0,probes_per_strand-1):
                    rings["kökleme"]+=1
                    rings["kökü_çıkmış"]+=max(d)>0
                    if fitted:
                        assert max(d)<=-.000075*height
                        assert min(d)>=-.0036*height, (o.name,min(d))
                    continue
                rings["tutam_kesiti"]+=1
                rings["tamamen_havada"]+=min(d)>.00015
                rings["tümü_örtüde"]+=max(d)<-.00015
                gaps.append(min(d))
                visible=[signed(face,q) for q,offset in zip(p,d,strict=True) if offset>.00014*height]
                s_coverage.extend(visible)
                if fitted:
                    assert max(d)>.00021*height and min(d)<-.000076*height
                    assert min(visible)>-.00011*height
                canopy.extend(max(0.,q) for q in d)
    assert len(counts)==LOD_COUNTS[recipe["sac_dokusu"]]
    if fitted:
        assert min(skins)>=-.00015*height,(min(skins),height)
        assert min(s_coverage)>=-.00011*height
        assert rings["tamamen_havada"]==rings["kökü_çıkmış"]==0
        assert sorted(canopy)[int(len(canopy)*.95)]>.0006*height
    invariants={o.name:(tuple(tuple(v.co) for v in o.data.vertices),len(o.data.polygons),
                         tuple(k.name for k in o.data.shape_keys.key_blocks) if o.data.shape_keys else ())
                for o in members if o.get("aura_portrait_part") in UNCHANGED}
    return {
        "tones":tones,"skin":invariants,"scalp":outer,"thickness":thickness,"kapak_mesafeleri":skins[:outer_count],
        "sayim":dict(rings),"baslik_ici":sum(d<0. for d in skins),"en_derin_mm":round(1000*min(skins),3),
        "dis_sacta_bas_gomulu":sum(d<0. for d in s_coverage),
        "en_fazla_tam_bosluk_mm":round(max(0.,1000*max(gaps)),3),
    }


def imported(glb,recipe):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(glb))
    selected=[obj for obj in bpy.context.scene.objects if obj.type=="MESH" and obj.get(TAG)==PROFILE]
    skin=next(o for o in bpy.context.scene.objects if o.get("aura_portrait_part")=="face")
    scalp=[obj for obj in selected if obj.get("aura_portrait_part")=="hair"]
    locks=[obj for obj in selected if obj.get("aura_portrait_part")=="hair-lock"]
    assert len(scalp)==1 and sum(obj["aura_haircraft_count"] for obj in locks)==LOD_COUNTS[recipe["sac_dokusu"]]
    skin_tree=surface(skin,True)
    base=surface(scalp[0],True)
    tests=0
    for obj in locks:
        assert any(mod.type=="ARMATURE" and mod.object.type=="ARMATURE" for mod in obj.modifiers)
        for v in obj.data.vertices:
            if len(v.groups)!=1 or obj.vertex_groups[v.groups[0].group].name!="bas":
                raise AssertionError("GLB saç noktası baş kemiğinden ayrıldı.")
            q=obj.matrix_world@v.co
            if signed(base,q)>.00029:
                assert signed(skin_tree,q)>-.00022
                tests+=1
    assert tests>LOD_COUNTS[recipe["sac_dokusu"]]*29
    return tests


def stable_attributes(document,binary):
    """Compare actual unchanged control actor geometry, not accessor numbers."""
    view_rows=document["bufferViews"]
    entries=document["accessors"]
    result={}
    for obj in document["nodes"]:
        if "mesh" not in obj:
            continue
        mesh=document["meshes"][obj["mesh"]]
        shape=[]
        for primitive in mesh["primitives"]:
            attributes={}
            for name in ("POSITION","NORMAL","JOINTS_0","WEIGHTS_0","COLOR_0"):
                if name not in primitive["attributes"]:
                    continue
                entry=entries[primitive["attributes"][name]]
                view=view_rows[entry["bufferView"]]
                origin=view.get("byteOffset",0)+entry.get("byteOffset",0)
                dimensions={5121:"B",5123:"H",5125:"I",5126:"f"}[entry["componentType"]]
                code="<"+dimensions*int(entry["type"][-1])
                stride=view.get("byteStride",struct.calcsize(code))
                rows=[struct.unpack_from(code,binary,origin+i*stride) for i in range(entry["count"])]
                attributes[name]=sorted(tuple(round(v,5) for v in x) for x in rows)
            shape.append((primitive.get("mode",4),document["materials"][primitive["material"]]["name"],attributes))
        result[obj["name"]]=shape
    return result


def verify(before,after,actor):
    a0,row0,files0=asset(before,actor)
    a1,row1,files1=asset(after,actor)
    same_receipt=row1["local_portrait_plan"]
    assert a0==a1 and row0["local_portrait_plan"]==same_receipt and row0["height"]==row1["height"]
    recipe=same_receipt["plan"]
    old=native(files0["blend"],recipe,row0["height"],fitted=False)
    new=native(files1["blend"],recipe,row1["height"],fitted=True)
    assert old["tones"]==new["tones"] and old["skin"]==new["skin"]
    assert len(old["scalp"])==len(new["scalp"]) and min(new["thickness"])>.001
    outer=len(old["scalp"])//2
    cap_motion=[(a-b).length for a,b in zip(old["scalp"][:outer],new["scalp"][:outer],strict=True)]
    proved_free=[motion for motion,skin_distance in zip(cap_motion,old["kapak_mesafeleri"],strict=True)
                if skin_distance>.003*row1["height"]]
    assert len(proved_free)>100 and sum(x<.001 for x in proved_free)>=.96*len(proved_free)
    if actor=="ipek":
        assert sum(x<.001 for x in cap_motion)>400
    assert sum(x>.003 for x in cap_motion)>10 and max(cap_motion)<.017*row1["height"]
    # Only the approved detailed face receives the actual fitted geometry.
    control_actor=next(row["id"] for row in json.loads((before/"manifest.json").read_bytes())["characters"] if row["id"]!=actor)
    exact_before, raw_before=chunks((before/f"karakter-{control_actor}.glb").read_bytes())
    exact_after, raw_after=chunks((after/f"karakter-{control_actor}.glb").read_bytes())
    assert not any(TAG in x.get("extras",{}) for x in exact_after["nodes"])
    assert exact_before["materials"]==exact_after["materials"]
    assert stable_attributes(exact_before,raw_before)==stable_attributes(exact_after,raw_after)
    imported_visible=imported(files1["glb"],recipe)
    print("AURA_HAIR_ATTACHMENT_SOLID_OK",json.dumps({
        "karakter":actor,"eski":{k:v for k,v in old.items() if k not in ("tones","skin","scalp","thickness","kapak_mesafeleri")},
        "yeni":{k:v for k,v in new.items() if k not in ("tones","skin","scalp","thickness","kapak_mesafeleri")},
        "kapakta_1mm_alti":sum(x<.001 for x in cap_motion),
        "en_buyuk_kapak_duzeltmesi_mm":round(max(cap_motion)*1000,3),
        "yeniden_acilan_glb_disteki_sac_noktasi":imported_visible,
    },ensure_ascii=False))


if __name__=="__main__":
    before,after,actor=sys.argv[sys.argv.index("--")+1:]
    verify(Path(before),Path(after),actor)
