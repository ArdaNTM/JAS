"""Measure skinned cap contact across actual saved combinations, not just Basis."""
import argparse
import json
from pathlib import Path
import math
import sys

import bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).parent
sys.path[:0] = [str(HERE), str(HERE.parent / "scripts")]
from character_lid_attachment import PROFILE, TAG
from verify_story_lid_attachment_blender import side_parts
from verify_story_lip_craft_blender import checked_file, manifest, open_blend, require

# Actual coefficients used by the existing player: aperture expression is
# reduced with (1-blink), the same masks used by the artist sliders.
POSES = {
    "nötr": ({}, {}),
    "kırpma": ({}, {"Göz kapama": 1.}),
    "dengeli": ({"Gülümseme": .47, "Yanak kaldırma": .38},
                {"Göz kapama": .50, "Göz kısma": .35}),
    "geniş": ({"Yanak kaldırma": .56, "Çene gerilimi": .33},
              {"Gözü geniş açma": .91}),
    "şaşkın": ({"Gülümseme": .63, "Yanak kaldırma": .42},
                {"Göz kapama": .22, "Gözü geniş açma": .64}),
}


def apply_in_place(obj, weights):
    for key in list(obj.data.shape_keys.key_blocks)[1:]:
        key.value = weights.get(key.name,0.)


def baked_points(obj, depsgraph):
    # Evaluate actual Blender Armature and shape keys; do not reconstruct
    # their position channel math here as an authoring copy.
    evaluated = obj.evaluated_get(depsgraph)
    return [v.co.copy() for v in evaluated.data.vertices]


def surface(head, points):
    head.data.calc_loop_triangles()
    faces = [tuple(p.vertices) for p in head.data.loop_triangles]
    return BVHTree.FromPolygons(points, faces, all_triangles=True)


def gap(depth, point):
    x,y,z = point
    intersection,*_ = depth.ray_cast(Vector((x,-.55,z)),Vector((0.,1.,0.)),1.)
    require(intersection is not None, "Pozdaki fiziksel cilt birleşimi ölçülemedi.")
    return y-intersection.y


def geometry(obj, points):
    snapshot = obj.data.copy()
    for i,point in enumerate(points):
        snapshot.vertices[i].co = point
    topo = bmesh.new()
    try:
        topo.from_mesh(snapshot)
        min_area = min(p.calc_area() for p in topo.faces)
        volume = topo.calc_volume(signed=True)
        require(all(edge.is_manifold for edge in topo.edges) and min_area > 1.e-11 and volume > 1.e-9,
                "Hareketli kapak şekli açık veya çökmüş bir ağ oluşturdu.")
        return min_area,volume
    finally:
        topo.free()
        import bpy
        bpy.data.meshes.remove(snapshot)


def measured(path, selected):
    source = open_blend(path)
    face, caps = side_parts(source.scene)
    require(all((mesh.get(TAG)==PROFILE)==selected for mesh in caps.values()), "Beklenen kurgu kapsamı değişti.")
    rest = source.evaluated_depsgraph_get()
    height = max(v.z for v in baked_points(face,rest))/.998
    out = {}
    saved = {obj: {k.name:k.value for k in list(obj.data.shape_keys.key_blocks)[1:]}
             for obj in [face,*caps.values()]}
    try:
        for case,(heads,lids) in POSES.items():
            apply_in_place(face,heads)
            for obj in caps.values():
                apply_in_place(obj,lids)
            source.view_layer.update()
            deps = source.evaluated_depsgraph_get()
            projected = surface(face,baked_points(face,deps))
            report = {"acik":0,"dis_min_mm":math.inf,"dis_max_mm":-math.inf,"hacim_mm3":math.inf}
            for obj in caps.values():
                actual = baked_points(obj,deps)
                require(len(actual)==500,"Gerçek Blender çalışma ağı yapısı kayboldu.")
                boundary = [gap(projected,p) for p in actual[225:250]]
                outer = [gap(projected,p) for p in actual[200:225]]
                area,volume = geometry(obj,actual)
                report["acik"] += sum(mm<0. for mm in boundary)
                report["dis_min_mm"]=min(report["dis_min_mm"],min(boundary)*1000.)
                report["dis_max_mm"]=max(report["dis_max_mm"],max(boundary)*1000.)
                report["hacim_mm3"]=min(report["hacim_mm3"],volume*1.e9)
                if selected:
                    require(all(.00014*height < value < .00034*height for value in boundary),
                            f"{case}/{obj.name}: gerçek kapak dış kenarı "
                            f"{min(boundary)/height:.6f}–{max(boundary)/height:.6f} aralığında.")
                    require(sum(v<0. for v in outer)>=22 and area>1.e-11,
                            "Göz kapağının ince bitiş bandı pozda görünmez oldu veya üçgen çöktü.")
            out[case]={key:round(value,5) for key,value in report.items()}
    finally:
        for obj,values in saved.items():apply_in_place(obj,values)
        source.view_layer.update()
    return out


if __name__=="__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("--once",type=Path,required=True)
    cli.add_argument("--sonra",type=Path,required=True)
    args = cli.parse_args(sys.argv[sys.argv.index("--")+1:])
    outcome = {}
    for role in ("kisi-11","kisi-25"):
        old,new = [checked_file(root,manifest(root)[role],"blend")[0] for root in (args.once,args.sonra)]
        baseline = measured(old,False)
        candidate = measured(new,True)
        require(all(data["acik"]>=65 for data in baseline.values()) and
                all(data["acik"]==0 for data in candidate.values()),
                "Gerçek seçili pozlarda eski açık dış çizgi kapanmadı.")
        outcome[role]={"once":baseline,"sonra":candidate}
    print("AURA_LID_ATTACHMENT_POSES_OK: "+json.dumps(outcome,ensure_ascii=False))
