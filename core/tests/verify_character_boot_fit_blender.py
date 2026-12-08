"""Sample actual skinned trouser cross-sections inside the boot opening."""
from __future__ import annotations

import math
from pathlib import Path
import sys

import bmesh
import bpy


def verify_hollow(obj):
    m=bmesh.new()
    try:
        m.from_mesh(obj.data)
        assert all(e.is_manifold for e in m.edges)
        assert len(m.verts)-len(m.edges)+len(m.faces)==0
        assert m.calc_volume()>0.
    finally:
        m.free()


def fitted(side, rig, *, source):
    scene=bpy.context.scene
    cuff=next(x for x in scene.objects if x.get("aura_boot_side")==side and x.get("aura_boot_part")=="shaft")
    pants=next(x for x in scene.objects if x.get("aura_tailored_cuff")==side)
    labels=("top","bottom","rx","ry","center")
    top,bottom,rx,ry,center=[cuff[f"aura_fit_{v}_m"] for v in labels]
    if source:
        verify_hollow(cuff)
    assert all(len(v.groups)==1 and cuff.vertex_groups[v.groups[0].group].name==f"altBacak.{side}"
               for v in cuff.data.vertices)
    action=next(x for x in bpy.data.actions if "Adım" in x.name)
    rig.animation_data.action=action
    start,end=map(round,action.frame_range)
    measures=[]
    for f in (0.,.12,.25,.38,.50,.62,.75,.88,1.):
        scene.frame_set(round(start+(end-start)*f))
        dg=bpy.context.evaluated_depsgraph_get()
        posed=pants.evaluated_get(dg)
        mesh=posed.to_mesh()
        bone=rig.pose.bones[f"altBacak.{side}"]
        restore=bone.bone.matrix_local @ bone.matrix.inverted() @ rig.matrix_world.inverted()
        try:
            coords=[restore @ posed.matrix_world @ v.co for v in mesh.vertices]
            for z in [bottom+(top-bottom)*q for q in (.36,.50,.68,.85,.98)]:
                crossing=[]
                for edge in mesh.edges:
                    a,b=(coords[i] for i in edge.vertices)
                    if min(a.z,b.z)<z<max(a.z,b.z):
                        hit=a.lerp(b,(z-a.z)/(b.z-a.z))
                        crossing.append(math.hypot((hit.x-center)/rx,hit.y/ry))
                assert len(crossing)>=16, (side,len(crossing),z)
                # The opening is polygonal; account for its conservative inradius.
                clearance=(math.cos(math.pi/24)-max(crossing))*min(rx,ry)
                assert clearance > .003, (side,clearance,z,f)
                measures.append(clearance)
        finally:
            posed.to_mesh_clear()
    return min(measures)


def check_asset(p):
    for source in (True,False):
        if source:
            bpy.ops.wm.open_mainfile(filepath=str(p.with_suffix(".blend")),use_scripts=False)
        else:
            bpy.ops.wm.read_factory_settings(use_empty=True)
            bpy.ops.import_scene.gltf(filepath=str(p))
        rig=next(o for o in bpy.context.scene.objects if o.type=="ARMATURE")
        measured=min(fitted("L",rig,source=source),fitted("R",rig,source=source))
        print(f"PASS {p.parent.name} {'BLEND' if source else 'GLB'}: {measured*1000:.2f} mm minimum cuff section clearance.")


if __name__=="__main__":
    for raw in sys.argv[sys.argv.index("--")+1:]:
        check_asset(Path(raw))
