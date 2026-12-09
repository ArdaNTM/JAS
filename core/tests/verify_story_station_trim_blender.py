"""Reopen the authored Blender room and produce an optional matched camera render."""
import bpy
import bmesh
import json
from pathlib import Path
import sys
from mathutils import Vector

args=sys.argv[sys.argv.index("--")+1:]
report,count,digest,thumbnail=args
scene=bpy.context.scene
parts={}
base={}
for obj in scene.objects:
    key=obj.get("aura_station_trim_part")
    if key:
        assert key not in parts and obj.type=="MESH" and obj.get("aura_station_trim_approval")==digest
        assert obj.parent.get("aura_location_id")=="oda-1" and obj.data.materials[0].use_nodes
        mesh=bmesh.new()
        try:
            mesh.from_mesh(obj.data)
            assert all(edge.is_manifold for edge in mesh.edges)
            assert mesh.calc_volume(signed=True)>0
        finally:
            mesh.free()
        points=[obj.matrix_world @ vertex.co for vertex in obj.data.vertices]
        near=min(point.y for point in points)
        far=max(point.y for point in points)
        assert 2.69<near<far<2.797
        # The backing and rails penetrate the brick seating plane by 5 mm.
        # Attached inlays and projecting flutes intentionally end on the backing instead.
        if key.endswith("-oturak") or key in ("etek","tabla","damla"):
            assert near<2.79<far
        parts[key]={"vertices":len(points),"depth":max(p.y for p in points)-min(p.y for p in points)}
    elif obj.type in ("MESH","EMPTY"):
        base[obj.name]=(obj.type,tuple(tuple(row) for row in obj.matrix_world))
assert len(parts)==int(count)
assert any("Kemer taşı" in key for key in base)
assert any("Duyuru çerçevesi" in key for key in base)
assert {"Kaidelik","Peron döşemesi"}.intersection(base)
Path(report).write_text(json.dumps({"base":base,"parts":parts}),encoding="utf-8")
if thumbnail!="-":
    scene.render.engine="CYCLES"
    scene.cycles.device="CPU"
    scene.cycles.use_denoising=False
    scene.cycles.samples=64
    scene.render.resolution_x=720
    scene.render.resolution_y=480
    scene.render.resolution_percentage=100
    scene.render.image_settings.file_format="PNG"
    scene.render.filepath=thumbnail
    scene.camera.data.type="ORTHO"
    scene.camera.data.ortho_scale=9.9
    scene.camera.location=(2.6,-7.3,4.0)
    scene.camera.rotation_euler=(Vector((-.5,2.1,1.30))-scene.camera.location).to_track_quat("-Z","Y").to_euler()
    data=bpy.data.lights.new("Tarafsız karşılaştırma","AREA")
    data.energy=255;data.shape="DISK";data.size=3.0
    light=bpy.data.objects.new("Tarafsız karşılaştırma",data)
    scene.collection.objects.link(light)
    light.location=(-2,-2.5,4.2)
    light.rotation_euler=(Vector((-1,2.7,.8))-light.location).to_track_quat("-Z","Y").to_euler()
    bpy.ops.render.render(write_still=True)
print("AURA_EDITABLE_STATION_TRIM_OK")
