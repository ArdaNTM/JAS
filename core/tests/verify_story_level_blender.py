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
    x,height,z=room["konum"]
    return Vector((x,-z,height))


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
    for key,obj in geom.items():
        assert obj.type=="MESH"
        if obj["aura_level_kind"]=="kaplama":
            profile=index["kaplamalar"][key]
            assert obj.get("aura_level_collision") in (False,0)
            assert obj["aura_floor_room"]==profile["oda"] and obj["aura_floor_style"]==profile["zemin"]
            palette={polygon.material_index for polygon in obj.data.polygons}
            assert len(palette)==sum(count>0 for count in profile["tonlar"])
            assert abs(min(v.co.z for v in obj.data.vertices)-profile["taban"])<1e-5
            assert abs(max(v.co.z for v in obj.data.vertices)-profile["tepe"])<1e-5
            if source:
                b=bmesh.new()
                try:
                    b.from_mesh(obj.data)
                    assert len(b.verts)==profile["adet"]*12 and len(b.faces)==profile["adet"]*10
                    assert all(e.is_manifold for e in b.edges) and b.calc_volume(signed=True)>0
                finally:b.free()
        elif obj["aura_level_kind"]=="kapi-kanat":
            assert obj.get("aura_level_collision") and len(obj.data.materials)==1
            if source:
                editable=bmesh.new()
                try:
                    editable.from_mesh(obj.data)
                    assert len(editable.faces)>6 and all(e.is_manifold for e in editable.edges)
                finally:editable.free()
        elif obj["aura_level_kind"] not in {"esya","armatur"}:
            assert len(obj.data.materials)==1
            if source:topology(obj)
    by_id={r["id"]:r for r in index["odalar"]}
    for key,lock in index.get("kilitler",{}).items():
        plate=geom[key]; signal=geom[lock["isaret"]]
        px,pz,py=lock["konum"]
        assert plate.get("aura_level_kind")=="kilit-panel" and not plate.get("aura_level_collision")
        assert signal.get("aura_level_kind")=="kilit-sinyal" and not signal.get("aura_level_collision")
        assert (plate.location-Vector((px,-py,pz))).length<.00015
        assert .05<(plate.location-signal.location).length<.08
        assert signal.data.materials[0].diffuse_color[0]>signal.data.materials[0].diffuse_color[1]
    leaves=[]
    for key,gate in index.get("kanatlar",{}).items():
        obj=geom[key];leaves.append(obj)
        assert obj.get("aura_gate_toward")==gate["acilis"]
        hx,hz,hy=gate["mentese"]
        assert (obj.location-Vector((hx,-hy,hz))).length<.00015
        px,pz,py=gate["esik"];dx,dz,dy=gate["yon_vektor"]
        midpoint=Vector((px,-py,pz+1.12));axis=Vector((dx,-dy,dz))
        closed,seen=ray(scene,midpoint-axis*.31,axis,.62)
        assert closed is not None and seen==obj
        if source:
            assert obj.animation_data is not None
            scene.frame_set(9)
            assert .12<abs(obj.rotation_euler.z)<1.49
            scene.frame_set(16)
            assert abs(obj.rotation_euler.z-math.radians(gate["yon"]))<.00015
            clear,_=ray(scene,midpoint-axis*.31,axis,.62)
            assert clear is None
            scene.frame_set(1)
    # Openings below are structural jamb tests, separate from the independent
    # closed/open measurements of real gate meshes immediately above.
    for obj in leaves:obj.location.z-=50
    bpy.context.view_layer.update()
    rooms=0
    for room in by_id.values():
        pads=[(0,0)] if index.get("rampalar") else [(0,0),(.0,-.9),(-.8,.0),(1.6,.0)]
        for offset in pads:
            p=pos(room)+Vector((*offset,.4))
            seen,obj=ray(scene,p,Vector((0,0,-1)),1.)
            identity=obj.get("aura_level_part") if obj else ""
            if identity=="kaplama-"+room["id"]:
                assert seen is not None and .00099<=seen.z-pos(room).z<=.00801
                p=pos(room)+Vector((*offset,.0005))
                seen,obj=ray(scene,p,Vector((0,0,-1)),1.)
                identity=obj.get("aura_level_part") if obj else ""
            assert seen is not None and abs(seen.z-pos(room).z)<1e-6 and identity=="zemin-"+room["id"]
        rooms+=1
    for key,ramp in index.get("rampalar",{}).items():
        obj=geom[key]
        assert obj["aura_level_kind"]=="rampa" and obj["aura_level_collision"]
        low=pos(by_id[ramp["alt"]]);high=pos(by_id[ramp["ust"]])
        direction=Vector((high.x-low.x,high.y-low.y,0)).normalized()
        flank=Vector((-direction.y,direction.x,0))
        for offset in (.65,1.25,1.82):
            target=low+offset*direction
            seen,roof=ray(scene,target+Vector((0,0,.4)),Vector((0,0,-1)),1.)
            assert seen is not None and roof.get("aura_level_part")==key
            assert abs(seen.z-(low.z+(offset-.5)*.24/1.5))<.00015
            margin=ramp["genislik_cm"]/200+.07
            outside,other=ray(scene,target+flank*margin+Vector((0,0,.4)),Vector((0,0,-1)),1.)
            assert outside is not None and other.get("aura_level_part")!=key
    links=set()
    apertures=[]
    for door in index["gecitler"]:
        p,q=pos(by_id[door["a"]]),pos(by_id[door["b"]])
        direction=Vector((q.x-p.x,q.y-p.y,0)).normalized()
        flank=Vector((-direction.y,direction.x,0))
        mid=Vector(((q.x+p.x)/2,(q.y+p.y)/2,max(p.z,q.z)))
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
        assert head is not None and abs(head.z-mid.z-index["gecit_yuksekligi"])<.00015 and wall["aura_level_kind"]=="duvar"
        apertures.append(round(sum(contacts)*100,2))
        links.add(frozenset((door["a"],door["b"])))
    sealed=0
    for a in by_id.values():
        for b in by_id.values():
            if a["id"]>=b["id"] or abs((pos(a)-pos(b)).xy.length-4)>1e-5 or frozenset((a["id"],b["id"])) in links:
                continue
            p,q=pos(a),pos(b)
            axis=Vector((q.x-p.x,q.y-p.y,0)).normalized()
            point=(p+q)*.5+Vector((0,0,1.2))
            seen,wall=ray(scene,point-axis*.35,axis,.70)
            assert seen is not None and wall["aura_level_collision"] and wall["aura_level_kind"]=="duvar"
            sealed+=1
    axes={"dogu":Vector((1,0,0)),"bati":Vector((-1,0,0)),
          "kuzey":Vector((0,1,0)),"guney":Vector((0,-1,0))}
    for window in index.get("pencereler",[]):
        room=pos(by_id[window["oda"]]); axis=axes[window["cephe"]];flank=Vector((-axis.y,axis.x,0))
        mid=room+axis*2
        sill=window["denizlik_cm"]/100.;head=sill+window["yukseklik_cm"]/100.
        half=window["genislik_cm"]/200.
        token=window["oda"]+"-"+window["cephe"]
        assert all(geom["pencere-cerceve-"+token+suffix].get("aura_level_collision")
                   for suffix in ("-alt","-ust","-sol","-sag"))
        probes=[(sign*(half-.009),(sill+head)/2,"aciklik") for sign in (-1,1)]
        probes.extend((sign*(half+.016),(sill+head)/2,"pencere-cerceve") for sign in (-1,1))
        probes.extend(((0,sill+.008,"aciklik"),(0,head-.008,"aciklik"),
                       (0,sill-.016,"pencere-cerceve"),(0,head+.016,"pencere-cerceve"),
                       (0,sill-.105,"duvar"),(0,head+.105,"duvar")))
        for offset,z,kind in probes:
            probe=mid+flank*offset+Vector((0,0,z))
            hit,obj=ray(scene,probe+axis*.11,-axis,.21)
            if kind=="aciklik" and window["cam"]=="acik":
                assert hit is None
            else:
                expected="pencere-cam" if kind=="aciklik" else kind
                assert obj and obj.get("aura_level_kind")==expected,(window,offset,z,expected,obj)
                if expected=="pencere-cam":
                    assert abs((hit-mid).dot(axis)-.0045)<.00015
                    assert not obj.get("aura_level_collision")
    for roof in index.get("tavanlar",[]):
        room=pos(by_id[roof["oda"]]);nominal=room+Vector((0,0,index["duvar_yuksekligi"]))
        thick=index["tavan_kalinligi"]
        half=roof["aciklik_cm"]/200
        root="tavan-"+roof["oda"]
        if half:
            panel_keys=[root+"-"+side for side in ("bati","dogu","guney","kuzey")]
        else:
            panel_keys=[root]
        for name in panel_keys:
            roof_member=geom[name]
            assert roof_member.get("aura_level_kind")=="tavan" and roof_member.get("aura_level_collision")
            assert abs(roof_member.location.z-thick/2-nominal.z)<.00015
        offsets={(0.,0.)}
        if half:
            for offset in (half-.009,half+.009,1.72):
                offsets.update({(offset,0.),(-offset,0.),(0.,offset),(0.,-offset)})
        for dx,dy in offsets:
            is_open=half>0 and max(abs(dx),abs(dy))<half
            probe=nominal+Vector((dx,dy,0))
            over=probe+Vector((0,0,thick+.12))
            under=probe-Vector((0,0,.075))
            top,top_hit=ray(scene,over,Vector((0,0,-1)),thick+.195)
            underside,under_hit=ray(scene,under,Vector((0,0,1)),thick+.195)
            if is_open:
                assert top is None and underside is None
            else:
                assert top is not None and underside is not None and top_hit==under_hit
                assert top_hit.get("aura_level_part") in panel_keys
                assert abs(top.z-nominal.z-thick)<.00015 and abs(underside.z-nominal.z)<.00015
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
    print(f"PASS Blender/GLB: {rooms} walking floors, {sealed} closed common walls, exact clear door widths {apertures} cm, {len(index.get('rampalar',{}))} physical ramp slopes, {len(index.get('pencereler',[]))} physical window openings, {len(index.get('tavanlar',[]))} physical ceilings, {len(index.get('kanatlar',{}))} physical hinged leaves, {len(index.get('kilitler',{}))} linked switches.")
    if options:render(root,options[0])
