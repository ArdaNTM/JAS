"""Offline, deterministic rigged-character production fixture for Blender 4.x.

Usage from a trusted local checkout:
blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 \
  --python core/scripts/create_deformable_character_blender.py -- --output NEW_DIRECTORY
Only fixed geometry and numeric parameters are handled. No external assets,
scene imports, arbitrary scripts, network or persistent Blender listener.
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))

import bmesh
import bpy
from mathutils import Vector

PALETTES = {
    "turkuaz": ((.018, .24, .23, 1.), (.57, .27, .11, 1.)),
    "mavi": ((.035, .12, .39, 1.), (.57, .64, .75, 1.)),
    "kil": ((.33, .10, .055, 1.), (.62, .35, .16, 1.)),
}


def bounded(minimum, maximum):
    def parse(raw):
        result = float(raw)
        if not math.isfinite(result) or not minimum <= result <= maximum:
            raise argparse.ArgumentTypeError(f"Değer {minimum}–{maximum} aralığında olmalı.")
        return result
    return parse


def arguments(argv):
    parser = argparse.ArgumentParser(description="Düzenlenebilir, ağırlıklı bir karakter önizlemesi oluştur.")
    parser.add_argument("--output", required=True, type=Path, help="Oluşturulacak yeni çıktı klasörü")
    parser.add_argument("--height", type=bounded(.8, 2.4), default=1.7)
    parser.add_argument("--shoulders", type=bounded(.18, .33), default=.235)
    parser.add_argument("--arms", type=bounded(.26, .42), default=.325)
    parser.add_argument("--palette", choices=tuple(PALETTES), default="turkuaz")
    parser.add_argument("--portrait", choices=("oval", "köşeli", "ince"),
                        help="İsteğe bağlı, ayrı düzenlenebilir yüz ve saç profili")
    from character_wardrobe_blender import STYLES
    parser.add_argument("--wardrobe", choices=STYLES, help="İsteğe bağlı düzenlenebilir kıyafet")
    parser.add_argument("--articulated-hands", action="store_true", help="Beş parmaklı eller ve kavrama klibi ekle")
    from character_footwear_blender import STYLES as FOOTWEAR_STYLES
    parser.add_argument("--footwear", choices=FOOTWEAR_STYLES, help="İsteğe bağlı eklemli ayakkabı")
    parser.add_argument("--render", action="store_true", help="Ayrıca düşük çözünürlüklü CPU Cycles önizlemesi al")
    return parser.parse_args(argv)


def material(name, color, *, sss=0.):
    m = bpy.data.materials.new(name)
    m.diffuse_color = color
    m.use_nodes = True
    node = m.node_tree.nodes.get("Principled BSDF")
    node.inputs["Base Color"].default_value = color
    node.inputs["Roughness"].default_value = .48
    node.inputs["Metallic"].default_value = .08 if not sss else 0.
    node.inputs["Subsurface Weight"].default_value = sss
    node.inputs["Subsurface Radius"].default_value = (1., .40, .19)
    node.inputs["Subsurface Scale"].default_value = .011
    return m


def generate(cfg):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    character = bpy.data.collections.new("AURA · Düzenlenebilir karakter")
    scene.collection.children.link(character)
    studio = bpy.data.collections.new("AURA · Işık ve kamera")
    scene.collection.children.link(studio)
    outer, clay = PALETTES[cfg.palette]
    outfit = material("Mat kumaş", outer)
    skin = material("Yüzey · SSS", clay, sss=.16)
    trim = material("Koyu eklem detayı", (.016, .023, .03, 1.))
    h = cfg.height
    sh = cfg.shoulders * h / 2
    arm = cfg.arms * h
    hip_x = .058 * h
    arm_z = .758 * h
    hip_z = .475 * h
    knee_z = .246 * h
    ankle_z = .046 * h
    definitions = [
        ("kok", None, (0, 0, .46 * h), (0, 0, .53 * h)),
        ("govde", "kok", (0, 0, .53 * h), (0, 0, .76 * h)),
        ("boyun", "govde", (0, 0, .76 * h), (0, 0, .85 * h)),
        ("bas", "boyun", (0, 0, .85 * h), (0, 0, .99 * h)),
    ]
    articulated_hands = getattr(cfg, "articulated_hands", False)
    if articulated_hands:
        from character_hands_blender import bone_definitions, grip_curves, hand_mesh
    segment_geometry = []
    for side, direction in (("R", 1), ("L", -1)):
        shoulder, elbow, wrist = ((direction * sh, 0, z) for z in (arm_z, arm_z - .49 * arm, arm_z - .89 * arm))
        thigh, knee, ankle = ((direction * hip_x, 0, z) for z in (hip_z, knee_z, ankle_z))
        definitions.extend([
            (f"ustKol.{side}", "govde", shoulder, elbow),
            (f"onKol.{side}", f"ustKol.{side}", elbow, wrist),
            (f"el.{side}", f"onKol.{side}", wrist, (direction * sh, 0, wrist[2] - .11 * arm)),
            (f"ustBacak.{side}", "kok", thigh, knee),
            (f"altBacak.{side}", f"ustBacak.{side}", knee, ankle),
            (f"ayak.{side}", f"altBacak.{side}", ankle, (direction * hip_x, -.08 * h, .027 * h)),
        ])
        if articulated_hands:
            definitions.extend(bone_definitions(wrist, side, h))
        segment_geometry.extend([
            (f"Kol.{side}", shoulder, elbow, wrist, .037 * h, f"ustKol.{side}", f"onKol.{side}"),
            (f"Bacak.{side}", thigh, knee, ankle, .052 * h, f"ustBacak.{side}", f"altBacak.{side}"),
        ])
    rig_data = bpy.data.armatures.new("Düzenlenebilir kemikler")
    rig = bpy.data.objects.new("AURA karakter iskeleti", rig_data)
    rig["aura_role"] = "character-rig"
    rig.show_in_front = True
    character.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    for name, parent, head, tail in definitions:
        bone = rig_data.edit_bones.new(name)
        bone.head, bone.tail = head, tail
        if parent:
            bone.parent = rig_data.edit_bones[parent]
            bone.use_connect = (bone.head - bone.parent.tail).length < 1e-8
    bpy.ops.object.mode_set(mode="OBJECT")

    def bind(obj, assignments, mat):
        character.objects.link(obj)
        obj.parent = rig
        deform = obj.modifiers.new("İskelet deformasyonu", "ARMATURE")
        deform.object = rig
        deform.use_deform_preserve_volume = False  # GLB export uses linear blend weights.
        obj.data.materials.append(mat)
        slots = {}
        for idx, weights in enumerate(assignments):
            for name, weight in weights.items():
                if weight <= 0:
                    continue
                if name not in slots:
                    slots[name] = obj.vertex_groups.new(name=name)
                slots[name].add([idx], weight, "REPLACE")
        for polygon in obj.data.polygons:
            polygon.use_smooth = len(polygon.vertices) <= 4
        obj["aura_role"] = "character-mesh"
        return obj

    def ellipsoid(label, centre, scale, joint, mat):
        mesh = bpy.data.meshes.new(label)
        bm = bmesh.new()
        try:
            bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=16, radius=1.)
            for v in bm.verts:
                v.co = Vector([x + s * y for x, s, y in zip(centre, scale, v.co)])
            bm.to_mesh(mesh)
        finally:
            bm.free()
        mesh.update()
        return bind(bpy.data.objects.new(label, mesh), [{joint: 1.}] * len(mesh.vertices), mat)

    for label, z, scale, joint, mat in [
        ("Kalça", .52, (.101, .062, .063), "kok", outfit),
        ("Gövde", .652, (cfg.shoulders * .50, .075, .137), "govde", outfit),
        ("Boyun", .825, (.036, .033, .048), "boyun", trim),
        ("Yüz", .922, (.061, .053, .078), "bas", skin),
    ]:
        ellipsoid(label, (0, 0, z * h), tuple(s * h for s in scale), joint, mat)
    footwear_style = getattr(cfg, "footwear", None)
    if footwear_style:
        from character_footwear_blender import CUFF, footwear, material_set, pitch_tracks
        shoe_materials = material_set(material, footwear_style)
        import character_trouser_blender as trousers
        trouser_materials = trousers.materials(material, outer, footwear_style)
    for side, direction in (("R", 1), ("L", -1)):
        wrist_z = arm_z - .89 * arm
        if articulated_hands:
            hand_mesh(bpy, bind, (direction * sh, 0., wrist_z), side, h, skin)
        else:
            ellipsoid(f"El.{side}", (direction * sh, 0., wrist_z - .035 * arm),
                      (.025 * h, .021 * h, .10 * arm), f"el.{side}", skin)
        if footwear_style:
            footwear(bpy, bind, h, direction * hip_x, side, footwear_style, shoe_materials)
        else:
            ellipsoid(f"Ayak.{side}", (direction * hip_x, -.027 * h, .033 * h),
                      (.044 * h, .082 * h, .033 * h), f"ayak.{side}", trim)
        ellipsoid(f"Göz.{side}", (.024 * h * direction, -.046 * h, .935 * h),
                  (.010 * h, .008 * h, .009 * h), "bas", trim)

    def continuous_sleeve(label, start, pivot, finish, radius, top, bottom):
        start_z, mid_z, end_z = start[2], pivot[2], finish[2]
        zone = .15 * (start_z - end_z)
        rings = (start_z, start_z - zone, mid_z + zone, mid_z + .5 * zone,
                 mid_z, mid_z - .5 * zone, mid_z - zone, end_z + zone, end_z)
        # Extend only the new portrait shoulder into the jacket and anchor its
        # first rings to the chest, instead of orbiting an isolated sleeve cap.
        anchored = label.startswith("Kol.") and getattr(cfg, "portrait", None)
        if anchored:
            rings = (start_z + .027*h, start_z + .013*h, start_z, start_z - .018*h, *rings[1:])
        tailored = label.startswith("Bacak.") and footwear_style
        if tailored:
            cuff_top, cuff_bottom, inner_x, inner_y = CUFF[footwear_style]
            hem_z = (cuff_bottom + .28*(cuff_top-cuff_bottom))*h
            taper_z = (cuff_top+.058)*h
            # Each shin ring and its cap ends inside the actual boot opening.
            rings = trousers.stations(start_z, mid_z, taper_z,
                (taper_z,(cuff_top+.048)*h,(cuff_top+.036)*h,(cuff_top+.024)*h,
                 (cuff_top+.012)*h,(cuff_top+.002)*h,cuff_top*h,(cuff_top*h+hem_z)/2,hem_z))
            slim = .82*h*min(inner_x,inner_y/.91)
        angles = trousers.ring_angles() if tailored else tuple(2*math.pi*i/20 for i in range(20))
        radial = len(angles)
        vertices, faces, weights, materials = [], [], [], []
        for index, z in enumerate(rings):
            r = radius * (.70 if index == len(rings) - 1 else .84 if index in {0, len(rings) - 2} else 1.)
            if tailored and z <= taper_z:
                fade = min(1.,max(0.,(z-(cuff_top+.002)*h)/(.056*h)))
                fade = fade*fade*(3.-2.*fade)
                r = slim+(radius*trousers.taper_scale(footwear_style)-slim)*fade
            w = min(1., max(0., .5 + (mid_z - z) / (2 * zone)))
            chest = (1., .82, .56, .22)[index] if anchored and index < 4 else 0.
            cx = start[0] * (1.-.30*chest)
            for angle in angles:
                if tailored and z>taper_z:
                    dx,dy = trousers.shape_ring(footwear_style, radius=radius, angle=angle, z=z,
                                                  top=start_z, knee=mid_z, taper=taper_z, h=h)
                else:
                    dx,dy = r*math.cos(angle), .91*r*math.sin(angle)
                vertices.append((cx+dx, start[1]+dy, z))
                weights.append({top: (1. - w)*(1.-chest), bottom: w*(1.-chest), "govde": chest})
        for ring in range(len(rings) - 1):
            for i in range(radial):
                a = ring * radial + i
                b = ring * radial + (i + 1) % radial
                faces.append((a, a + radial, b + radial, b))
                if tailored:
                    middle = (angles[i]+(angles[i+1] if i+1<radial else math.tau))*.5
                    materials.append(trousers.region(footwear_style, middle,
                                                     (rings[ring]+rings[ring+1])*.5,start_z,mid_z,taper_z))
        top_cap = len(vertices)
        vertices.append((start[0] * (.70 if anchored else 1.), start[1], rings[0]))
        weights.append({"govde": 1.} if anchored else {top: 1.})
        bottom_cap = len(vertices)
        vertices.append((finish[0], finish[1], rings[-1]))
        weights.append({bottom: 1.})
        for i in range(radial):
            other = (i + 1) % radial
            offset = (len(rings) - 1) * radial
            faces.extend(((top_cap, i, other), (bottom_cap, offset + other, offset + i)))
        mesh = bpy.data.meshes.new(label)
        mesh.from_pydata(vertices, [], faces)
        mesh.update()
        obj = bind(bpy.data.objects.new(label, mesh), weights, trouser_materials[0] if tailored else outfit)
        obj["aura_deform_region"] = True
        if tailored:
            obj["aura_tailored_cuff"] = label[-1]
            obj["aura_trouser_profile"] = footwear_style
            for mat in trouser_materials[1:]:
                mesh.materials.append(mat)
            for polygon, slot in zip(mesh.polygons, materials):
                polygon.material_index = slot

    for values in segment_geometry:
        continuous_sleeve(*values)

    scene.render.fps = 24
    rig.animation_data_create()

    motion = getattr(cfg, "motion", None)
    if motion:
        rig["aura_authored_motion_clip"] = motion["klip"]
        rig["aura_authored_motion_sha256"] = cfg.motion_sha

    def action(label, frames, curves):
        authored = motion is not None and motion["klip"] == label
        if authored:
            from story_motion_plan import action_data
            frames, curves = action_data(motion)
        timeline = bpy.data.actions.new(label)
        rig.animation_data.action = timeline
        timeline.use_fake_user = True
        for joint, eulers in curves.items():
            bone = rig.pose.bones[joint]
            bone.rotation_mode = "XYZ"
            for frame, euler in zip(frames, eulers):
                bone.rotation_euler = tuple(math.radians(angle) for angle in euler)
                bone.keyframe_insert(data_path="rotation_euler", frame=frame, group=joint)
            bone.rotation_euler = (0., 0., 0.)
        if authored:
            # Blender 4.3 exposes legacy F-curves. Later layered actions expose
            # the same curves through the slot's keyframe channelbag.
            if hasattr(timeline, "fcurves"):
                fcurves = list(timeline.fcurves)
            else:
                fcurves = []
                for layer in timeline.layers:
                    for strip in layer.strips:
                        bag = strip.channelbag(rig.animation_data.action_slot)
                        if bag is not None:
                            fcurves.extend(bag.fcurves)
            if not fcurves:
                raise ValueError("Hareketin düzenlenebilir eğrileri oluşturulamadı.")
            for curve in fcurves:
                for key in curve.keyframe_points:
                    key.interpolation = "LINEAR"
        return timeline

    still = (0., 0., 0.)
    wave = action("Selamlama", (1, 12, 19, 26, 34, 43), {
        "ustKol.R": (still, (0, 0, 133), (0, 0, 133), (0, 0, 133), (0, 0, 133), still),
        "onKol.R": (still, (0, 0, 38), (0, 0, -32), (0, 0, 38), (0, 0, -32), still),
    })
    action("Bekleme", (1, 23, 49), {"govde": (still, (2, 0, -2), still), "bas": (still, (-2, 0, 2), still)})
    action("Adım", (1, 13, 25, 37, 49), {
        "ustBacak.R": (still, (22, 0, 0), still, (-20, 0, 0), still),
        "altBacak.R": (still, (-44, 0, 0), still, (-8, 0, 0), still),
        "ustBacak.L": (still, (-20, 0, 0), still, (22, 0, 0), still),
        "altBacak.L": (still, (-8, 0, 0), still, (-44, 0, 0), still),
        **(pitch_tracks() if footwear_style else {}),
    })
    if articulated_hands:
        action("Kavrama", (1, 13, 26, 43), grip_curves())
    rig.animation_data.action = wave
    scene.frame_start, scene.frame_end = 1, max(49, motion["kareler"][-1]["kare"]) if motion else 49

    def track(obj, target):
        obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()

    for name, loc, energy, rgb, size in [
        ("Ana ışık", (2.3, -3., 3.3), 350, (1., .78, .62), 2.),
        ("Dolgu ışığı", (-2.0, -2.4, 1.9), 180, (.56, .78, 1.), 2.4),
        ("Kenar ışığı", (-1.2, 2.2, 2.7), 410, (.50, .89, 1.), 1.4),
    ]:
        data = bpy.data.lights.new(name, "AREA")
        data.energy, data.color, data.shape, data.size = energy, rgb, "DISK", size
        obj = bpy.data.objects.new(name, data)
        studio.objects.link(obj)
        obj.location = loc
        track(obj, (0, 0, h * .59))
    c = bpy.data.cameras.new("Portre kamerası")
    obj = bpy.data.objects.new(c.name, c)
    studio.objects.link(obj)
    obj.location = (1.35 * h, -2.6 * h, 1.08 * h)
    c.lens = 51
    track(obj, (0, 0, h * .51))
    scene.camera = obj
    scene.world = bpy.data.worlds.new("Stüdyo ortamı")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = (.027, .036, .048, 1)
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 16
    scene.cycles.use_denoising = False  # CPU portability for builds without OpenImageDenoise.
    scene.render.resolution_x, scene.render.resolution_y = 480, 540
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.frame_set(1)

    if portrait := getattr(cfg, "portrait", None):
        from character_portrait_blender import add_portrait
        add_portrait(character,rig,h,portrait,asset_id=getattr(cfg,"id",None),
                     recipe=getattr(cfg,"identity",None),recipe_sha=getattr(cfg,"identity_sha",None),
                     dialogue=getattr(cfg,"dialogue",None) is not None,iris_craft=getattr(cfg,"iris_craft",False),
                     eye_gaze=getattr(cfg,"eye_gaze",False),
                     brow_expression=getattr(cfg,"brow_expression",False),
                     lid_expression=getattr(cfg,"lid_expression",False),
                     face_craft=getattr(cfg,"face_craft",False))

    if wardrobe := getattr(cfg, "wardrobe", None):
        from character_wardrobe_blender import add_wardrobe
        add_wardrobe(character,rig,h,cfg.shoulders,wardrobe,
                     costume=getattr(cfg,"costume",None),costume_sha=getattr(cfg,"costume_sha",None))

    return scene, character, rig


def main(argv):
    cfg = arguments(argv)
    scene, character, rig = generate(cfg)
    out = cfg.output.resolve()
    out.mkdir(exist_ok=False)  # No overwriting a prior export directory.
    path_glb, path_blend = out / "aura-karakter.glb", out / "aura-karakter.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(path_blend))
    bpy.ops.object.select_all(action="DESELECT")
    for obj in character.objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.export_scene.gltf(filepath=str(path_glb), export_format="GLB", use_selection=True,
                              export_animations=True, export_animation_mode="ACTIONS", export_extras=True)
    if cfg.render:
        scene.frame_set(19)
        scene.render.filepath = str(out / "aura-karakter.png")
        bpy.ops.render.render(write_still=True)
    manifest = {
        "iş_akışı": "yerel-ağırlıklı-karakter-önizlemesi",
        "boy_m": cfg.height, "omuz_oranı": cfg.shoulders, "kol_oranı": cfg.arms, "palet": cfg.palette,
        "düzenlenebilir_kemik": len(rig.data.bones), "animasyonlar": ["Selamlama", "Bekleme", "Adım"],
        "harici_kaynak": False, "organik_otomatik_rig": False, "sss_glb_dosyasında_doğrulandı": False,
    }
    if cfg.portrait:
        manifest["portre_profili"] = cfg.portrait
    if cfg.articulated_hands:
        manifest["animasyonlar"].append("Kavrama")
        manifest["eklemli_el"] = True
    if cfg.footwear:
        manifest["ayakkabi"] = cfg.footwear
    if cfg.wardrobe:
        manifest["kiyafet"] = cfg.wardrobe
    (out / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])

