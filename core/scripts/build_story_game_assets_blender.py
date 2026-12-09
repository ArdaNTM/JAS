"""Batch-build an authored story's reviewed character specs and environment grayboxes.

This tool compiles bounded JSON facts; it neither interprets arbitrary scripts
nor claims to derive character designs from prose by itself.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
from pathlib import Path
import sys
from types import SimpleNamespace
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))

PALETTES = {"turkuaz", "mavi", "kil"}
PROPS = {"tabletlite","telsizcanta","saksilik","arsivkutusu","kulaklik","tasima","kamera","elFeneri","notDefteri","aletlik"}
LAYOUTS = {"entry", "workshop", "roof"}
TOKEN = re.compile(r"[a-z][a-z0-9-]{0,31}\Z")
CHAR_KEYS = {"id","name","role","location","prop","height","shoulders","arms","palette","goal"}
LOCATION_KEYS = {"id","label","kind","hook"}


STORY_PLAN_BYTES = 32_768
LEGACY_CAST_SIZE = 10
CAST_PACKAGE_BUDGET = 25
STORY_LOCATION_BUDGET = 3
APPROVED_CAST_SOURCE = "oyku-kaynagi-onayli.json"


def cast_anchor(index, count, expanded=False):
    """Stable editable indicators on the common floor, not collision or crowd AI."""
    if not expanded or count <= 4:
        return (index * .9 - 1.35, -1.3, .12)
    # Front two rows remain in view of the existing task corridor.
    depth = (-1.25, -2.08, -.42, .41, 1.24)[index // 5]
    return (round((index % 5 - 2) * .90, 3), depth, .12)


def require_story_roster(plan, manifest):
    """Verify every approved base field and order; optional native fields may coexist."""
    for k in ("title", "premise"):
        if manifest.get(k) != plan[k]:
            raise ValueError("Paket başlığı veya konusu onaylı öyküyle eşleşmiyor.")
    for group in ("characters", "locations"):
        rows=manifest.get(group)
        expected=plan[group]
        if (type(rows) is not list or len(rows) != len(expected)
            or any(type(row) is not dict or any(row.get(k)!=v for k,v in spec.items())
                   for row,spec in zip(rows,expected))):
            raise ValueError("Paket, onaylanan öykünün bütün karakter ve mekânlarını aynı sırada içermeli.")
    for loc in manifest["locations"]:
        if loc.get("cast_ids") != [actor["id"] for actor in plan["characters"] if actor["location"]==loc["id"]]:
            raise ValueError("Mekân oyuncuları onaylanan sıra ve kimliklerle eşleşmiyor.")


def fields(value, keys):
    if type(value) is not dict or set(value) != keys:
        raise ValueError(f"Beklenen alanlar: {', '.join(sorted(keys))}")
    return value


def strict_pairs(pairs):
    item = {}
    for key, value in pairs:
        if key in item:
            raise ValueError("Girdi yinelenen alan içeriyor.")
        item[key] = value
    return item


def bound_text(value, size):
    if type(value) is not str or not 1 <= len(value.strip()) <= size or any(
        ord(c) < 32 or 0x7F <= ord(c) <= 0x9F for c in value
    ):
        raise ValueError("Metin alanı boş, fazla uzun veya denetim karakteri içeriyor.")
    return value.strip()


def get_id(value):
    if type(value) is not str or not TOKEN.fullmatch(value):
        raise ValueError("Kimlik küçük Latin harfi, sayı ve kısa çizgiden oluşmalı.")
    return value


def one_of(value, options):
    if type(value) is not str or value not in options:
        raise ValueError("Desteklenmeyen görünüm veya mekân tipi.")
    return value


def bound_number(x, low, high):
    if type(x) not in (float, int) or not math.isfinite(x) or not low <= x <= high:
        raise ValueError("Karakter ölçüsü güvenli aralık dışında.")
    return float(x)


def parse_story(raw: bytes) -> dict[str, Any]:
    if not 1 <= len(raw) <= STORY_PLAN_BYTES:
        raise ValueError("Öykü paketi 32 KiB sınırını aşıyor veya boş.")
    story = fields(json.loads(raw.decode("utf-8"), object_pairs_hook=strict_pairs),
                   {"title", "premise", "characters", "locations"})
    out = {"title": bound_text(story["title"], 80), "premise": bound_text(story["premise"], 480),
           "locations": [], "characters": []}
    if type(story["characters"]) is not list or not 1 <= len(story["characters"]) <= CAST_PACKAGE_BUDGET:
        raise ValueError(f"Yerel üretim paketi başına 1–{CAST_PACKAGE_BUDGET} karakter desteklenir; liste kısaltılmadı.")
    if type(story["locations"]) is not list or not 1 <= len(story["locations"]) <= STORY_LOCATION_BUDGET:
        raise ValueError("Bir pakette en fazla 3 mekân üretilebilir.")
    location_ids: set[str] = set()
    for candidate in story["locations"]:
        x = fields(candidate, LOCATION_KEYS)
        key = get_id(x["id"])
        if key in location_ids:
            raise ValueError("Mekân kimlikleri farklı olmalı.")
        location_ids.add(key)
        out["locations"].append({"id": key, "label": bound_text(x["label"], 80),
                                 "kind": one_of(x["kind"], LAYOUTS), "hook": bound_text(x["hook"], 260)})
    cast_ids: set[str] = set()
    for candidate in story["characters"]:
        x = fields(candidate, CHAR_KEYS)
        key = get_id(x["id"])
        if key in cast_ids or get_id(x["location"]) not in location_ids:
            raise ValueError("Karakter kimliği veya mekân bağlantısı geçersiz.")
        cast_ids.add(key)
        out["characters"].append({
            "id": key, "name": bound_text(x["name"], 52), "role": bound_text(x["role"], 74),
            "location": get_id(x["location"]), "goal": bound_text(x["goal"], 180),
            "height": bound_number(x["height"], .8, 2.4), "shoulders": bound_number(x["shoulders"], .18, .33),
            "arms": bound_number(x["arms"], .26, .42), "palette": one_of(x["palette"], PALETTES),
            "prop": one_of(x["prop"], PROPS),
        })
    if {x["location"] for x in out["characters"]} != location_ids:
        raise ValueError("Her mekân en az bir karaktere bağlı olmalı.")
    return out


def box(collection, label, center, size, surface):
    import bmesh
    import bpy
    mesh = bpy.data.meshes.new(label)
    bm = bmesh.new()
    try:
        bmesh.ops.create_cube(bm, size=1.)
        for v in bm.verts:
            v.co = [p + s * q for p, s, q in zip(center, size, v.co)]
        bm.to_mesh(mesh)
    finally:
        bm.free()
    mesh.materials.append(surface)
    obj = bpy.data.objects.new(label, mesh)
    collection.objects.link(obj)
    return obj


# Fixed reviewed geometry recipes, in metres relative to a character's body,
# not interpreted from user-controlled scripts or arbitrary URLs.
ACCESSORIES = {
    "tabletlite": ("Saha tableti", (.14, .023, .18), "el.R", ((.0, -.015, 0, .108, .008, .132),)),
    "telsizcanta": ("Telsiz sırt çantası", (.24, .11, .28), "govde", ((-.06, .04, .18, .024, .025, .17),)),
    "saksilik": ("Tohum çantası", (.17, .11, .17), "el.R", ((0, 0, .08, .10, .09, .035),)),
    "arsivkutusu": ("Arşiv kutusu", (.23, .12, .15), "el.R", ((0, -.063, 0, .11, .008, .047),)),
    "kulaklik": ("Akustik kulaklık", (.18, .026, .024), "bas", ((-.092, 0, -.042, .038, .04, .086),(.092, 0, -.042, .038, .04, .086))),
    "tasima": ("Taşıma kutusu", (.28, .19, .19), "el.R", ((0, 0, .12, .18, .05, .043),)),
    "kamera": ("Kayıt makinesi", (.17, .10, .105), "el.R", ((0, -.08, .01, .073, .09, .069),(0, .0, .068, .075, .05, .033))),
    "elFeneri": ("El feneri", (.065, .20, .07), "el.R", ((0, -.105, 0, .098, .035, .09),)),
    "notDefteri": ("Saha defteri", (.12, .029, .19), "el.R", ((0, -.018, -.057, .118, .01, .018),)),
    "aletlik": ("Düzenleme aletliği", (.26, .103, .105), "kok", ((-.065, -.055, 0, .04, .012, .09),(0, -.055, 0, .04, .012, .09),(.065, -.055, 0, .04, .012, .09))),
}


def add_accessory(asset, collection, rig):
    from create_deformable_character_blender import material
    label, dimensions, bone_name, details = ACCESSORIES[asset["prop"]]
    bone = rig.data.bones[bone_name]
    p = bone.head_local.lerp(bone.tail_local, .6)
    p.y += -.075 if bone_name != "govde" else .102
    if bone_name == "bas":
        p.z += .01
    base = material(f"{label} · ana", (.10, .123, .17, 1.))
    highlight = material(f"{label} · ayrıntı", (.55, .28, .08, 1.))
    objects = [box(collection, label, p, dimensions, base)]
    for idx, (x, y, z, a, b, c) in enumerate(details, 1):
        objects.append(box(collection, f"{label} ayrıntı {idx}", (p.x + x, p.y + y, p.z + z), (a, b, c), highlight))
    for obj in objects:
        obj.parent = rig
        modifier = obj.modifiers.new("Aksesuar kemiği", "ARMATURE")
        modifier.object = rig
        vg = obj.vertex_groups.new(name=bone_name)
        vg.add(list(range(len(obj.data.vertices))), 1., "REPLACE")
        obj["aura_accessory_id"] = asset["prop"]


def export_gltf(filepath, *, zero_origin=False):
    import bpy
    bpy.ops.export_scene.gltf(filepath=str(filepath), export_format="GLB", use_selection=True,
                              export_animations=True, export_animation_mode="ACTIONS", export_extras=True,
                              export_anim_slide_to_zero=zero_origin)


def save_character(asset, target, *, wardrobe, footwear, articulated_hands=False, motion=None, motion_sha=None,
                   costume=None,costume_sha=None,identity=None,identity_sha=None,dialogue=None,dialogue_sha=None,iris_craft=False,eye_gaze=False,brow_expression=False,lid_expression=False,face_craft=False):
    import bpy
    from create_deformable_character_blender import generate
    from character_portrait_blender import PALETTE_PROFILE
    scene, content, rig = generate(SimpleNamespace(**asset, portrait=PALETTE_PROFILE[asset["palette"]],
                                                       wardrobe=wardrobe, footwear=footwear, articulated_hands=articulated_hands,
                                                       motion=motion, motion_sha=motion_sha,
                                                       costume=costume,costume_sha=costume_sha,
                                                       identity=identity,identity_sha=identity_sha,dialogue=dialogue,iris_craft=iris_craft,eye_gaze=eye_gaze,brow_expression=brow_expression,lid_expression=lid_expression,face_craft=face_craft))
    rig["aura_story_id"] = asset["id"]
    rig["aura_location_id"] = asset["location"]
    rig["aura_character_name"] = asset["name"]
    rig["aura_story_role"] = asset["role"]
    add_accessory(asset, content, rig)
    if dialogue:
        from character_dialogue_blender import key_dialogue
        key_dialogue(content.objects,dialogue)
        rig["aura_authored_dialogue_sha256"]=dialogue_sha
        scene.frame_end=max(scene.frame_end,dialogue["kareler"][-1]["kare"])
        scene.frame_set(1)
    bpy.ops.wm.save_as_mainfile(filepath=str(target.with_suffix(".blend")))
    bpy.ops.object.select_all(action="DESELECT")
    for item in content.objects:
        item.select_set(True)
    bpy.context.view_layer.objects.active = rig
    # Keep authored frame numbers in Blender; Godot time zero must be frame 1.
    export_gltf(target.with_suffix(".glb"), zero_origin=motion is not None or dialogue is not None)
    if dialogue:
        from story_dialogue_glb import native_dialogue
        glb=target.with_suffix(".glb")
        glb.write_bytes(native_dialogue(glb.read_bytes(),dialogue))
    from story_hair_attachment_receipt import hair_fit_receipt
    return hair_fit_receipt(rig) if face_craft else None



# Each reviewed layout is a distinct editable graybox (not a finished level).
# box tuples: label, position in metres, width/depth/height, material category.
ENVIRONMENT = {
    "entry": [
        ("Peron döşemesi", (0,0,.05), (10,6,.10), 0), ("Arka duvar", (0,2.9,1.55), (10,.20,3.1), 0),
        ("Duyuru panosu", (-.9,2.72,2.0), (2.3,.18,.88), 1), ("Giriş sütunu sol", (-3,-.75,1.35), (.32,.35,2.7), 2),
        ("Giriş sütunu sağ", (3,-.75,1.35), (.32,.35,2.7), 2), ("Bank", (2.5,1.4,.49), (2.3,.62,.20), 2),
        ("Peron şeridi", (0,-2.54,.11), (9.5,.18,.05), 1),
    ],
    "workshop": [
        ("Atölye döşemesi", (0,0,.05), (7.5,5,.10), 0), ("Arka panel", (0,2.4,1.45), (7.5,.20,2.9), 0),
        ("Sinyal tezgâhı", (-1.4,.5,.58), (2.0,1.0,1.04), 2), ("Test göstergesi", (-1.4,.7,1.49), (.82,.26,.48), 1),
        ("Bakım rafı", (2.15,1.75,.95), (1.66,.57,1.8), 2), ("Çekmece", (2.15,1.36,.73), (1.35,.26,.29), 1),
    ],
    "roof": [
        ("Çatı döşemesi", (0,0,.05), (8.0,7.0,.10), 0), ("Parapet", (0,3.4,.65), (8,.20,1.30), 0),
        ("Sera yatağı sol", (-2.1,.4,.40), (2.1,1.21,.70), 2), ("Sera yatağı sağ", (2.1,.4,.40), (2.1,1.21,.70), 2),
        ("Anten direği", (0,2.4,1.53), (.15,.15,2.96), 1), ("Anten kolu", (0,2.4,2.65), (1.62,.16,.17), 1),
        ("Gözlem kutusu", (-1.30,1.5,.545), (.46,.4,.99), 2),
    ],
}


def save_layout(location, cast, target, detail=False, lighting=None, garden=None, staging=None, staging_sha=None, staging_ordinal=None, practical=None, practical_sha=None, bench=None, bench_sha=None, wall_rack=None, wall_rack_sha=None, route_step=None, route_index=None, route_sha=None, route_player=None, expanded_cast=False, route_plan=None, trim=None, trim_sha=None):
    import bpy
    from create_deformable_character_blender import material
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    col = bpy.data.collections.new(location["label"])
    scene.collection.children.link(col)
    surfaces = [material(label, color) for label, color in [
        ("Yapı", (.10,.14,.18,1)), ("Etkileşim işareti", (.58,.31,.10,1)), ("Donatı", (.10,.24,.25,1)),
    ]]
    GROUP = bpy.data.objects.new(location["label"], None)
    GROUP["aura_location_id"] = location["id"]
    col.objects.link(GROUP)
    base_objects = []
    for label, xyz, size, shade in ENVIRONMENT[location["kind"]]:
        mesh = box(col, label, xyz, size, surfaces[shade])
        mesh.parent = GROUP
        base_objects.append((mesh, shade))
    if detail:
        from story_environment_detail import art_direct_layout
        art_direct_layout(scene, col, GROUP, location["kind"], base_objects, box, garden=garden,wall_rack=wall_rack is not None)
    if lighting:
        from story_environment_lighting import set_art_direction
        collection = bpy.data.collections["Yerel önizleme (GLB dışında)"]
        cameras = set_art_direction(scene, collection, location["kind"], lighting)
    if practical:
        from story_practical_light_blender import lamps
        lamps(scene,col,GROUP,practical,practical_sha,box)
    if bench:
        from story_bench_blender import build_bench
        build_bench(scene,col,GROUP,bench,bench_sha,box)
    if wall_rack:
        from story_wall_rack_blender import build_rack
        build_rack(scene,col,GROUP,wall_rack,wall_rack_sha,box)
    if trim:
        from story_station_trim_blender import build_trim
        build_trim(scene,col,GROUP,trim,trim_sha)
    if route_step:
        from story_quest_route_blender import mount,mount_passages
        mount(col,GROUP,route_step,route_index,route_sha,cast,staging,route_player,expanded=expanded_cast)
        if route_plan and route_plan["surum"]==4:
            mount_passages(col,GROUP,location["id"],route_plan,route_sha)
    positions={}
    if staging:
        from story_staging_blender import authored_shot
        authored_shot(scene,col,GROUP,staging,staging_sha,staging_ordinal)
        positions={actor["karakter"]:actor for actor in staging["oyuncular"]}
    for index, person in enumerate(cast):
        x = bpy.data.objects.new(f'{person["name"]} başlangıcı', None)
        x.empty_display_type = "ARROWS"
        if staging:
            import math
            from story_staging_plan import FLOOR_CM
            spot=positions[person["id"]]
            x.location=(spot["x_cm"]/100.,spot["y_cm"]/100.,FLOOR_CM/100.)
            x.rotation_euler.z=math.radians(spot["yon"])
            x["aura_actor_facing"]=spot["yon"]
        else:
            x.location = cast_anchor(index,len(cast),expanded_cast)
        x["aura_character_id"] = person["id"]
        x.parent = GROUP
        col.objects.link(x)
    for obj in col.objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = GROUP
    bpy.ops.wm.save_as_mainfile(filepath=str(target.with_suffix(".blend")))
    if lighting:
        # Keep editor-only scene metadata out of export_extras as well as objects.
        del scene["aura_lighting_profile"]
    try:
        export_gltf(target.with_suffix(".glb"))
    finally:
        if lighting:
            scene["aura_lighting_profile"] = lighting
    if lighting:
        from story_environment_lighting import render_views
        return render_views(scene, cameras, target)
    return None


def record(out, stem):
    records = {}
    for ext in (".blend", ".glb"):
        p = out / (stem + ext)
        with p.open("rb") as reader:
            digest = hashlib.file_digest(reader, "sha256").hexdigest()
        records[ext[1:]] = {"file": p.name, "bytes": p.stat().st_size, "sha256": digest}
    return records


def main(argv):
    parser = argparse.ArgumentParser(description="Onaya alınmış yerel öykü planından düzenlenebilir GLB/.blend paketi çıkar.")
    parser.add_argument("--brief", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--articulated-hands", "--eklemli-eller", action="store_true", help="Karakterlere parmak iskeleti ve kavrama klibi ekle")
    parser.add_argument("--peron-kaplama-plani",type=Path)
    parser.add_argument("--peron-kaplama-onayi")
    parser.add_argument("--ayrintili-mekan", action="store_true", help="Yerel dokular ve ayrıntı geometrisi ekle.")
    from story_environment_lighting import PROFILES
    parser.add_argument("--sahne-isigi", choices=PROFILES, help="Ayrıntılı mekânda ışık varyantı ve iki inceleme karesi üret.")
    parser.add_argument("--bahce-plani", type=Path, help="İncelenen Türkçe çatı bahçesi planı.")
    parser.add_argument("--bahce-onayi", help="Bahçe planının SHA-256 onay izi.")
    parser.add_argument("--hareket-plani", type=Path, help="İncelenen karakter hareket planı.")
    parser.add_argument("--hareket-onayi", help="Hareket planının SHA-256 onay izi.")
    parser.add_argument("--kiyafet-plani",type=Path,help="İncelenen karakter kıyafetleri.")
    parser.add_argument("--kiyafet-onayi",help="Kıyafet planının SHA-256 onay izi.")
    parser.add_argument("--portre-plani",type=Path,help="İncelenen özgün karakter portreleri.")
    parser.add_argument("--portre-onayi",help="Portre planının SHA-256 onay izi.")
    parser.add_argument("--diyalog-plani",type=Path,help="İncelenen karakter ağız anahtarları.")
    parser.add_argument("--diyalog-onayi",help="Diyalog planının SHA-256 onay izi.")
    parser.add_argument("--ayrintili-iris",action="append",default=[],help="Ayrıntılı iris üretilecek özgün karakter kimliği.")
    parser.add_argument("--bakis",action="append",default=[],help="Düzenlenebilir bakış hedefleri eklenecek özgün karakter kimliği.")
    parser.add_argument("--kas-mimigi",action="append",default=[],help="Bağımsız kaş mimikleri eklenecek özgün karakter kimliği.")
    parser.add_argument("--portre-secenekleri",type=Path,help="Ayrıca onaylanan Sürüm 3 yüz işçiliği makbuzu.")
    parser.add_argument("--portre-secenek-onayi",help="Portre seçenek dosyasının tam SHA-256 izi.")
    parser.add_argument("--yuz-isciligi",action="append",default=[],help="Ten ve yüz mimikleri için onaylı tek v2 portre kimliği.")
    parser.add_argument("--goz-ifadesi",action="append",default=[],help="Bağımsız göz açıklığı eklenecek özgün karakter kimliği.")
    parser.add_argument("--mizansen-plani",type=Path,help="İncelenen yerel oyuncu yerleşimi ve kamera planı.")
    parser.add_argument("--mizansen-onayi",help="Mizansen planının SHA-256 onay izi.")
    parser.add_argument("--isik-plani",type=Path,help="İncelenen yerel lamba yerleşimi.")
    parser.add_argument("--isik-onayi",help="Işık planının SHA-256 onay izi.")
    parser.add_argument("--tezgah-plani",type=Path,help="İncelenen yerel atölye tezgâhı.")
    parser.add_argument("--tezgah-onayi",help="Tezgâh planının SHA-256 onay izi.")
    parser.add_argument("--duvar-rafi-plani",type=Path,help="İncelenen yerel modüler duvar rafı.")
    parser.add_argument("--duvar-rafi-onayi",help="Duvar rafı planının SHA-256 onay izi.")
    parser.add_argument("--gorev-rotasi-plani",type=Path,help="İncelenen çevrimdışı görev rotası.")
    parser.add_argument("--gorev-rotasi-onayi",help="Görev rotasının SHA-256 onay izi.")
    cfg = parser.parse_args(argv)
    if cfg.sahne_isigi and not cfg.ayrintili_mekan:
        parser.error("--sahne-isigi için --ayrintili-mekan da gerekli.")
    with cfg.brief.open("rb") as source:
        raw = source.read(STORY_PLAN_BYTES+1)
    plan = parse_story(raw)
    expanded_cast=len(plan["characters"])>LEGACY_CAST_SIZE
    garden = None
    garden_sha = None
    if cfg.bahce_plani or cfg.bahce_onayi is not None:
        if not (cfg.bahce_plani and cfg.bahce_onayi and cfg.ayrintili_mekan):
            parser.error("Bahçe için --ayrintili-mekan, --bahce-plani ve --bahce-onayi birlikte gerekli.")
        from story_garden_plan import read_garden
        garden,_,garden_sha=read_garden(cfg.bahce_plani,plan["locations"],approved_sha=cfg.bahce_onayi)
    motion = motion_sha = None
    if cfg.hareket_plani or cfg.hareket_onayi is not None:
        if not (cfg.hareket_plani and cfg.hareket_onayi):
            parser.error("--hareket-plani ve --hareket-onayi birlikte gerekli.")
        from story_motion_plan import read_motion
        motion,_,motion_sha = read_motion(cfg.hareket_plani,plan["characters"],approved_sha=cfg.hareket_onayi)
    costumes = {}
    costume_sha = None
    if cfg.kiyafet_plani or cfg.kiyafet_onayi is not None:
        if not (cfg.kiyafet_plani and cfg.kiyafet_onayi):
            parser.error("--kiyafet-plani ve --kiyafet-onayi birlikte gerekli.")
        from story_costume_plan import read_costume
        job,_,costume_sha=read_costume(cfg.kiyafet_plani,plan["characters"],approved_sha=cfg.kiyafet_onayi)
        costumes={item["karakter"]:item for item in job["kiyafetler"]}
    identities={}
    identity_job=identity_raw=identity_sha=None
    if cfg.portre_plani or cfg.portre_onayi is not None:
        if not (cfg.portre_plani and cfg.portre_onayi):
            parser.error("--portre-plani ve --portre-onayi birlikte gerekli.")
        from story_portrait_plan import read_portraits
        identity_job,identity_raw,identity_sha=read_portraits(cfg.portre_plani,plan["characters"],approved_sha=cfg.portre_onayi)
        identities={item["karakter"]:item for item in identity_job["portreler"]}
    from story_character_face_craft import PROFILE as FACE_PROFILE, selected_face, selected_faces
    from story_portrait_options import (FACE_OPTIONS_SOURCE, FACE_PORTRAIT_SOURCE, FACE_REVIEW_RECORD,
        face_review_record, read_portrait_options_source)
    options=options_raw=options_sha=None
    if cfg.portre_secenekleri or cfg.portre_secenek_onayi is not None:
        if not (cfg.portre_secenekleri and cfg.portre_secenek_onayi and identity_job):
            parser.error("Yüz işçiliği grubunda portre planı, seçenek dosyası ve ayrı onay izleri birlikte gerekli.")
        if cfg.ayrintili_iris or cfg.bakis or cfg.kas_mimigi or cfg.goz_ifadesi or cfg.yuz_isciligi:
            parser.error("Ayrı onaylı yüz işçiliği seçimi ile tek tek bayrakları birlikte kullanma.")
        options,options_raw,options_sha=read_portrait_options_source(
            cfg.portre_secenekleri,identity_job,story_sha=hashlib.sha256(raw).hexdigest(),
            portrait_sha=identity_sha,approved_sha=cfg.portre_secenek_onayi)
        if options["surum"]!=3:
            parser.error("Blender'a ayrı yüz işçiliği makbuzu yalnız Sürüm 3 ile aktarılır.")
        cfg.ayrintili_iris=options["ayrintili_iris"]
        cfg.bakis=options["yatay_bakis"]
        cfg.kas_mimigi=options["kas_mimigi"]
        cfg.goz_ifadesi=options["goz_ifadesi"]
        crafted_faces=selected_faces(options["yuz_isciligi"],identities)
    else:
        single=selected_face(cfg.yuz_isciligi,identities)
        crafted_faces=(single,) if single else ()
    dialogue=dialogue_sha=None
    if cfg.diyalog_plani or cfg.diyalog_onayi is not None:
        if not (cfg.diyalog_plani and cfg.diyalog_onayi):
            parser.error("--diyalog-plani ve --diyalog-onayi birlikte gerekli.")
        from story_dialogue_plan import read_dialogue
        dialogue,_,dialogue_sha=read_dialogue(cfg.diyalog_plani,plan["characters"],approved_sha=cfg.diyalog_onayi)
    iris_actors=set(cfg.ayrintili_iris)
    if len(iris_actors)!=len(cfg.ayrintili_iris) or not iris_actors<={r["id"] for r in plan["characters"]}:
        parser.error("Ayrıntılı iris için öyküdeki farklı karakter kimliklerini seç.")
    from story_character_gaze import GAZE_PROFILE, selected_actors
    gaze_actors=selected_actors(cfg.bakis,plan["characters"])
    from story_character_brows import BROW_PROFILE, select_brow_cast
    brow_actors=select_brow_cast(cfg.kas_mimigi,plan["characters"])
    from story_character_lids import LID_PROFILE, select_lid_cast
    lid_actors=select_lid_cast(cfg.goz_ifadesi,plan["characters"])
    staging=staging_sha=None
    if cfg.mizansen_plani or cfg.mizansen_onayi is not None:
        if not (cfg.mizansen_plani and cfg.mizansen_onayi):
            parser.error("--mizansen-plani ve --mizansen-onayi birlikte gerekli.")
        from story_staging_plan import read_staging
        staging,_,staging_sha=read_staging(cfg.mizansen_plani,plan["locations"],plan["characters"],
                                           approved_sha=cfg.mizansen_onayi)
    practical=practical_sha=None
    if cfg.isik_plani or cfg.isik_onayi is not None:
        if not (cfg.isik_plani and cfg.isik_onayi):
            parser.error("--isik-plani ve --isik-onayi birlikte gerekli.")
        from story_practical_light_plan import read_lights,placement
        from story_staging_plan import staged_rooms
        practical,_,practical_sha=read_lights(cfg.isik_plani,plan["locations"],approved_sha=cfg.isik_onayi)
        cast=[a for a in plan["characters"] if a["location"]==practical["mekan"]]
        local_stage=next((room for room in staged_rooms(staging) if room["mekan"]==practical["mekan"]),None)
        placement(practical,cast,local_stage,expanded=expanded_cast)
    bench=bench_sha=None
    if cfg.tezgah_plani or cfg.tezgah_onayi is not None:
        if not (cfg.tezgah_plani and cfg.tezgah_onayi):
            parser.error("--tezgah-plani ve --tezgah-onayi birlikte gerekli.")
        from story_bench_plan import read_bench,accept_lamp_clearance
        bench,_,bench_sha=read_bench(cfg.tezgah_plani,plan["locations"],approved_sha=cfg.tezgah_onayi)
        accept_lamp_clearance(bench,practical)
    wall_rack=wall_rack_sha=None
    if cfg.duvar_rafi_plani or cfg.duvar_rafi_onayi is not None:
        if not (cfg.duvar_rafi_plani and cfg.duvar_rafi_onayi):
            parser.error("--duvar-rafi-plani ve --duvar-rafi-onayi birlikte gerekli.")
        from story_wall_rack_plan import read_rack
        wall_rack,_,wall_rack_sha=read_rack(cfg.duvar_rafi_plani,plan["locations"],approved_sha=cfg.duvar_rafi_onayi)
    trim=trim_raw=trim_sha=None
    from story_station_trim_plan import read_trim, SOURCE as TRIM_SOURCE, META as TRIM_META
    if cfg.peron_kaplama_plani or cfg.peron_kaplama_onayi is not None:
        if not (cfg.peron_kaplama_plani and cfg.peron_kaplama_onayi and cfg.ayrintili_mekan):
            parser.error('Kaplama için ayrıntılı mekân ve iki kaplama bayrağı gerekli.')
        trim,trim_raw,trim_sha=read_trim(cfg.peron_kaplama_plani,plan['locations'],hashlib.sha256(raw).hexdigest(),cfg.peron_kaplama_onayi)
    route=route_raw=route_sha=None
    if cfg.gorev_rotasi_plani or cfg.gorev_rotasi_onayi is not None:
        if not (cfg.gorev_rotasi_plani and cfg.gorev_rotasi_onayi):
            parser.error("--gorev-rotasi-plani ve --gorev-rotasi-onayi birlikte gerekli.")
        from story_quest_route_plan import read_route
        route,route_raw,route_sha=read_route(cfg.gorev_rotasi_plani,plan["locations"],plan["characters"],
                                     approved_sha=cfg.gorev_rotasi_onayi)
    from story_quest_route_plan import check_route_positions
    check_route_positions(route,plan["characters"],staging,expanded=expanded_cast)
    root = cfg.output.resolve()
    root.mkdir(exist_ok=False)
    if trim is not None:
        (root/TRIM_SOURCE).write_bytes(trim_raw)
    manifest = {
        "title": plan["title"], "premise": plan["premise"], "brief_sha256": hashlib.sha256(raw).hexdigest(),
        "mode": "parametric-game-blockout", "organic_generation": False, "external_upload": False,
        "characters": [], "locations": [],
    }
    if options is not None:
        manifest[FACE_REVIEW_RECORD]=face_review_record(options,options_sha)
        for name,value in ((FACE_OPTIONS_SOURCE,options_raw),(FACE_PORTRAIT_SOURCE,identity_raw)):
            with (root/name).open("xb") as writer:
                writer.write(value)
    if expanded_cast:
        manifest["local_cast_profile"]="roster-25-v1"
        with (root/APPROVED_CAST_SOURCE).open("xb") as writer:
            writer.write(raw)
    from story_quest_route_plan import V3_APPROVED_SOURCE,route_record
    steps={step["mekan"]:(i,step) for i,step in enumerate(route["adimlar"])} if route else {}
    if route:
        manifest["local_quest_route"]=route_record(route,route_sha)
        if route["surum"]>=3:
            # Keep the exact approved input, not a reconstruction of its JSON.
            with (root/V3_APPROVED_SOURCE).open("xb") as writer:
                writer.write(route_raw)
    from story_staging_plan import montage_record, staged_rooms
    staged_by_room={item["mekan"]:(order,item) for order,item in enumerate(staged_rooms(staging))}
    if montage:=montage_record(staging,staging_sha):manifest["local_staging_montage"]=montage
    from character_wardrobe_blender import LAYOUT_WARDROBE
    from character_footwear_blender import BY_WARDROBE
    layout_by_id = {location["id"]: location["kind"] for location in plan["locations"]}
    for asset in plan["characters"]:
        stem = "karakter-" + asset["id"]
        costume=costumes.get(asset["id"])
        identity=identities.get(asset["id"])
        wardrobe=costume["kiyafet"] if costume else LAYOUT_WARDROBE[layout_by_id[asset["location"]]]
        footwear = BY_WARDROBE[wardrobe]
        custom_motion = motion if motion and motion["karakter"]==asset["id"] else None
        local_dialogue=dialogue if dialogue and dialogue["karakter"]==asset["id"] else None
        hair_attachment=save_character(asset, root / stem, wardrobe=wardrobe, footwear=footwear, articulated_hands=cfg.articulated_hands,
                       motion=custom_motion, motion_sha=motion_sha if custom_motion else None,
                       costume=costume,costume_sha=costume_sha if costume else None,
                       identity=identity,identity_sha=identity_sha if identity else None,
                       dialogue=local_dialogue,dialogue_sha=dialogue_sha if local_dialogue else None,iris_craft=asset["id"] in iris_actors,
                       eye_gaze=asset["id"] in gaze_actors,
                       brow_expression=asset["id"] in brow_actors,
                       lid_expression=asset["id"] in lid_actors,face_craft=asset["id"] in crafted_faces)
        row = {**asset, "wardrobe": wardrobe, "footwear": footwear, "files": record(root, stem)}
        if hair_attachment is not None:row["local_hair_attachment"]=hair_attachment
        if custom_motion:
            row["local_motion_plan"] = {"sha256": motion_sha, "plan": custom_motion}
        if costume:
            row["local_costume_plan"]={"sha256":costume_sha,"plan":costume}
        if identity:
            row["local_portrait_plan"]={"sha256":identity_sha,"plan":identity}
        if local_dialogue:
            row["local_dialogue_plan"]={"sha256":dialogue_sha,"plan":local_dialogue}
        if asset["id"] in iris_actors:row["local_iris_detail"]="radial-pigment-1"
        if asset["id"] in gaze_actors:row["local_eye_gaze"]=GAZE_PROFILE
        if asset["id"] in brow_actors:row["local_brow_expression"]=BROW_PROFILE
        if asset["id"] in crafted_faces:row["local_face_craft"]=FACE_PROFILE
        if asset["id"] in lid_actors:row["local_lid_expression"]=LID_PROFILE
        manifest["characters"].append(row)
    for location in plan["locations"]:
        stem = "mekan-" + location["id"]
        cast = [c for c in plan["characters"] if c["location"] == location["id"]]
        custom = garden if garden and garden["mekan"] == location["id"] else None
        order,authored_staging=staged_by_room.get(location["id"],(None,None))
        authored_lamps=practical if practical and practical["mekan"]==location["id"] else None
        authored_bench=bench if bench and bench["mekan"]==location["id"] else None
        authored_rack=wall_rack if wall_rack and wall_rack["mekan"]==location["id"] else None
        authored_trim=trim if trim and trim["mekan"]==location["id"] else None
        route_index,route_step=steps.get(location["id"],(None,None))
        shots = save_layout(location, cast, root / stem, detail=cfg.ayrintili_mekan,
                            lighting=cfg.sahne_isigi, garden=custom,staging=authored_staging,staging_sha=staging_sha,
                            staging_ordinal=order if montage else None,practical=authored_lamps,practical_sha=practical_sha,bench=authored_bench,bench_sha=bench_sha,wall_rack=authored_rack,wall_rack_sha=wall_rack_sha,
                            route_step=route_step,route_index=route_index,route_sha=route_sha,
                            route_player=route.get("oyuncu") if route else None,expanded_cast=expanded_cast,route_plan=route,trim=authored_trim,trim_sha=trim_sha)
        row = {**location, "cast_ids": [x["id"] for x in cast], "files": record(root, stem)}
        if authored_trim:row[TRIM_META]={"sha256":trim_sha,"plan":authored_trim}
        if authored_rack:row["local_wall_rack_plan"]={"sha256":wall_rack_sha,"plan":authored_rack}
        if authored_bench:row["local_bench_plan"]={"sha256":bench_sha,"plan":authored_bench}
        if authored_lamps:row["local_practical_light_plan"]={"sha256":practical_sha,"plan":authored_lamps}
        if authored_staging:row["local_staging_plan"]={"sha256":staging_sha,"plan":authored_staging}
        if custom:
            row["local_garden_plan"] = {"sha256": garden_sha, "plan": custom}
        if shots:
            row["local_scene_review"] = {"lighting": cfg.sahne_isigi, "shots": shots}
        manifest["locations"].append(row)
    if cfg.articulated_hands:
        manifest["articulated_hands"] = True
    (root / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])

