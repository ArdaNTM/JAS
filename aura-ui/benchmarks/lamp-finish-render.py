"""Opt-in ES-026. Render only original outputs of lamp-finish-pair, never user files."""
import json
from pathlib import Path
import sys
import bpy
from mathutils import Vector

root = Path(sys.argv[sys.argv.index("--") + 1])
width = height = 192


def render(surface):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(root / (surface + ".glb")))
    scene = bpy.context.scene
    meshes = [mesh for mesh in scene.objects if mesh.type == "MESH"]
    assert len(meshes) == 6
    expected = (.82, 0) if surface == "matte" else (.26, .83)
    measured = []
    for mesh in meshes:
        material = mesh.active_material
        shader = next(node for node in material.node_tree.nodes if node.type == "BSDF_PRINCIPLED")
        measured.append(tuple(round(shader.inputs[name].default_value, 2) for name in ("Roughness", "Metallic")))
    assert measured.count(expected) == 3, "Yeniden açılan yüzey değerleri değişti."
    # Keep every imported BSDF intact. Same world and studio rig on both imports.
    world = bpy.data.worlds.new("Sabit stüdyo dünyası")
    world.use_nodes = True
    world.node_tree.nodes.get("Background").inputs["Strength"].default_value = 0.25
    scene.world = world
    focus = Vector((0, 0, 0.04))

    def aim(obj, target):
        obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()

    camera_data = bpy.data.cameras.new("Sabit ürün kamerası")
    camera = bpy.data.objects.new(camera_data.name, camera_data)
    scene.collection.objects.link(camera)
    camera.location = (2.4, -4.1, 2.45)
    aim(camera, focus)
    camera_data.type = "ORTHO"
    camera_data.ortho_scale = 2.5
    scene.camera = camera

    for index, (position, power, size) in enumerate((
        ((-2.6, -2.0, 3.4), 550, 2.1),
        ((1.8, 1.6, 2.7), 350, 1.15),
    )):
        light_data = bpy.data.lights.new(f"Sabit ışık {index + 1}", "AREA")
        light_data.energy = power
        light_data.shape = "DISK"
        light_data.size = size
        light = bpy.data.objects.new(light_data.name, light_data)
        scene.collection.objects.link(light)
        light.location = position
        aim(light, focus)

    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 32
    scene.cycles.seed = 7
    scene.cycles.use_denoising = False
    scene.cycles.use_adaptive_sampling = False
    scene.render.threads_mode = "FIXED"
    scene.render.threads = 2
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "Standard"
    target = root / (surface + ".png")
    scene.render.filepath = str(target)
    bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(str(target))
    assert tuple(image.size) == (width, height)
    return list(image.pixels)


matte = render("matte")
metal = render("metal")
alpha = matte[3::4]
assert alpha == metal[3::4], "Silüet veya kamera pozu değişti."
assert not any(alpha[:width] + alpha[-width:] + alpha[::width] + alpha[width-1::width]), "Kamera modelin kenarını kırpıyor."
covered = [i for i in range(0, len(matte), 4) if matte[i + 3] == 1]
different = sum(max(abs(matte[i+j] - metal[i+j]) for j in range(3)) > .04 for i in covered)
assert len(covered) > 800 and different > len(covered) * .10, "Görünür malzeme farkı yetersiz."
print(json.dumps({"görev": "ES-026", "görsel": "Blender Cycles CPU; gerçek BSDF, sabit kamera ve ışık", "boyut": [width,height],
                  "opak_piksel": len(covered), "rengi_değişen_piksel": different, "silüet_aynı": True}, ensure_ascii=False))
