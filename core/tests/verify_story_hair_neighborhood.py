"""Reopen all exact native rows; contact recovery must not move any formerly accepted style."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import struct
import sys

import bpy

SCRIPTS=Path(__file__).resolve().parents[1]/"scripts"
sys.path.insert(0,str(SCRIPTS))
sys.path.insert(0,str(Path(__file__).resolve().parent))
from character_hair_attachment import APPLIED, MAX_SCALP_PUSH, PRESERVED, Surface, visible_overlap
from story_dialogue_glb import chunks
from verify_story_hair_attachment_blender import asset, imported, native, signed, surface
from verify_story_hair_attachment_fallback import inspect_markers

HAIR={"hair","hair-lock"}
PROTECTED={"face","ear","iris","pupil","lip-seam","neck"}


def review_row(package,row):
    role=row["id"]
    _,raw=_read_glb(package,row)
    portable,_=chunks(raw)
    observed=inspect_markers(role,portable["nodes"],lambda n:n.get("extras",{}))
    return observed


def _read_glb(package,row):
    chosen=row["files"]["glb"]
    path=package/chosen["file"]
    blob=path.read_bytes()
    if len(blob)!=chosen["bytes"] or hashlib.sha256(blob).hexdigest()!=chosen["sha256"]:
        raise ValueError(f"{row['id']}: yerel GLB bildirimi değişti.")
    return path,blob


def fingerprint(filepath):
    bpy.ops.wm.open_mainfile(filepath=str(filepath),use_scripts=False)
    objects=sorted([obj for obj in bpy.context.scene.objects if obj.type=="MESH"],key=lambda obj:obj.name)
    codes={}
    for label,chosen in (("sac",HAIR),("yuz",PROTECTED)):
        result=hashlib.sha256()
        for item in objects:
            if item.get("aura_portrait_part") not in chosen:
                continue
            result.update(item.name.encode("utf-8")+b"\x00")
            result.update(item.type.encode("ascii")+b"\x00")
            result.update(struct.pack("<II",len(item.data.vertices),len(item.data.polygons)))
            for vertex in item.data.vertices:
                result.update(struct.pack("<fff",*vertex.co))
                for join in vertex.groups:
                    result.update(struct.pack("<If",join.group,join.weight))
            for face in item.data.polygons:
                result.update(struct.pack("<II",len(face.vertices),face.material_index))
                for index in face.vertices:
                    result.update(struct.pack("<I",index))
            for section in item.data.materials:
                result.update(section.name.encode("utf-8"))
                result.update(struct.pack("<ffff",*section.diffuse_color))
            if item.data.shape_keys:
                for clip in item.data.shape_keys.key_blocks:
                    result.update(clip.name.encode("utf-8"))
                    for row in clip.data:
                        result.update(struct.pack("<fff",*row.co))
        codes[label]=result.hexdigest()
    return codes


def _hard_cap_gap(filepath,height):
    bpy.ops.wm.open_mainfile(filepath=str(filepath),use_scripts=False)
    objects=bpy.context.scene.objects
    scalp=next(obj for obj in objects if obj.get("aura_portrait_part")=="hair")
    face=next(obj for obj in objects if obj.get("aura_portrait_part")=="face")
    points=[p.co for p in scalp.data.vertices]
    head=surface(face)
    distances=[signed(head,q) for q in points[:len(points)//2]]
    farthest=-min(distances)
    return {
        "gerekli_en_az_itme_mm":round(farthest*1000.,3),
        "izinli_itme_mm":round(MAX_SCALP_PUSH*height*1000.,3),
        "ilk_ortude_gomulu_noktalar":sum(d<0 for d in distances),
    }


def observed_folds(filepath,recipe,height):
    bpy.ops.wm.open_mainfile(filepath=str(filepath),use_scripts=False)
    members=bpy.context.scene.objects
    cap=Surface(next(obj.data for obj in members if obj.get("aura_portrait_part")=="hair"))
    face=Surface(next(obj.data for obj in members if obj.get("aura_portrait_part")=="face"))
    total=0
    count=0
    rings=19 if recipe["sac_dokusu"]=="kivircik" else 15
    span=rings*8
    for node in members:
        if node.type!="MESH" or node.get("aura_portrait_part")!="hair-lock":
            continue
        mesh=node.data
        mesh.calc_loop_triangles()
        for i in range(node["aura_haircraft_count"]):
            offset=i*span
            final=offset+span
            points=[vertex.co.copy() for vertex in mesh.vertices[offset:final]]
            triangles=[tuple(v-offset for v in tri.vertices) for tri in mesh.loop_triangles
                       if all(offset<=v<final for v in tri.vertices)]
            crossed=visible_overlap((points,[]),rings,cap,face,height,triangles=triangles)
            total+=crossed
            count+=bool(crossed)
    return (count,total)



def prove(before,after,unrefined=None):
    first=json.loads((before/"manifest.json").read_bytes())
    second=json.loads((after/"manifest.json").read_bytes())
    assert first["brief_sha256"]==second["brief_sha256"] and first["local_face_craft_review"]==second["local_face_craft_review"]
    rows0=first["characters"]
    rows1=second["characters"]
    assert [row["id"] for row in rows0]==[row["id"] for row in rows1]
    preserved=[]; recovered={}; pending={}
    nominal_rows={} if unrefined is None else {row["id"]:row for row in json.loads((unrefined/"manifest.json").read_bytes())["characters"]}
    for prior,new in zip(rows0,rows1,strict=True):
        role=prior["id"]
        assert prior["local_portrait_plan"]==new["local_portrait_plan"] and prior["height"]==new["height"]
        old_state,new_state=review_row(before,prior),review_row(after,new)
        _,_,archive=asset(before,role)
        _,_,candidate=asset(after,role)
        if old_state==APPLIED:
            assert new_state==APPLIED,role
            assert fingerprint(archive["blend"])==fingerprint(candidate["blend"]),role
            preserved.append(role)
        elif new_state==PRESERVED:
            assert fingerprint(archive["blend"])==fingerprint(candidate["blend"]),role
            pending[role]=_hard_cap_gap(candidate["blend"],new["height"])
        else:
            assert old_state==PRESERVED and new_state==APPLIED
            assert fingerprint(archive["blend"])["yuz"]==fingerprint(candidate["blend"])["yuz"],role
            plan=new["local_portrait_plan"]["plan"]
            old=native(archive["blend"],plan,prior["height"],fitted=False)
            fresh=native(candidate["blend"],plan,new["height"],fitted=True)
            assert old["tones"]==fresh["tones"] and old["skin"]==fresh["skin"],role
            covered=imported(candidate["glb"],plan)
            assert fresh["baslik_ici"]==0 and fresh["dis_sacta_bas_gomulu"]==0,role
            arrived=observed_folds(candidate["blend"],plan,new["height"])
            untrimmed=observed_folds(archive["blend"],plan,prior["height"])
            nominal=None
            if unrefined is not None:
                exact=nominal_rows[role]
                assert review_row(unrefined,exact)==APPLIED
                nominal=observed_folds(asset(unrefined,role)[2]["blend"],plan,new["height"])
            recovered[role]={
                "eski_gorunur_kesisim":untrimmed[1],
                "ilk_yerlesen_gorunur_kesisim":None if nominal is None else nominal[1],
                "yeni_gorunur_kesisim":arrived[1],
                "havada_kesit_eski":old["sayim"].get("tamamen_havada",0),
                "havada_kesit_yeni":fresh["sayim"].get("tamamen_havada",0),
                "havada_kok_eski":old["sayim"].get("kökü_çıkmış",0),
                "havada_kok_yeni":fresh["sayim"].get("kökü_çıkmış",0),
                "glb_dis_nokta":covered,
            }
    assert len(preserved)==20 and recovered and "kisi-6" in recovered
    assert len(preserved)+len(recovered)+len(pending)==25
    assert set(recovered)=={"kisi-3","kisi-6","kisi-8","kisi-18"} and set(pending)=={"kisi-20"}
    assert pending["kisi-20"]["gerekli_en_az_itme_mm"]>pending["kisi-20"]["izinli_itme_mm"]
    if unrefined is not None:
        assert sum(row["yeni_gorunur_kesisim"] for row in recovered.values())<sum(
            row["ilk_yerlesen_gorunur_kesisim"] for row in recovered.values())
    print("AURA_HAIR_NEIGHBORHOOD_OK",json.dumps({
        "onceden_ayni_yirmi":preserved,"yeni_yerlesen":recovered,"kaynak_korundu":pending,
    },ensure_ascii=False))


if __name__=="__main__":
    before,after,*nominal=sys.argv[sys.argv.index("--")+1:]
    prove(Path(before),Path(after),Path(nominal[0]) if nominal else None)
