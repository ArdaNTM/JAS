"""Render actually imported portrait materials on identical local CPU swatches."""
from __future__ import annotations

from pathlib import Path

import bpy
from mathutils import Vector

from story_portrait_review_sheets import MAX_GLB, encode, regular
from story_portrait_review_sheets_blender import aim, face_bounds, lamp, load, stop
from story_portrait_review_sheets_material_values import (
    HEIGHT, ROLE_LABELS, WIDTH, filename, parameters, portable_values, same_parameters,
)


def imported_nodes(scene, actor, portable):
    face_bounds(scene, actor)
    rigs = [item for item in scene.objects if item.type == "ARMATURE" and item.get("aura_story_id") == actor]
    stop(len(rigs) == 1, "Blender’da seçilen bağlı karakter bulunamadı.")
    by_role = {role: set() for role in ROLE_LABELS}
    for obj in scene.objects:
        role = obj.get("aura_portrait_part")
        if role not in by_role:
            continue
        stop(obj.type == "MESH" and any(m.type == "ARMATURE" and m.object == rigs[0] for m in obj.modifiers),
             "Malzeme numunesi Blender’da aynı bağlı karakterden gelmeli.")
        linked = {obj.material_slots[p.material_index].material for p in obj.data.polygons}
        stop(len(linked) == 1 and None not in linked,
             "Malzeme numunesi Blender’da tek gerçek bağlı yüzey gerektirir.")
        by_role[role].update(linked)
    selected = {}
    observed = {}
    for role, materials in by_role.items():
        stop(len(materials) == 1, "Blender’da gölgelenecek alan için tek sabit malzeme gerekli.")
        material = next(iter(materials))
        outputs = [node for node in material.node_tree.nodes if node.type == "OUTPUT_MATERIAL" and node.is_active_output]
        stop(len(outputs) == 1 and len(outputs[0].inputs["Surface"].links) == 1,
             "Blender malzemesinde tek etkin çıkış gereklidir.")
        node = outputs[0].inputs["Surface"].links[0].from_node
        stop(node.type == "BSDF_PRINCIPLED", "Yalnız gerçek Principled PBR malzemesi destekleniyor.")
        slots = [node.inputs[key] for key in ("Base Color", "Roughness", "Metallic", "Alpha")]
        stop(not any(slot.is_linked for slot in slots) and len(material.node_tree.nodes) == 2,
             "Bağlı doku veya farklı düğüm malzeme numunesinde temsil edilmez.")
        rgba = tuple(slots[0].default_value)
        stop(abs(slots[3].default_value - 1.) < 1e-6, "Saydam Blender malzemesi numuneye alınmadı.")
        facts = parameters(rgba, slots[1].default_value, slots[2].default_value)
        stop(same_parameters(portable[role], facts), "Blender PBR değerleri onaylı taşınabilir kaynağa uymuyor.")
        selected[role] = material
        observed[role] = facts
    return selected, observed


def render_scene():
    scene = bpy.data.scenes.new("Sabit AURA portre malzeme tezgâhı")
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 16
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.max_bounces = 3
    scene.cycles.seed = 89
    scene.cycles.use_denoising = False
    scene.render.threads_mode = "FIXED"
    scene.render.threads = 1
    scene.render.resolution_x = WIDTH
    scene.render.resolution_y = HEIGHT
    scene.render.resolution_percentage = 100
    scene.render.dither_intensity = 0.
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "8"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = -.35
    world = bpy.data.worlds.new("Nötr numune zemini")
    world.use_nodes = True
    background = world.node_tree.nodes["Background"]
    background.inputs[0].default_value = (.085, .102, .127, 1)
    background.inputs[1].default_value = .42
    scene.world = world
    data = bpy.data.cameras.new("Sabit malzeme kamerası")
    data.type = "ORTHO"
    data.ortho_scale = 2.45
    camera = bpy.data.objects.new("Sabit malzeme kamerası", data)
    scene.collection.objects.link(camera)
    camera.location = (0., -5., 0.)
    aim(camera, Vector((0., 0., 0.)))
    scene.camera = camera
    lamp(scene, "Yumuşak nötr ana ışık", (-2.4, -3.2, 3.2), Vector(), 218., 2.2, (1., 1., 1.))
    lamp(scene, "Yumuşak nötr dolgu", (2.1, -3.0, -.4), Vector(), 58., 2.9, (1., 1., 1.))
    lamp(scene, "Yumuşak nötr kenar", (2.4, 1.8, 2.7), Vector(), 130., 2.5, (1., 1., 1.))
    bpy.context.window.scene = scene
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=32, radius=.95)
    sphere = bpy.context.active_object
    for polygon in sphere.data.polygons:
        polygon.use_smooth = True
    return scene, sphere


def render_edition(glb, actor, dest, side):
    portable = portable_values(regular(glb, MAX_GLB))
    scene = load(glb)
    materials, facts = imported_nodes(scene, actor, portable)
    render, sphere = render_scene()
    for i, (role, material) in enumerate(materials.items(), start=1):
        sphere.data.materials.clear()
        sphere.data.materials.append(material)
        render.render.filepath = str(dest / filename(i, side))
        bpy.ops.render.render(write_still=True)
    (dest / f"{side}.json").write_bytes(encode(facts))


def material_pair(before: Path, after: Path, actor: str, dest: Path):
    render_edition(before, actor, dest, "once")
    render_edition(after, actor, dest, "sonra")
    print("AURA_PORTRE_MALZEME_OK", flush=True)
