"""Exact approved original appearances, geometry and morph reimport evidence."""
import collections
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
sys.path.insert(0,str(Path(__file__).resolve().parent))
from story_portrait_plan import FACES, HAIR, linear
from verify_deformable_character_blender import deformed_coordinates

PARTS={"face":1,"hair":1,"neck":1,"eye":2,"lid":4,"brow":2,"iris":2,"iris-edge":2,"pupil":2,
       "eye-glint":2,"lash":2,"ear":2,"concha":2,"helix":2,"tragus":2,
       "lip-upper":1,"lip-lower":1,"lip-seam":1}


def live(obj):
    return obj.data.shape_keys.key_blocks


def digest(bytes_):
    return hashlib.sha256(bytes_).hexdigest()


def deviation(a,b):
    return max((x-y).length for x,y in zip(a,b,strict=True))


def span(points,d):
    return max(x[d] for x in points)-min(x[d] for x in points)


def no_open_edges(obj):
    bm=bmesh.new()
    try:
        bm.from_mesh(obj.data)
        assert all(e.is_manifold for e in bm.edges),obj.name
        assert bm.calc_volume(signed=True)>1e-10,obj.name
    finally:
        bm.free()


def check(spec,sha,source):
    scene=bpy.context.scene
    rig=next(r for r in scene.objects if r.type=="ARMATURE" and r.get("aura_story_id")==spec["karakter"])
    assert rig["aura_portrait_topology"]=="fitted-face-2" and rig["aura_authored_portrait_sha256"]==sha
    assert rig["aura_portrait_profile"]==FACES[spec["yuz"]] and rig["aura_authored_portrait_brow"]==spec["kas"]
    parts=collections.defaultdict(list)
    for obj in scene.objects:
        if obj.get("aura_portrait_part"):parts[obj["aura_portrait_part"]].append(obj)
    assert {kind:len(items) for kind,items in parts.items()}==PARTS
    assert parts["hair"][0]["aura_hair_style"]==HAIR[spec["sac"]]
    for obj,pigment in [(parts["hair"][0],spec["sac_rengi"]),*((o,spec["iris_rengi"]) for o in parts["iris"])]:
        found=tuple(obj.data.materials[0].node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value)
        assert max(abs(a-b) for a,b in zip(found,linear(pigment),strict=True))<2e-6
    for part,items in parts.items():
        for item in items:
            assert any(m.type=="ARMATURE" and m.object==rig for m in item.modifiers),item.name
            names={g.index:g.name for g in item.vertex_groups}
            rows=[{names[g.group]:g.weight for g in v.groups} for v in item.data.vertices]
            assert all(math.isclose(sum(row.values()),1,abs_tol=1e-5) for row in rows),item.name
            if part=="neck":
                assert any({"govde","boyun"}<=row.keys() for row in rows)
                assert any({"boyun","bas"}<=row.keys() for row in rows)
            else:assert all(set(row)=={"bas"} for row in rows)
            if source:no_open_edges(item)
            if item.data.shape_keys:
                for layer in live(item)[1:]:layer.value=0.
    bpy.context.view_layer.update()
    side_part=lambda kind,side:next(obj for obj in parts[kind] if obj["aura_face_side"]==side)
    left=side_part("eye","L");right=side_part("eye","R")
    lip=parts["lip-upper"][0];brow=side_part("brow","L")
    for side in "LR":
        white=deformed_coordinates(side_part("eye",side))
        iris=deformed_coordinates(side_part("iris",side))
        pupil=deformed_coordinates(side_part("pupil",side))
        assert span(iris,0)>1.45*span(pupil,0) and span(white,0)>2*span(iris,0)
        assert min(p.z for p in deformed_coordinates(side_part("brow",side)))>max(p.z for p in iris)
        assert span(deformed_coordinates(side_part("helix",side)),2)>1.02*span(deformed_coordinates(side_part("concha",side)),2)
    opened=deformed_coordinates(left);steadied=deformed_coordinates(right)
    mouth=deformed_coordinates(lip);eyebrow=deformed_coordinates(brow)
    for name in ("eye","lid","iris","iris-edge","pupil","eye-glint","lash"):
        for obj in parts[name]:
            if obj["aura_face_side"]=="L":live(obj)["Göz kapama"].value=1.
    for name in ("face","lip-upper","lip-lower","lip-seam"):
        live(parts[name][0])["Gülümseme"].value=.80
    live(brow)["Kaş kaldır"].value=1.
    bpy.context.view_layer.update()
    narrowed=deformed_coordinates(left)
    center=(min(p.x for p in opened)+max(p.x for p in opened))*.5
    pupil_slice=[i for i,p in enumerate(opened) if abs(p.x-center)<.13*span(opened,0)]
    closure=1.-span([narrowed[i] for i in pupil_slice],2)/span([opened[i] for i in pupil_slice],2)
    smile=deviation(mouth,deformed_coordinates(lip));lift=deviation(eyebrow,deformed_coordinates(brow))
    assert closure>.69 and smile>.005 and lift>.006,(spec["karakter"],closure,smile,lift)
    assert deviation(steadied,deformed_coordinates(right))<1e-6
    return closure,smile,lift


def inspect_glb(raw, shapes):
    size=struct.unpack_from("<I",raw,12)[0]
    doc=json.loads(raw[20:20+size]);binary=raw[28+size:]
    assert not doc.get("images") and all("uri" not in b for b in doc["buffers"])
    for kind in shapes:
        part=next(n for n in doc["nodes"] if n.get("extras",{}).get("aura_portrait_part")==kind)
        accessor=doc["accessors"][doc["meshes"][part["mesh"]]["primitives"][0]["attributes"]["POSITION"]]
        view=doc["bufferViews"][accessor["bufferView"]]
        at=view.get("byteOffset",0)+accessor.get("byteOffset",0)
        shapes[kind].add(digest(binary[at:at+accessor["count"]*12]))


def portrait_tiles(source,out,slug):
    out.mkdir(exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene;scene.render.fps=24
    bpy.ops.import_scene.gltf(filepath=str(source))
    rig=next(o for o in scene.objects if o.type=="ARMATURE" and o.get("aura_story_id")==slug)
    rig.animation_data.use_nla=False
    rig.animation_data.action=None
    scene.frame_set(0)
    h=rig.data.bones["bas"].head_local.z/.88
    center=Vector((0,-.013*h,.917*h))
    eye=center+Vector((.32,-4.5,.20))
    bpy.ops.object.camera_add(location=eye)
    cam=bpy.context.object
    cam.rotation_euler=(center-eye).to_track_quat("-Z","Y").to_euler()
    cam.data.type="ORTHO";cam.data.ortho_scale=.295*h
    scene.camera=cam
    for xyz,power,rgb in [((1,-3,3),470,(1,.90,.76)),((-2,-1,1.7),280,(.71,.86,1)),((0,2,2.4),380,(.76,1,.95))]:
        bpy.ops.object.light_add(type="AREA",location=xyz)
        lamp=bpy.context.object
        lamp.data.energy=power;lamp.data.color=rgb;lamp.data.size=2.6
        lamp.rotation_euler=(center-lamp.location).to_track_quat("-Z","Y").to_euler()
    world=bpy.data.worlds.new("Portre inceleme fonu");world.use_nodes=True
    world.node_tree.nodes["Background"].inputs[0].default_value=(.028,.051,.068,1)
    scene.world=world
    scene.render.engine="CYCLES";scene.cycles.samples=24;scene.cycles.use_denoising=False
    scene.render.resolution_x=400;scene.render.resolution_y=480;scene.render.resolution_percentage=100
    scene.render.image_settings.file_format="PNG"
    for label in ["notr","mimik"]:
        if label=="mimik":
            for obj in scene.objects:
                if obj.type!="MESH" or not obj.data.shape_keys:continue
                q=live(obj)
                if "Gülümseme" in q:q["Gülümseme"].value=.87
                if obj.get("aura_face_side")=="L":
                    if "Kaş kaldır" in q:q["Kaş kaldır"].value=.78
                    if "Göz kapama" in q:q["Göz kapama"].value=1.
        scene.render.filepath=str(out/(slug+"-"+label+".png"))
        bpy.ops.render.render(write_still=True)


if __name__=="__main__":
    bundle,plan_path,*output=map(Path,sys.argv[sys.argv.index("--")+1:])
    plan=plan_path.read_bytes();sha=digest(plan)
    by_id={row["karakter"]:row for row in json.loads(plan)["portreler"]}
    meta=json.loads((bundle/"manifest.json").read_bytes())
    pieces={"face":set(),"hair":set(),"iris":set(),"brow":set()}
    paths={}
    for info in meta["characters"]:
        slug=info["id"];spec=by_id[slug]
        assert info["local_portrait_plan"]=={"sha256":sha,"plan":spec}
        for source,ext in [(True,"blend"),(False,"glb")]:
            path=bundle/info["files"][ext]["file"];raw=path.read_bytes()
            assert digest(raw)==info["files"][ext]["sha256"]
            if source:bpy.ops.wm.open_mainfile(filepath=str(path),use_scripts=False)
            else:
                paths[slug]=path
                inspect_glb(raw,pieces)
                bpy.ops.wm.read_factory_settings(use_empty=True)
                bpy.ops.import_scene.gltf(filepath=str(path))
            closure,smile,brow=check(spec,sha,source)
            print(f"PASS {slug} {ext}: {100*closure:.1f}% aperture closure, {1000*smile:.2f} mm smile, {1000*brow:.2f} mm brow.")
    assert all(len(unique)==len(by_id) for unique in pieces.values()),pieces
    if output:
        for slug in ("duru","koral","ipek"):portrait_tiles(paths[slug],output[0],slug)
