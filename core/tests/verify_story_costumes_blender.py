"""AURA costume acceptance against editable native Blender and actual GLB reimport."""
from __future__ import annotations

import collections
import hashlib
import json
import math
from pathlib import Path
import struct
import sys

import bpy
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
sys.path.insert(0,str(Path(__file__).resolve().parent))
from character_footwear_blender import BY_WARDROBE
from story_costume_plan import FINISH, linear
from verify_deformable_character_blender import deformed_coordinates

COUNTS={"yalin":0,"cift-dikis":2,"baklava":4}


def close_enough(observed, expected, tolerance=.00003):
    assert max(abs(a-b) for a,b in zip(observed,expected,strict=True))<tolerance,(observed,expected)


def material(surface, color, roughness):
    shader=surface.node_tree.nodes["Principled BSDF"]
    close_enough(shader.inputs["Base Color"].default_value,linear(color))
    assert abs(shader.inputs["Roughness"].default_value-roughness)<.00003
    assert shader.inputs["Metallic"].default_value<.00003


def action(rig, label):
    tracks=rig.animation_data.nla_tracks
    found=[item.action for track in tracks if track.name==label for item in track.strips]
    target=found[0] if found else next(item for item in bpy.data.actions if label in item.name)
    rig.animation_data.use_nla=False
    rig.animation_data.action=target
    return tuple(map(round,target.frame_range))


def clip(scene, rig, garment):
    start,end=action(rig,"Bekleme")
    scene.frame_set(start)
    before=deformed_coordinates(garment)
    maximum=0.
    for fraction in [.23,.49,.75]:
        scene.frame_set(round(start+(end-start)*fraction))
        after=deformed_coordinates(garment)
        maximum=max(maximum, max((a-b).length for a,b in zip(before,after,strict=True)))
    assert maximum>.002
    scene.frame_set(start)
    return maximum


def visible_pattern(scene, stitches):
    if not stitches:
        return
    depsgraph=bpy.context.evaluated_depsgraph_get()
    visible=set()
    for stitch in stitches:
        mesh=stitch.evaluated_get(depsgraph)
        preview=mesh.to_mesh()
        try:
            # Raycast through actual deformed meshes toward each pattern edge,
            # from front and two mild side angles. No viewport-image shortcut.
            for poly in preview.polygons:
                point=mesh.matrix_world@poly.center
                if poly.normal.y>-.6:
                    continue
                for azimuth in (0.,-.25,.25):
                    direction=Vector((azimuth,1.,0.)).normalized()
                    hit,_,_,_,target,_=scene.ray_cast(depsgraph,point-direction*.5,direction,distance=.502)
                    if hit and target.original==stitch.original:
                        visible.add(stitch.name)
        finally:
            mesh.to_mesh_clear()
    assert len(visible)>=math.ceil(len(stitches)/2),(len(visible),len(stitches))
    return len(visible)


def check_objects(spec, sha, native):
    scene=bpy.context.scene
    rig=next(obj for obj in scene.objects if obj.type=="ARMATURE" and obj.get("aura_story_id")==spec["karakter"])
    assert rig["aura_authored_costume_sha256"]==sha
    assert {rig["aura_authored_costume_cut"],rig["aura_wardrobe"]}=={spec["kiyafet"]}
    assert rig["aura_authored_costume_finish"]==spec["kumas"] and rig["aura_authored_costume_pattern"]==spec["desen"]
    assert rig["aura_authored_costume_base"]==spec["ana_renk"] and rig["aura_authored_costume_trim"]==spec["ayrinti_rengi"]
    primary=next(obj for obj in scene.objects if obj.get("aura_garment_primary"))
    boots=[obj for obj in scene.objects if obj.get("aura_boot_side") and obj.get("aura_boot_part")=="shaft"]
    assert len(boots)==2
    trousers=[obj for obj in scene.objects if obj.get("aura_trouser_profile")]
    assert len(trousers)==2 and {obj["aura_trouser_profile"] for obj in trousers}=={BY_WARDROBE[spec["kiyafet"]]}
    rough1,rough2=FINISH[spec["kumas"]]
    material(primary.data.materials[0],spec["ana_renk"],rough1)
    stitches=[obj for obj in scene.objects if obj.get("aura_authored_stitch")]
    assert {int(obj["aura_authored_stitch"]) for obj in stitches}==set(range(1,COUNTS[spec["desen"]]+1))
    accents=[obj for obj in scene.objects if obj.type=="MESH" and obj.get("aura_garment") and
             any(mat.name.startswith("Öykü dikişi") for mat in obj.data.materials)]
    assert accents
    for obj in accents:
        material(obj.data.materials[0],spec["ayrinti_rengi"],rough2)
    for obj in [primary,*stitches]:
        assert any(mod.type=="ARMATURE" and mod.object==rig for mod in obj.modifiers)
        assert all(abs(sum(g.weight for g in vertex.groups)-1)<1e-5 for vertex in obj.data.vertices)
        if native:
            edges=collections.Counter(tuple(sorted(e)) for polygon in obj.data.polygons for e in polygon.edge_keys)
            assert all(value==2 for value in edges.values()),obj.name
            assert len(obj.data.vertices)-len(obj.data.edges)+len(obj.data.polygons)==2,obj.name
    return clip(scene,rig,primary), visible_pattern(scene,stitches) or 0


def check_glb(raw, spec):
    size=struct.unpack_from("<I",raw,12)[0]
    doc=json.loads(raw[20:20+size])
    assert not doc.get("images") and all("uri" not in buffer for buffer in doc["buffers"])
    assert len(doc["skins"])==1 and {a["name"] for a in doc["animations"]}=={"Adım","Bekleme","Selamlama"}
    rigged=[node for node in doc["nodes"] if node.get("extras",{}).get("aura_authored_stitch")]
    assert len(rigged)==COUNTS[spec["desen"]]
    assert all("skin" in n for n in rigged)


def render(out, slug, path):
    out.mkdir(exist_ok=True)
    bpy.ops.wm.open_mainfile(filepath=str(path),use_scripts=False)
    scene=bpy.context.scene
    rig=next(obj for obj in scene.objects if obj.type=="ARMATURE")
    start,_=action(rig,"Adım")
    scene.frame_set(start)
    eye=Vector((.35,-4.42,1.52))
    target=Vector((0.,-.04,rig.data.bones["govde"].head_local.z+.13))
    scene.camera.location=eye
    scene.camera.rotation_euler=(target-eye).to_track_quat("-Z","Y").to_euler()
    scene.camera.data.type="ORTHO"
    scene.camera.data.ortho_scale=.88
    scene.cycles.samples=32;scene.cycles.use_denoising=False
    scene.render.resolution_x=420;scene.render.resolution_y=480;scene.render.resolution_percentage=100
    scene.render.filepath=str(out/f"{slug}-kiyafet.png")
    bpy.ops.render.render(write_still=True)


if __name__=="__main__":
    package,plan_file,*options=map(Path,sys.argv[sys.argv.index("--")+1:])
    plan=plan_file.read_bytes()
    approved=hashlib.sha256(plan).hexdigest()
    selections={entry["karakter"]:entry for entry in json.loads(plan)["kiyafetler"]}
    doc=json.loads((package/"manifest.json").read_bytes())
    passed={}
    for row in doc["characters"]:
        if row["id"] not in selections:
            assert "local_costume_plan" not in row
            continue
        spec=selections[row["id"]]
        assert row["local_costume_plan"]=={"sha256":approved,"plan":spec}
        assert row["footwear"]==BY_WARDROBE[spec["kiyafet"]] and row["wardrobe"]==spec["kiyafet"]
        for native,suffix in [(True,"blend"),(False,"glb")]:
            record=row["files"][suffix]
            path=package/record["file"]
            raw=path.read_bytes()
            assert len(raw)==record["bytes"] and hashlib.sha256(raw).hexdigest()==record["sha256"]
            if native:
                bpy.ops.wm.open_mainfile(filepath=str(path),use_scripts=False)
            else:
                check_glb(raw,spec)
                bpy.ops.wm.read_factory_settings(use_empty=True)
                bpy.ops.import_scene.gltf(filepath=str(path))
            movement,stitch_faces=check_objects(spec,approved,native)
            print(f"PASS {row['id']} {suffix}: {spec['kumas']}, {movement:.4f} m animated garment, {stitch_faces} visible stitches.")
        if spec["desen"]!="yalin":
            passed.setdefault(spec["kiyafet"],package/row["files"]["blend"]["file"])
    if options:
        for style,path in passed.items():
            render(options[0],style,path)
