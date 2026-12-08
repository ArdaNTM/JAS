"""Check editable trouser topology, material regions and actual GLB reimport."""
import collections
import hashlib
import json
from pathlib import Path
import math
import sys

import bpy
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).resolve().parent))
from verify_deformable_character_blender import deformed_coordinates


def select_action(rig):
    if rig.animation_data.nla_tracks:
        candidates=[strip.action for track in rig.animation_data.nla_tracks if track.name=="Adım"
                    for strip in track.strips]
    else:
        candidates=[]
    action=candidates[0] if candidates else next(a for a in bpy.data.actions if "Adım" in a.name)
    rig.animation_data.use_nla=False
    rig.animation_data.action=action
    return tuple(map(round,action.frame_range))


def check(source, profile):
    scene=bpy.context.scene
    rig=next(o for o in scene.objects if o.type=="ARMATURE")
    start,end=select_action(rig)
    shapes=[]; displacement=[]
    for side in "LR":
        obj=next(o for o in scene.objects if o.get("aura_tailored_cuff")==side)
        mesh=obj.data
        assert obj["aura_trouser_profile"]==profile
        assert len(mesh.vertices)>1000 and len(mesh.materials)==3
        assert all(metal.node_tree.nodes["Principled BSDF"].inputs["Metallic"].default_value<1e-5 for metal in mesh.materials)
        rough=[m.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value for m in mesh.materials]
        assert max(rough)-min(rough)>.17 and min(rough)>.68
        panel_counts=collections.Counter(p.material_index for p in mesh.polygons)
        assert len(panel_counts)==3 and min(panel_counts.values())>=12
        if source:
            edges=collections.Counter(tuple(sorted(e)) for p in mesh.polygons for e in p.edge_keys)
            assert all(n==2 for n in edges.values()),"Source trousers must be a closed panel, not intersecting sheets."
            assert sum(p.area for p in mesh.polygons)>.08
            assert len(mesh.vertices)-len(mesh.edges)+len(mesh.polygons)==2
        upper,lower=f"ustBacak.{side}",f"altBacak.{side}"
        names={v.index:v.name for v in obj.vertex_groups}
        group_data=[{names[g.group]:g.weight for g in v.groups} for v in mesh.vertices]
        assert set().union(*(row.keys() for row in group_data))=={upper,lower}
        assert all(abs(sum(row.values())-1)<1e-5 for row in group_data)
        knee_vertices={i for face in mesh.polygons if "Diz takviyesi" in mesh.materials[face.material_index].name for i in face.vertices}
        assert any(len(group_data[i])==2 for i in knee_vertices)
        scene.frame_set(start)
        rest=deformed_coordinates(obj)
        assert all(math.isfinite(v) for p in rest for v in p)
        vertices_on_knee=[rest[i] for i in sorted(knee_vertices)]
        shapes.append(len({tuple(round(q,5) for q in p) for p in vertices_on_knee}))
        length=max(p.z for p in rest)-min(p.z for p in rest)
        assert length>.38
        end_poses=[]
        moved=0.
        for fract in [.25,.5,.75,1.]:
            scene.frame_set(round(start+(end-start)*fract))
            coords=deformed_coordinates(obj)
            moved=max(moved,max((rest[i]-coords[i]).length for i in knee_vertices))
            end_poses.append(coords)
        assert moved>.14
        assert max((a-b).length for a,b in zip(rest,end_poses[-1],strict=True))<2e-5
        displacement.append(moved)
    assert abs(shapes[0]-shapes[1])<=2,(profile,shapes)
    return min(displacement),sum(shapes)


def render(out, slug, paths):
    out.mkdir(exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.render.fps=24
    bpy.ops.import_scene.gltf(filepath=str(paths))
    rig=next(o for o in scene.objects if o.type=="ARMATURE")
    start,end=select_action(rig)
    measured=blender_height=max(b.head_local.z for b in rig.data.bones)/.94
    origin=Vector((.025,0,.26*blender_height))
    bpy.ops.object.camera_add(location=(1.03,-4.2,1.16))
    cam=bpy.context.object
    cam.rotation_euler=(origin-cam.location).to_track_quat("-Z","Y").to_euler()
    cam.data.type="ORTHO"; cam.data.ortho_scale=.87*measured
    scene.camera=cam
    for xyz,power,rgb in [((1,-3,3),470,(1,.90,.76)),((-2,-1,1.7),280,(.71,.86,1)),((0,2,2.4),380,(.76,1,.95))]:
        bpy.ops.object.light_add(type="AREA",location=xyz)
        lamp=bpy.context.object
        lamp.data.energy=power; lamp.data.color=rgb; lamp.data.size=2.6
        lamp.rotation_euler=(origin-lamp.location).to_track_quat("-Z","Y").to_euler()
    world=bpy.data.worlds.new("Pantolon inceleme fonu"); world.use_nodes=True
    world.node_tree.nodes["Background"].inputs[0].default_value=(.025,.049,.063,1)
    scene.world=world
    scene.render.engine="CYCLES"; scene.cycles.samples=24; scene.cycles.use_denoising=False
    scene.render.resolution_x=380; scene.render.resolution_y=480; scene.render.resolution_percentage=100
    scene.render.image_settings.file_format="PNG"
    for label,frame in (("notr",start),("adim",round(start+(end-start)*.25))):
        scene.frame_set(frame)
        scene.render.filepath=str(out/f"{slug}-{label}.png")
        bpy.ops.render.render(write_still=True)


if __name__=="__main__":
    package,*options=map(Path,sys.argv[sys.argv.index("--")+1:])
    manifest=json.loads((package/"manifest.json").read_bytes())
    passed_profiles={}
    for info in manifest["characters"]:
        files=info["files"]
        profile=info["footwear"]
        for native,kind in [(True,"blend"),(False,"glb")]:
            path=package/files[kind]["file"]
            assert hashlib.sha256(path.read_bytes()).hexdigest()==files[kind]["sha256"]
            if native:
                bpy.ops.wm.open_mainfile(filepath=str(path),use_scripts=False)
            else:
                bpy.ops.wm.read_factory_settings(use_empty=True)
                bpy.ops.import_scene.gltf(filepath=str(path))
            deformation,panel_vert=check(native,profile)
            print(f"PASS {info['id']} {kind}: {profile}, {panel_vert} knee panel vertices with actual skin travel ≥{deformation:.3f} m.")
        passed_profiles.setdefault(profile,package/files["glb"]["file"])
    assert len(passed_profiles)==3
    if options:
        for style,path in passed_profiles.items():
            render(options[0],style,path)
