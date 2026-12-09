"""Measure actual pairs of saved editable eyelid seams, independent of authoring."""
import argparse
import json
from pathlib import Path
import sys

from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).parent
sys.path[:0] = [str(HERE), str(HERE.parent / "scripts")]
from character_lid_attachment import FEATHER, JOIN, PROFILE, TAG
from story_character_lids import inspect_lids
from story_dialogue_glb import chunks
from verify_story_blink_craft_blender import bits, capture, optical_count, raster
from verify_story_lip_craft_blender import checked_file, digest, manifest, open_blend, require
from verify_story_oral_craft_blender import ear_topology

SELECTED = {"kisi-1", "kisi-11", "kisi-25"}
PROTECTED = {"face", "neck", "hair", "hair-lock", "eye", "iris", "iris-edge", "pupil",
             "eye-glint", "brow", "lash", "lip-upper", "lip-lower", "lip-seam"}


def sample_head(head):
    coords = [tuple(v.co) for v in head.data.vertices]
    head.data.calc_loop_triangles()
    faces = [tuple(face.vertices) for face in head.data.loop_triangles]
    bvh = BVHTree.FromPolygons(coords, faces, all_triangles=True)

    def sample(x, z):
        hit, *_ = bvh.ray_cast(Vector((x, -.55, z)), Vector((0., 1., 0.)), 1.)
        require(hit is not None, "Yeniden açılan yüzün fiziksel temas noktası eksik.")
        return hit.y

    return sample


def side_parts(scene):
    face, eyes = bits(scene)
    return face, {k: v for k, v in eyes.items() if k[1] in {"upper", "lower"}}


def read_seams(scene, marked):
    hall, eyes = side_parts(scene)
    g = sample_head(hall)
    height = max(v.co.z for v in hall.data.vertices) / .998
    data = {}
    report = {}
    for key, part in eyes.items():
        data[key] = capture(part)
        require((part.get(TAG) == PROFILE) == marked, "Yeniden açılan kapak onayı gelmedi.")
        require(part.parent.type == "ARMATURE" and any(m.type == "ARMATURE" for m in part.modifiers),
                "Göz kapağı özgün iskelete bağlı kalmadı.")
        before = data[key]["base"]
        gap = [[(y - g(x, z))/height for x, y, z in before[i*25:(i+1)*25]] for i in (8, 9)]
        if marked:
            require(max(abs(a-FEATHER) for a in gap[0]) < .00004 and
                    max(abs(a-JOIN) for a in gap[1]) < .00004,
                    "Gerçek rim dikişi tenin altına, komşu yumuşak bant ise öne oturmadı.")
        report[key] = gap
    return data, report


def unchanged(before,after):
    for k in ("faces","groups","weights","colors","materials"):
        require(before[k] == after[k], f"Kapak dikişi beklenmedik {k} değişikliği içeriyor.")
    require(before["deltas"].keys() == after["deltas"].keys(), "Eski üç gerçek kapak mimiği kayboldu.")
    base_a, base_b = before["base"], after["base"]
    require(len(base_a) == len(base_b) == 500, "Kapak düzenlenebilir kaynak ağını kaybetti.")
    moved = 0
    for i, (a, b) in enumerate(zip(base_a, base_b, strict=True)):
        band = (i % 250) // 25
        require(a[0] == b[0] and a[2] == b[2], "Rim göz açıklığı veya yatay geometriye yazdı.")
        if band < 7:
            require(a == b, "Hareketli kapak iç kesiti değişti.")
        elif abs(a[1]-b[1]) > .00003:
            moved += 1
        for label in before["deltas"]:
            u, v = before["deltas"][label][i], after["deltas"][label][i]
            require(all(abs((c-x)-(d-y)) < .00000028 for c,d,x,y in zip(u,v,a,b,strict=True)),
                    "Kapama/kısma/açma hareketi gerçek temel ağdan bağımsız değişti.")
    require(moved >= 80, "Görünür kapak çizgisi gerçek kaynak geometriyi değiştirmedi.")
    return moved


def portable(raw, is_marked, selected, tamper=False):
    doc, data = chunks(raw)
    nodes = doc["nodes"]
    tagged = [node for node in nodes if node.get("extras",{}).get(TAG) == PROFILE]
    require(len(tagged) == (4 if is_marked else 0), "GLB ten ve kapak onay sınırı değişti.")
    if not selected:
        return
    rig = next(node["extras"] for node in nodes if node.get("extras",{}).get("aura_lid_expression") == "goz-acikligi-1"
               and node.get("extras",{}).get("aura_lid_role") is None)
    require(inspect_lids(doc,data,nodes,rig,"goz-acikligi-1"), "Taşınabilir bağımsız kapak kontrolü geçmedi.")
    if not tamper:
        return
    for extra, field, alternate in ((tagged[0]["extras"],TAG,"uydurma"),
                                    (rig,"aura_face_craft",None),
                                    (tagged[0],"mesh",tagged[-1]["mesh"])):
        original = extra[field]
        try:
            extra[field] = alternate
            try:
                inspect_lids(doc,data,nodes,rig,"goz-acikligi-1")
            except ValueError:
                continue
            raise AssertionError(f"Yanlış kapak dikişi veya kapsam kabul edildi: {field}.")
        finally:
            extra[field] = original


def run(before,updated,old_limited,limited):
    rows = [manifest(p) for p in (before, updated, old_limited, limited)]
    require(rows[0].keys() == rows[1].keys() == rows[2].keys() == rows[3].keys() and len(rows[0]) == 25,
            "Aynı 25 özgün sahne kaynağı gerekli.")
    report = {}
    for role, base in rows[0].items():
        old = open_blend(checked_file(before,base,"blend")[0]).scene
        guard = (digest(old,PROTECTED), ear_topology(old))
        prior, old_gaps = read_seams(old, False)
        new = open_blend(checked_file(updated,rows[1][role],"blend")[0]).scene
        require(guard == (digest(new,PROTECTED), ear_topology(new)) and
                rows[1][role].get("local_hair_attachment") == base.get("local_hair_attachment"),
                "Onay dışı göz akı, göz kalemi, kaş, boyun, saç, kulak veya yüz değişti.")
        current, gaps = read_seams(new, True)
        result = {}
        for key in current:
            moves = unchanged(prior[key], current[key])
            result["-".join(key)] = {"noktalar": moves,
                "once_acik": sum(v < 0 for v in old_gaps[key][1]),
                "sonra_acik": sum(v < 0 for v in gaps[key][1]),
                "once_en_dis_mm_oran": round(min(old_gaps[key][1])*1000,4),
                "sonra_en_dis_mm_oran": round(min(gaps[key][1])*1000,4)}
        if role in {"kisi-11","kisi-25"}:
            for side in "LR":
                for look in (-1.,1.):
                    closed = optical_count(new, side, 1., look)
                    require(closed["optic"] == 0 and closed["lid"] >= 625,
                            "Düzeltilmiş dış çizgi gerçek tam kırpmayı bozdu.")
        report[role] = result
        old_small = open_blend(checked_file(old_limited,rows[2][role],"blend")[0]).scene
        untouched = digest(old_small,{"lid","lash"})
        new_small = open_blend(checked_file(limited,rows[3][role],"blend")[0]).scene
        if role not in SELECTED:
            require(digest(new_small,{"lid","lash"}) == untouched, "Çifte onay dışında kapak teni değişti.")
        else:
            approved, _ = read_seams(new_small, True)
            require(approved == current, "Aynı seçili oyuncu ayrık onayda farklı çıktı üretti.")
        portable(checked_file(updated,rows[1][role],"glb")[1],True,True,role=="kisi-25")
        portable(checked_file(limited,rows[3][role],"glb")[1],role in SELECTED,role in SELECTED or role=="kisi-16")
    return report


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    for flag in ("once","sonra","sinirli-once","sinirli-sonra"):
        cli.add_argument("--"+flag,type=Path,required=True)
    cli.add_argument("--render",type=Path)
    opt = cli.parse_args(sys.argv[sys.argv.index("--")+1:])
    report = run(opt.once,opt.sonra,opt.sinirli_once,opt.sinirli_sonra)
    if opt.render:
        opt.render.mkdir()
        for role in ("kisi-11","kisi-25"):
            for folder,label in ((opt.once,"old"),(opt.sonra,"new")):
                raster(folder,opt.render,role,label)
    print("AURA_LID_ATTACHMENT_BLENDER_OK: "+json.dumps(report,ensure_ascii=False))
