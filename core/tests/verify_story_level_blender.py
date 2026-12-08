"""Measure physical floor and portal geometry on source .blend and real GLB reimport."""
import hashlib
import json
from pathlib import Path
import math
import sys

import bmesh
import bpy
from mathutils import Vector


def pos(room):
    x,_,z=room["konum"]
    return Vector((x,-z,0.))


def ray(scene,point,direction,distance):
    depsgraph=bpy.context.evaluated_depsgraph_get()
    hit,actual,_,_,obj,_=scene.ray_cast(depsgraph,point,direction,distance=distance)
    return (actual,obj.original) if hit else (None,None)


def topology(obj):
    m=bmesh.new()
    try:
        m.from_mesh(obj.data)
        assert len(m.verts)==8 and len(m.faces)==6 and all(e.is_manifold for e in m.edges)
        assert m.calc_volume(signed=True)>0
    finally:
        m.free()


def check(index, source):
    scene=bpy.context.scene
    geom={o["aura_level_part"]:o for o in scene.objects if "aura_level_part" in o}
    assert len(geom)==index["parca_sayisi"]
    for obj in geom.values():
        assert obj.type=="MESH" and len(obj.data.materials)==1
        if source:topology(obj)
    by_id={r["id"]:r for r in index["odalar"]}
    rooms=0
    for room in by_id.values():
        for offset in [(0,0),(.7,-.9),(-.8,1.1),(1.6,1.6)]:
            p=pos(room)+Vector((*offset,.4))
            seen,obj=ray(scene,p,Vector((0,0,-1)),1.)
            assert seen is not None and abs(seen.z)<1e-6 and obj.get("aura_level_part")=="zemin-"+room["id"]
        rooms+=1
    links=set()
    apertures=[]
    for door in index["gecitler"]:
        p,q=pos(by_id[door["a"]]),pos(by_id[door["b"]])
        direction=(q-p).normalized()
        flank=Vector((-direction.y,direction.x,0))
        mid=(q+p)*.5
        half=door["genislik_cm"]/200
        contacts=[]
        for side in (-1,1):
            # Ray from the center of the true aperture towards its left/right
            # walls, obtaining actual edge-to-edge surface distance.
            edge,wall=ray(scene,mid+Vector((0,0,1.2)),flank*side,2.1)
            assert edge is not None and wall["aura_level_kind"]=="duvar"
            contact=(edge-mid-Vector((0,0,1.2))).length
            assert abs(contact-half)<.00015,(door,contact,half)
            contacts.append(contact)
            for height,offset in ((.28,.91),(1.25,0),(2.08,.82)):
                point=mid+Vector((0,0,height))+flank*side*half*offset
                hit,_=ray(scene,point-direction*.35,direction,.70)
                assert hit is None,(door,height,side,offset)
        head,wall=ray(scene,mid+Vector((0,0,1.45)),Vector((0,0,1)),2.)
        assert head is not None and abs(head.z-index["gecit_yuksekligi"])<.00015 and wall["aura_level_kind"]=="duvar"
        apertures.append(round(sum(contacts)*100,2))
        links.add(frozenset((door["a"],door["b"])))
    sealed=0
    for a in by_id.values():
        for b in by_id.values():
            if a["id"]>=b["id"] or abs((pos(a)-pos(b)).length-4)>1e-5 or frozenset((a["id"],b["id"])) in links:
                continue
            p,q=pos(a),pos(b)
            axis=(q-p).normalized()
            point=(p+q)*.5+Vector((0,0,1.2))
            seen,wall=ray(scene,point-axis*.35,axis,.70)
            assert seen is not None and wall["aura_level_collision"] and wall["aura_level_kind"]=="duvar"
            sealed+=1
    assert all(math.isfinite(x) for x in apertures)
    return rooms,sealed,apertures


def render(root,path):
    bpy.ops.wm.open_mainfile(filepath=str(root/"oyku-mekani.blend"),use_scripts=False)
    scene=bpy.context.scene
    scene.render.filepath=str(path)
    bpy.ops.render.render(write_still=True)


if __name__=="__main__":
    root,*options=map(Path,sys.argv[sys.argv.index("--")+1:])
    index=json.loads((root/"mekan.json").read_bytes())
    raw=(root/"oyku-mekani.glb").read_bytes()
    assert hashlib.sha256(raw).hexdigest()==index["glb_sha256"]
    bpy.ops.wm.open_mainfile(filepath=str(root/"oyku-mekani.blend"),use_scripts=False)
    native=check(index,source=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(root/"oyku-mekani.glb"))
    bpy.context.view_layer.update()
    portable=check(index,source=False)
    assert native==portable
    rooms,sealed,apertures=portable
    print(f"PASS Blender/GLB: {rooms} walking floors, {sealed} closed common walls, exact clear door widths {apertures} cm.")
    if options:render(root,options[0])
