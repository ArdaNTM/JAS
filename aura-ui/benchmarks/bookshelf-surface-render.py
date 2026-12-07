"""Opt-in ES-029 raster evidence for two original local AURA-generated GLBs.

Run only on this benchmark's fixture output, not on user-selected files.
Not invoked by AURA or CI; Blender software is optional and not a runtime dependency.
"""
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
    meshes = [item for item in scene.objects if item.type == "MESH"]
    assert len(meshes) == 6 and all(item.data.uv_layers for item in meshes)
    materials = {slot.material for mesh in meshes for slot in mesh.material_slots}
    assert len(materials) == 6 and None not in materials
    for material in materials:
        nodes = material.node_tree.nodes
        output = next(node for node in nodes if node.type == "OUTPUT_MATERIAL")
        base = next(node for node in nodes if node.type == "BSDF_PRINCIPLED").inputs["Base Color"]
        # Emission view isolates the imported base color; no lights or shadows enter the comparison.
        emission = nodes.new("ShaderNodeEmission")
        if base.is_linked:
            material.node_tree.links.new(base.links[0].from_socket, emission.inputs["Color"])
        else:
            emission.inputs["Color"].default_value = base.default_value
        material.node_tree.links.new(emission.outputs[0], output.inputs["Surface"])
        assert any(node.type == "TEX_IMAGE" for node in nodes) == (surface == "grain")
    camera_data = bpy.data.cameras.new("Sabit ön görünüş")
    camera = bpy.data.objects.new("Sabit ön görünüş", camera_data)
    scene.collection.objects.link(camera)
    camera.location = (0, -1, .09)
    camera.rotation_euler = (Vector((0, 0, .09)) - camera.location).to_track_quat("-Z", "Y").to_euler()
    camera_data.type = "ORTHO"
    camera_data.ortho_scale = .21
    scene.camera = camera
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 4
    scene.cycles.use_denoising = False
    scene.cycles.seed = 7
    scene.render.threads_mode = "FIXED"
    scene.render.threads = 2
    scene.render.resolution_x = width
    scene.render.resolution_y = height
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

flat = render("flat")
grain = render("grain")
assert flat[3::4] == grain[3::4], "Silüet veya kamera pozu değişti."
covered = [i for i in range(0, len(flat), 4) if flat[i + 3] == 1]
different = sum(max(abs(flat[i+j] - grain[i+j]) for j in range(3)) > .015 for i in covered)
assert 1000 < different <= len(covered)
print(json.dumps({"görev": "ES-029", "görsel": "Blender CPU; sabit ön görünüş ve temel renk", "boyut": [width,height],
                  "opak_piksel": len(covered), "rengi_değişen_piksel": different, "silüet_aynı": True}, ensure_ascii=False))
