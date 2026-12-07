"""Opt-in ES-027 evidence using only this benchmark's original GLB fixture."""
import json
from pathlib import Path
import sys
import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector
from mathutils.bvhtree import BVHTree

root = Path(sys.argv[sys.argv.index("--") + 1])
size = 192
assert not any((root / name).exists() for name in ("on-ana-isik.png", "on-dolgu-isigi.png", "es027-sonuc.json")), (
    "Yeni bir ES-027 örnek dizini oluşturun; mevcut çıktıların üzerine yazılmaz."
)
labels = {"Baş": "baş", "Gövde": "gövde", "Eklem ve uzuvlar": "bacaklar",
          "toy.arm.left": "sol kol", "toy.arm.right": "sağ kol"}

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(root / "oyuncak-robot.glb"), import_pack_images=False)
scene = bpy.context.scene
meshes = [item for item in scene.objects if item.type == "MESH"]
assert len(meshes) == 22

def find_part(item):
    while item.parent:
        item = item.parent
        label = labels.get(item.get("partId")) or labels.get(item.name)
        if label:
            return label
    raise AssertionError("Ana parça bulunamadı.")

groups = {label: [[], []] for label in labels.values()}
for mesh in meshes:
    points, faces = groups[find_part(mesh)]
    offset = len(points)
    points.extend(mesh.matrix_world @ vertex.co for vertex in mesh.data.vertices)
    faces.extend(tuple(offset + i for i in polygon.vertices) for polygon in mesh.data.polygons)
assert all(points and faces for points, faces in groups.values())

def linked(name, data, location, look_at):
    item = bpy.data.objects.new(name, data)
    scene.collection.objects.link(item)
    item.location = location
    item.rotation_euler = (Vector(look_at) - item.location).to_track_quat("-Z", "Y").to_euler()
    return item

center = (0, 0, .38)
camera = linked("Sabit ön görünüş", bpy.data.cameras.new("Sabit ön görünüş"), (0, -5, .38), center)
camera.data.type = "ORTHO"
camera.data.ortho_scale = 3.2
camera.data.clip_start = .1
camera.data.clip_end = 10
scene.camera = camera
scene.render.resolution_x = size
scene.render.resolution_y = size
scene.render.resolution_percentage = 100
scene.render.pixel_aspect_x = scene.render.pixel_aspect_y = 1

def part_bounds():
    spans = {}
    for part, (points, _) in groups.items():
        sampled = [world_to_camera_view(scene, camera, point) for point in points]
        assert all(camera.data.clip_start < point.z < camera.data.clip_end for point in sampled)
        spans[part] = tuple((min(p[axis] for p in sampled), max(p[axis] for p in sampled)) for axis in (0, 1))
    return spans

bpy.context.view_layer.update()
framing = part_bounds()
assert all(.07 < lo < hi < .93 for part in framing.values() for lo, hi in part), framing
camera.data.ortho_scale = 2
tight = part_bounds()
assert any(lo < 0 or hi > 1 for part in tight.values() for lo, hi in part), tight
camera.data.ortho_scale = 3.2

def area(name, watts, location, radius):
    data = bpy.data.lights.new(name, "AREA")
    data.energy = watts
    data.shape = "DISK"
    data.size = radius
    return linked(name, data, location, center)

key = area("Ana ışık", 220, (-3, -4, 4), .75)
fill = area("Dolgu ışığı", 100, (2.5, -4, 1.2), 1.25)
scene.world = bpy.data.worlds.new("Sabit ortam")
scene.world.use_nodes = True
scene.world.node_tree.nodes.get("Background").inputs["Strength"].default_value = .03
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 32
scene.cycles.use_denoising = False
scene.cycles.seed = 27
scene.render.threads_mode = "FIXED"
scene.render.threads = 2
scene.render.film_transparent = True
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.view_settings.view_transform = "Standard"

def render(name):
    target = root / (name + ".png")
    scene.render.filepath = str(target)
    bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(str(target))
    assert tuple(image.size) == (size, size)
    return list(image.pixels)

fill.data.energy = 0
direct = render("on-ana-isik")
fill.data.energy = 100
lit = render("on-dolgu-isigi")
assert direct[3::4] == lit[3::4], "Işık değişikliği silüeti değiştirdi."
opaque = [i for i in range(size * size) if direct[4*i + 3] == 1]
assert opaque and all(0 < i % size < size - 1 and 0 < i // size < size - 1 for i in opaque)

# For each pixel center, count the part's isolated projection and the frontmost
# hit among all parts. A hit hidden by other geometry is not a dark visible hit.
trees = {part: BVHTree.FromPolygons(points, faces) for part, (points, faces) in groups.items()}
pixels = {part: {"tek_başına": 0, "önde": 0, "ana_ışık_merkezi_örtülü": 0, "dolguyla_aydınlanan": 0} for part in trees}
depsgraph = bpy.context.evaluated_depsgraph_get()
orientation = camera.matrix_world.to_quaternion()
ray_direction = orientation @ Vector((0, 0, -1))
ray_side = orientation @ Vector((1, 0, 0))
ray_up = orientation @ Vector((0, 1, 0))

def luminance(frame, i):
    return sum(weight * frame[4*i+offset] for offset, weight in enumerate((.2126, .7152, .0722)))

for i in range(size * size):
    u = ((i % size + .5) / size - .5) * camera.data.ortho_scale
    v = ((i // size + .5) / size - .5) * camera.data.ortho_scale
    origin = camera.location + u * ray_side + v * ray_up
    hits = []
    for part, tree in trees.items():
        point, normal, _, distance = tree.ray_cast(origin, ray_direction, camera.data.clip_end)
        if point is not None:
            pixels[part]["tek_başına"] += 1
            hits.append((distance, part, point, normal))
    if not hits:
        continue
    _, part, point, normal = min(hits, key=lambda hit: hit[0])
    entry = pixels[part]
    entry["önde"] += 1
    if direct[4*i + 3] != 1:
        continue
    start = point + normal * .0001
    to_light = key.location - start
    hit, *_ = scene.ray_cast(depsgraph, start, to_light.normalized(), distance=to_light.length)
    if hit:
        entry["ana_ışık_merkezi_örtülü"] += 1
        if luminance(lit, i) - luminance(direct, i) > .035:
            entry["dolguyla_aydınlanan"] += 1

assert all(row["tek_başına"] >= row["önde"] > 15 for row in pixels.values()), pixels
assert sum(row["tek_başına"] - row["önde"] for row in pixels.values()) > 10, pixels
assert sum(row["dolguyla_aydınlanan"] for row in pixels.values()) > 60, pixels
def lamp_record(item):
    return {"konum": list(item.location), "güç_W": item.data.energy, "boyut": item.data.size}

report = {
    "görev": "ES-027", "işleyici": f"Blender {bpy.app.version_string} Cycles CPU",
    "görüntü_boyutu": [size, size], "ağ_sayısı": len(meshes), "opak_piksel": len(opaque),
    "kamera": {"tip": "dik izdüşüm", "konum": list(camera.location), "hedef": center,
               "ölçek": camera.data.ortho_scale, "kırpma": [camera.data.clip_start, camera.data.clip_end]},
    "ışık": {"ana": lamp_record(key), "dolgu": lamp_record(fill), "ortam_şiddeti": .03,
             "dolgu_kapalı_W": 0, "parlaklık_farkı_eşiği": .035, "örnek": scene.cycles.samples, "tohum": scene.cycles.seed},
    "dar_kadraj_reddi": True, "silüet_aynı": True, "parçalar": pixels,
    "kadraj_sınırları_0_1": {part: [[round(x, 4) for x in span] for span in bounds] for part, bounds in framing.items()},
}
with (root / "es027-sonuc.json").open("x", encoding="utf-8") as file:
    json.dump(report, file, ensure_ascii=False, indent=2)
print(json.dumps(report, ensure_ascii=False))
