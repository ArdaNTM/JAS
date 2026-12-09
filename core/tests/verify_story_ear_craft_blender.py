"""Independently reopen exact approved before/after Blender, GLB and native edit sources."""
from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path
import struct
import sys

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from character_ear_craft import ANCHORS, PARTS, PROFILE, REGIONS, TAG, LAYER, Profile, landmarks
from character_ear_evidence import inspect_ear_pair
from story_character_face_craft import ATTR, inspect_face_craft
from story_character_gaze import vec3
from story_dialogue_glb import chunks


def exact_hash(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def character_row(package,actor):
    manifest=json.loads((package/"manifest.json").read_bytes())
    rows=[row for row in manifest["characters"] if row["id"]==actor]
    assert len(rows)==1
    selected=rows[0]
    for key in ("blend","glb"):
        item=selected["files"][key]
        path=package/item["file"]
        assert path.stat().st_size==item["bytes"] and exact_hash(path)==item["sha256"]
    return manifest,selected


def mesh_parts():
    return [obj for obj in bpy.context.scene.objects
            if obj.type=="MESH" and obj.get("aura_portrait_part") in PARTS]


def preserved_body():
    protected={"face","neck","eye","lip-seam"}
    return {obj.name:(len(obj.data.vertices),len(obj.data.polygons),
                      sum(v.co.x for v in obj.data.vertices),sum(v.co.z for v in obj.data.vertices),
                      tuple(key.name for key in obj.data.shape_keys.key_blocks) if obj.data.shape_keys else ())
            for obj in bpy.context.scene.objects if obj.type=="MESH" and obj.get("aura_portrait_part") in protected}


def scalp_geometry():
    cap=next(obj for obj in bpy.context.scene.objects if obj.type=="MESH" and obj.get("aura_portrait_part")=="hair")
    tufts={obj.name:(len(obj.data.vertices),len(obj.data.polygons),obj["aura_haircraft_count"])
           for obj in bpy.context.scene.objects if obj.type=="MESH" and obj.get("aura_portrait_part")=="hair-lock"}
    return [v.co.copy() for v in cap.data.vertices],len(cap.data.polygons),cap["aura_hair_style"],tufts


def verify_tuck(before,after,height):
    old,faces,hair_label,tufts=before
    new,end_faces,end_label,end_tufts=after
    assert len(old)==len(new) and faces==end_faces and hair_label==end_label and tufts==end_tufts
    shift=[(a,b) for a,b in zip(old,new,strict=True) if (a-b).length>1e-6]
    assert 20<=len(shift)<=250
    for a,b in shift:
        assert abs(a.x-b.x)<2e-6 and abs(a.y-b.y)<2e-6 and b.z>a.z
        assert abs(a.y/height-.0015)<.043 and abs(a.x/height)>.024
    assert max(b.z-a.z for a,b in shift)>.030
    return len(shift)


def ear_map():
    return {side:[item for item in mesh_parts() if item.get("aura_face_side")==side] for side in ("L","R")}


def check_editable(obj,side,height):
    assert obj[TAG]==PROFILE and obj.get("aura_face_side")==side
    assert len(obj.data.vertices)==578 and len(obj.data.polygons)==612
    assert obj.parent.type=="ARMATURE" and obj.modifiers["Baş kemiği"].object==obj.parent
    assert all(obj.vertex_groups["bas"].weight(i)==1. for i in range(len(obj.data.vertices)))
    assert {group.name for group in obj.vertex_groups}=={"bas",*REGIONS}
    for name in REGIONS:
        slot=obj.vertex_groups[name].index
        assert sum(any(g.group==slot and g.weight>.1 for g in vertex.groups)
                   for vertex in obj.data.vertices)>5
    attr=obj.data.color_attributes.get(LAYER)
    assert attr.domain=="POINT" and attr.data_type=="FLOAT_COLOR" and len(attr.data)==578
    assert len({tuple(round(v,3) for v in q.color) for q in attr.data})>45
    shader=obj.data.materials[0].node_tree.nodes["Principled BSDF"]
    assert abs(shader.inputs["Roughness"].default_value-.67)<1e-5
    assert shader.inputs["Base Color"].links[0].from_node.layer_name==LAYER
    mesh=bmesh.new()
    try:
        mesh.from_mesh(obj.data)
        assert all(edge.is_manifold and edge.is_contiguous for edge in mesh.edges)
        assert mesh.calc_volume(signed=True)>2.5e-6
    finally:
        mesh.free()
    profile=Profile.from_setting(list(obj[ANCHORS]))
    cuts=landmarks(profile,-1 if side=="L" else 1)
    records={name:Vector((x*height,y*height,(z+.922)*height)) for name,(x,y,z) in cuts.items()}
    for marker in records.values():
        assert min((vertex.co-marker).length for vertex in obj.data.vertices)<.000003
    return records


def render_side(obj,path,side):
    scene=bpy.context.scene
    camera=scene.camera
    sign=-1. if side=="L" else 1.
    focus=sum((obj.matrix_world@Vector(p) for p in obj.bound_box),Vector())/8.
    camera.data.type="ORTHO"
    camera.data.ortho_scale=.128
    camera.location=focus+Vector((sign*.44,-.16,.045))
    direction=focus-camera.location
    camera.rotation_euler=direction.to_track_quat("-Z","Y").to_euler()
    # Private artist comparison only, not saved to the original source.
    scene.render.resolution_x=scene.render.resolution_y=480
    scene.cycles.samples=20
    scene.cycles.seed=71
    scene.render.filepath=str(path)
    bpy.ops.render.render(write_still=True)


def validate_glb(path):
    document,data=chunks(path.read_bytes())
    nodes=document["nodes"]
    face=next(node for node in nodes if node.get("extras",{}).get("aura_portrait_part")=="face")
    rig=next(node["extras"] for node in nodes if node.get("extras",{}).get("aura_role")=="character-rig")
    assert inspect_face_craft(document,data,nodes,rig,rig[ATTR])
    i=document["meshes"][face["mesh"]]["primitives"][0]["attributes"]["POSITION"]
    rows=list(vec3(document,data,i,document["accessors"][i]["count"]))
    height=(max(r[1] for r in rows)-min(r[1] for r in rows))/.149
    width=(max(r[0] for r in rows)-min(r[0] for r in rows))/height
    checks=inspect_ear_pair(document,data,nodes,rig,height,width)
    if checks is None:
        return None
    ear=next(node for node in nodes if node.get("extras",{}).get("aura_face_side")=="L"
             and node["extras"].get(TAG)==PROFILE)
    prim=document["meshes"][ear["mesh"]]["primitives"][0]
    for alteration, message in (("position","kabuk konumu"),("tag","kulak"),("index","üçgen"),("skin","baş kemiğini")):
        modified=bytearray(data)
        edited=json.loads(json.dumps(document,ensure_ascii=False))
        if alteration=="tag":
            target=next(n for n in edited["nodes"] if n.get("mesh")==ear["mesh"])
            target["extras"].pop(TAG)
        elif alteration=="position":
            entry=edited["accessors"][prim["attributes"]["POSITION"]]
            view=edited["bufferViews"][entry["bufferView"]]
            start=view.get("byteOffset",0)+entry.get("byteOffset",0)
            x,=struct.unpack_from("<f",modified,start)
            struct.pack_into("<f",modified,start,x+.002)
        elif alteration=="skin":
            entry=edited["accessors"][prim["attributes"]["JOINTS_0"]]
            view=edited["bufferViews"][entry["bufferView"]]
            start=view.get("byteOffset",0)+entry.get("byteOffset",0)
            fmt={5121:"B",5123:"H"}[entry["componentType"]]
            struct.pack_into("<"+fmt,modified,start,0)
        else:
            entry=edited["accessors"][prim["indices"]]
            view=edited["bufferViews"][entry["bufferView"]]
            start=view.get("byteOffset",0)+entry.get("byteOffset",0)
            width_for_kind={5121:1,5123:2,5125:4}[entry["componentType"]]
            modified[start:start+width_for_kind]=modified[start+width_for_kind:start+2*width_for_kind]
        altered_nodes=edited["nodes"]
        altered_rig=next(n["extras"] for n in altered_nodes if n.get("extras",{}).get("aura_role")=="character-rig")
        try:
            inspect_ear_pair(edited,modified,altered_nodes,altered_rig,height,width)
        except ValueError as error:
            assert message in str(error).casefold(),str(error)
        else:
            raise AssertionError(f"Portable validation accepted edited {alteration}.")
    return checks


def verify(before,after,actor,output):
    prior,first=character_row(before,actor)
    current,second=character_row(after,actor)
    assert prior["brief_sha256"]==current["brief_sha256"]
    assert first["height"]==second["height"]
    height=second["height"]
    assert validate_glb(before/first["files"]["glb"]["file"]) is None
    report=validate_glb(after/second["files"]["glb"]["file"])
    assert report and all(r["relief_mm"]>5. for r in report.values())
    bpy.ops.wm.open_mainfile(filepath=str(before/first["files"]["blend"]["file"]),use_scripts=False)
    ears=ear_map()
    for side in ("L","R"):
        assert {obj.get("aura_portrait_part") for obj in ears[side]}==PARTS and len(ears[side])==4
        if output:
            render_side(next(obj for obj in ears[side] if obj.get("aura_portrait_part")=="ear"),
                        output/f"once-{side.lower()}.png",side)
    baseline=preserved_body()
    hair_before=scalp_geometry()
    bpy.ops.wm.open_mainfile(filepath=str(after/second["files"]["blend"]["file"]),use_scripts=False)
    assert baseline==preserved_body()
    displaced=verify_tuck(hair_before,scalp_geometry(),height)
    current_ears=ear_map()
    assert all(len(current_ears[side])==1 for side in ("L","R"))
    for side in ("L","R"):
        mesh=current_ears[side][0]
        markers=check_editable(mesh,side,height)
        # One physical section into the head and another outward from it.
        assert math.dist(markers["canak"],markers["kivrim"])>.01
        assert math.dist(markers["canak"],markers["arka-bag"])>.010
        if output:
            render_side(mesh,output/f"sonra-{side.lower()}.png",side)
    if output:
        left=current_ears["L"][0]
        original=left.data.vertices[0].co.copy()
        left.data.vertices[0].co.x-=.001
        left.data.update()
        copy=output/"duzenlenebilir-ornek.blend"
        bpy.ops.wm.save_as_mainfile(filepath=str(copy),check_existing=False)
        bpy.ops.wm.open_mainfile(filepath=str(copy),use_scripts=False)
        edit=ear_map()["L"][0]
        assert abs(edit.data.vertices[0].co.x-original.x+.001)<1e-6
        assert edit.vertex_groups["bas"].weight(0)==1.
    print("AURA_EAR_ART_OK",actor,json.dumps(report,ensure_ascii=False),"scalp vertices tucked",displaced)


if __name__=="__main__":
    before,after,actor,*preview=sys.argv[sys.argv.index("--")+1:]
    verify(Path(before),Path(after),actor,Path(preview[0]) if preview else None)
