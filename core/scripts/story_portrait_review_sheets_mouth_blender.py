"""Activate only named authored mouth targets in a factory local Blender process."""
from pathlib import Path
import math

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix, Vector

from story_dialogue_plan import PARTS, POSES
from story_portrait_review_sheets import MAX_MANIFEST, decode, encode, regular
from story_portrait_review_sheets_blender import face_bounds, lamp, load, stop
from story_portrait_review_sheets_mouth_values import (
    DIMENSIONS, MAX_POINTS, POSE, crop_quantized, image_name, vector_blob, vector_name,
)
from story_portrait_review_sheets_pair import Q, inspect_alignment, lights_spec, quantize


def binding(glb, actor):
    scene = load(glb)
    face_bounds(scene, actor)  # clears imported actions and normalizes to neutral
    rig = next(obj for obj in scene.objects if obj.type == "ARMATURE" and obj.get("aura_story_id") == actor)
    result = {}
    for anchor in scene.objects:
        part = anchor.get("aura_dialogue_part")
        if part is None:
            continue
        stop(part in PARTS and part not in result and anchor.get("aura_portrait_part") == part and anchor.parent == rig,
             "Blender diyalog etiketi seçilen iskelette eşsiz olmalı.")
        if anchor.type == "MESH":
            obj = anchor
        else:
            # Blender 4.3's glTF importer retains distinct NLA weight-channel
            # metadata on a sibling empty, and emits the same named mesh data
            # on a separate skinned object under the SAME armature.
            stop(anchor.type == "EMPTY" and not anchor.children,
                 "Desteklenmeyen yerel ağız ağı düzeni.")
            attached = [node for node in scene.objects if node.type == "MESH" and node.parent == rig and
                        node.data.name == anchor.name and node.get("aura_dialogue_part") is None]
            stop(len(attached) == 1, "Blender'ın bağlı ağız ağı benzersiz olarak doğrulanamadı.")
            obj = attached[0]
        stop(any(mod.type == "ARMATURE" and mod.object == rig for mod in obj.modifiers),
             "Blender diyalog ağı seçilen tek oyuncuya bağlı değil.")
        keys = obj.data.shape_keys
        stop(keys and keys.use_relative and [key.name for key in list(keys.key_blocks)[1:]] ==
             ["Gülümseme", *POSES.values()] and 40 <= len(obj.data.vertices) <= MAX_POINTS,
             "Blender özgün ve düzenlenebilir yerel diyalog hedeflerini içe aktarmalı.")
        result[part] = obj
    stop(set(result) == set(PARTS), "Blender'da üç ağız ağı birden gerekli.")
    return scene, result


def choose(meshes, pose):
    for obj in meshes.values():
        for key in list(obj.data.shape_keys.key_blocks)[1:]:
            key.value = float(pose != "dinlen" and key.name == POSES[pose])
    bpy.context.view_layer.update()


def world_points(meshes):
    graph = bpy.context.evaluated_depsgraph_get()
    out = {}
    for role, obj in meshes.items():
        result = obj.evaluated_get(graph)
        evaluated = result.to_mesh()
        stop(evaluated is not None, "Yerel ağız ağı Blender'da değerlendirilemedi.")
        try:
            stop(len(evaluated.vertices) == len(obj.data.vertices), "Biçim ağı ölçümde köşe sırasını değiştirdi.")
            vertices = [tuple(result.matrix_world @ v.co) for v in evaluated.vertices]
            stop(all(math.isfinite(x) and abs(x) <= 3. for pt in vertices for x in pt),
                 "Ağız köşeleri sınırlı yerel sahnenin dışında.")
            out[role] = vertices
        finally:
            result.to_mesh_clear()
    return out


def bounds(glb, actor):
    _, meshes = binding(glb, actor)
    lower = [float("inf")] * 3
    upper = [float("-inf")] * 3
    for pose in POSE:
        choose(meshes, pose)
        for points in world_points(meshes).values():
            for i, coords in enumerate(zip(*points, strict=True)):
                lower[i] = min(lower[i], min(coords))
                upper[i] = max(upper[i], max(coords))
    return [quantize(lower), quantize(upper)]


def studio(scene, front, crop):
    front_matrix = front["matris_q"]
    target = Vector(tuple(v / Q for v in crop["hedef_um"]))
    span = crop["olcek_um"] / Q
    camera_data = bpy.data.cameras.new("Sabit ağız yakın planı")
    camera_data.type = "ORTHO"
    camera_data.ortho_scale = span
    camera_data.clip_start = .03
    camera_data.clip_end = 3.
    camera = bpy.data.objects.new("Sabit ağız yakın planı", camera_data)
    scene.collection.objects.link(camera)
    scene.camera = camera
    # Keep the approved frontal orientation, changing only the common optical
    # center and scale. Do not separately recenter each pose or edition.
    transform = Matrix(tuple(tuple(v / Q for v in front_matrix[i:i + 4]) for i in range(0, 16, 4)))
    transform.translation = target + .65 * Vector((transform[0][2], transform[1][2], transform[2][2]))
    camera.matrix_world = transform
    for item in list(scene.objects):
        if item.type == "LIGHT":
            bpy.data.objects.remove(item, do_unlink=True)
    for name, (position, power, size, color) in zip(
            ("Sabit ana ışık", "Sabit dolgu", "Sabit kenar"), lights_spec(target, .27, 0, False), strict=True):
        lamp(scene, name, Vector(position), target, power, size, color)
    world = bpy.data.worlds.new("Sabit ağız inceleme arka planı")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (.085, .102, .127, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = .35
    scene.world = world
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 20
    scene.cycles.seed = 71
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 3
    scene.render.threads_mode = "FIXED"
    scene.render.threads = 2
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "8"
    scene.render.resolution_x, scene.render.resolution_y = DIMENSIONS
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.render.dither_intensity = 0.
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = -.62
    bpy.context.view_layer.update()
    stop(quantize(v for row in camera.matrix_world for v in row) ==
         quantize(v for row in transform for v in row), "Sabit yakın plan matrisi Blender'da değişti.")
    return camera


def render(glb, actor, side, front, crop, out):
    scene, meshes = binding(glb, actor)
    camera = studio(scene, front, crop)
    neutral = None
    for pose in POSE:
        choose(meshes, pose)
        posed = world_points(meshes)
        for points in posed.values():
            visible = [world_to_camera_view(scene, camera, Vector(v)) for v in points]
            stop(all(.05 <= p.x <= .95 and .05 <= p.y <= .95 and .15 <= p.z <= 1.2 for p in visible),
                 "Sabit yerel yakın plan gerçek ağız hedefinin bir bölümünü kesiyor.")
        if pose == "dinlen":
            neutral = posed
        else:
            for role in PARTS:
                (out / vector_name(side, pose, role)).write_bytes(vector_blob(neutral[role], posed[role]))
        scene.render.filepath = str(out / image_name(side, pose))
        bpy.ops.render.render(write_still=True)


def mouth_pair(before: Path, after: Path, actor: str, calibration: Path, output: Path):
    fixed = inspect_alignment(decode(regular(calibration, MAX_MANIFEST)))
    observed = [bounds(path, actor) for path in (before, after)]
    crop = crop_quantized(observed, fixed["hedef_um"])
    for model, side in ((before, "once"), (after, "sonra")):
        render(model, actor, side, fixed["kameralar"][0], crop, output)
    (output / "olcum.json").write_bytes(encode({"kutular_um": observed, **crop}))
    print("AURA_PORTRE_AGIZ_OK", flush=True)
