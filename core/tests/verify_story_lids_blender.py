"""Measure actual native and reimported eyelid openings and unchanged iris/other eye."""
import json
from pathlib import Path
import sys

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
sys.path.insert(0,str(Path(__file__).resolve().parent))
from story_character_lids import LID_PROFILE,LID_TARGETS
from verify_story_iris_blender import capture,height



def bvh(obj):
    evaluated=obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh=evaluated.to_mesh()
    try:
        return BVHTree.FromPolygons(
            [evaluated.matrix_world @ vertex.co for vertex in mesh.vertices],
            [tuple(poly.vertices) for poly in mesh.polygons],
        )
    finally:
        evaluated.to_mesh_clear()


def optical_islands(surfaces, covers):
    """Sample frontal rays through actual skinned meshes, not only target extrema."""
    optics, blockers=[bvh(o) for o in surfaces],[bvh(o) for o in covers]
    vertices=[v for obj in surfaces for v in capture(obj)]
    xmin,xmax=min(v.x for v in vertices),max(v.x for v in vertices)
    zmin,zmax=min(v.z for v in vertices),max(v.z for v in vertices)
    direction=Vector((0.,1.,0.))
    near=min(v.y for v in vertices)-.2
    visible=set()
    for x in range(81):
        for z in range(81):
            origin=Vector((xmin+(xmax-xmin)*x/80,near,zmin+(zmax-zmin)*z/80))
            def depth(trees):
                values=(tree.ray_cast(origin,direction)[3] for tree in trees)
                return min((v for v in values if v is not None),default=float("inf"))
            if depth(optics)+.000001<depth(blockers):
                visible.add((x,z))
    sizes=[]
    while visible:
        queue=[visible.pop()]
        size=1
        while queue:
            x,z=queue.pop()
            for neighbor in ((x-1,z),(x+1,z),(x,z-1),(x,z+1)):
                if neighbor in visible:
                    visible.remove(neighbor)
                    queue.append(neighbor)
                    size+=1
        sizes.append(size)
    return sorted(sizes,reverse=True)


def inspect_optics(scene,side,parts):
    ocular={"iris","iris-edge","pupil","eye-glint"}
    pigment=[o for o in scene.objects if o.type=="MESH" and o.get("aura_face_side")==side
             and o.get("aura_portrait_part") in ocular]
    head=[o for o in scene.objects if o.type=="MESH" and o.get("aura_portrait_part")=="face"]
    primary=[o for key,o in parts.items() if key[0]==side]
    opposite=[o for key,o in parts.items() if key[0]!=side]
    gazes=("Bakış sol","Bakış sağ") if all(o.get("aura_eye_gaze") for o in pigment) else (None,)
    for obj in primary:
        obj.data.shape_keys.key_blocks["Göz kısma"].value=1.
    for obj in opposite:
        obj.data.shape_keys.key_blocks["Gözü geniş açma"].value=.56
    for gaze in gazes:
        if gaze:
            for obj in pigment:
                for key in gazes:obj.data.shape_keys.key_blocks[key].value=float(key==gaze)
        bpy.context.view_layer.update()
        islands=optical_islands(pigment,primary+head)
        # Allow isolated threshold pixels at triangle edges; a visible
        # detached patch while squinting was 39–53 samples before the fix.
        assert islands and islands[0]>125 and sum(islands[1:])<=6,(side,gaze,islands)
    for obj in primary+opposite:
        keys=obj.data.shape_keys.key_blocks
        for key in LID_TARGETS:keys[key].value=0.
    if len(gazes)==2:
        for obj in pigment:
            for key in gazes:obj.data.shape_keys.key_blocks[key].value=0.
    bpy.context.view_layer.update()


def measure(actor):
    scene=bpy.context.scene
    rig=next(r for r in scene.objects if r.type=="ARMATURE" and r.get("aura_story_id")==actor)
    assert rig["aura_lid_expression"]==LID_PROFILE
    rig.animation_data.use_nla=False
    rig.animation_data.action=None
    scene.frame_set(1)
    parts={(o.get("aura_face_side"),o.get("aura_lid_role")):o for o in scene.objects
           if o.type=="MESH" and o.get("aura_lid_expression")==LID_PROFILE}
    assert set(parts)=={(s,p) for s in "LR" for p in ("upper","lower","sclera","lash")}
    fixed=[o for o in scene.objects if o.type=="MESH" and o.get("aura_portrait_part") in {"face","brow","iris","pupil"}]
    original={o:capture(o) for o in [*parts.values(),*fixed]}
    result={}
    for side in "LR":
        active=[o for k,o in parts.items() if k[0]==side]
        other=[o for k,o in parts.items() if k[0]!=side]
        sclera=parts[side,"sclera"]
        xs=[v.x for v in original[sclera]]
        center=(max(xs)+min(xs))*.5
        width=(max(xs)-min(xs))*.5
        def aperture(points):
            return height([v for v in points if abs(v.x-center)<.17*width])
        neutral=aperture(original[sclera])
        for i,name in enumerate(LID_TARGETS):
            for obj in active:
                assert any(m.type=="ARMATURE" and m.object==rig for m in obj.modifiers)
                keys=obj.data.shape_keys.key_blocks
                assert list(k.name for k in keys)[1:]==["Göz kapama",*LID_TARGETS]
                keys[name].value=1.
            bpy.context.view_layer.update()
            opening=aperture(capture(sclera))
            print("HEIGHT",actor,side,name,opening,neutral,opening/neutral,flush=True)
            assert opening/neutral<.60 if i==0 else opening/neutral>1.36
            deltas=[]
            for role in ("upper","lower","lash"):
                obj=parts[side,role]
                values=[a.z-b.z for a,b in zip(capture(obj),original[obj],strict=True)]
                movement=1. if (role=="lower")==(i==0) else -1.
                assert max(movement*v for v in values)>.0017
                deltas.append(max(movement*v for v in values))
            assert abs(deltas[0]-deltas[2])<.0002
            for obj in [*other,*fixed]:
                assert max((a-b).length for a,b in zip(capture(obj),original[obj],strict=True))<.000003
            result[side,name]=opening
            for obj in active:obj.data.shape_keys.key_blocks[name].value=0.
            bpy.context.view_layer.update()
        for obj in active:obj.data.shape_keys.key_blocks["Göz kapama"].value=1.
        bpy.context.view_layer.update()
        assert aperture(capture(sclera))/neutral<.32
        for obj in active:obj.data.shape_keys.key_blocks["Göz kapama"].value=0.
        bpy.context.view_layer.update()
    for side in "LR":inspect_optics(scene,side,parts)
    return result


if __name__=="__main__":
    folder=Path(sys.argv[sys.argv.index("--")+1])
    manifest=json.loads((folder/"manifest.json").read_bytes())
    selection=[row["id"] for row in manifest["characters"] if row.get("local_lid_expression")==LID_PROFILE]
    assert set(selection)=={"ipek","jale"}
    for actor in selection:
        stem=folder/("karakter-"+actor)
        bpy.ops.wm.open_mainfile(filepath=str(stem.with_suffix(".blend")),use_scripts=False)
        authored=measure(actor)
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(stem.with_suffix(".glb")))
        portable=measure(actor)
        assert all(abs(authored[key]-portable[key])<.000003 for key in authored)
        print("AURA_LIDS_OK",actor,{k:round(v*1000,3) for k,v in portable.items()})
