"""Native drawer actions, physically attached parts, bounded rails and portable closed state."""
import json
from pathlib import Path
import sys

import bpy
import bmesh
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from story_dialogue_glb import chunks
from story_bench_plan import BODY_PARTS,DRAWER_PARTS,drawer_levels,origin,carries_bench,verify_bench


def points(o,role):
    return [child for child in o.children if child.get("aura_bench_part")==role]


def verify_scene(config,native):
    scene=bpy.context.scene
    bpy.context.view_layer.update()
    bench=next(o for o in scene.objects if o.get("aura_bench_id")==config["id"])
    assert (bench.matrix_world.translation-Vector(origin(config))).length<.000003
    drawers={o["aura_bench_drawer"]:o for o in bench.children if "aura_bench_drawer" in o}
    assert len(drawers)==config["cekmece_sayisi"]
    assert {o.get("aura_bench_part") for o in bench.children if o.type=="MESH"}==BODY_PARTS
    expected=drawer_levels(config)
    for slot,o in drawers.items():
        assert abs(o.location.z-expected[slot-1])<.000003 and abs(o.location.y)<.000003
        assert {o["aura_bench_part"] for o in o.children}==DRAWER_PARTS
    if not native:return
    top=points(bench,"top")[0]
    assert abs(top.dimensions.x-config["genislik_cm"]/100.)<.000003
    for o in [*bench.children,*(c for d in drawers.values() for c in d.children)]:
        if o.type=="MESH":
            bm=bmesh.new()
            try:
                bm.from_mesh(o.data)
                assert all(e.is_manifold for e in bm.edges) and bm.calc_volume()>0.
            finally:bm.free()
    motion=config["acilim_cm"]/100.
    common={j:o.matrix_world.translation.copy() for j,o in drawers.items()}
    for slot,drawer in drawers.items():
        handle=points(drawer,"handle")[0]
        handle_neutral=handle.matrix_world.translation.copy()
        assert drawer.animation_data.action is None
        action=bpy.data.actions[f"Çekmece {slot} · aç ve kapat"]
        assert action.use_fake_user and list(action.frame_range)==[1.,49.]
        drawer.animation_data.action=action
        if hasattr(action,"slots"):drawer.animation_data.action_slot=action.slots[0]
        for frame,move in ((1,0.),(25,motion),(49,0.)):
            scene.frame_set(frame)
            bpy.context.view_layer.update()
            assert abs((handle_neutral-handle.matrix_world.translation).y-move)<.000003
            assert abs((common[slot]-drawer.matrix_world.translation).y-move)<.000003
            for j,other in drawers.items():
                if j!=slot:assert (other.matrix_world.translation-common[j]).length<.000003
        drawer.animation_data.action=None
        drawer.location.y=-2.*motion
        bpy.context.view_layer.update()
        assert abs((common[slot]-drawer.matrix_world.translation).y-motion)<.000003
        drawer.location.y=0.
        bpy.context.view_layer.update()


def verify(folder):
    manifest=json.loads((folder/"manifest.json").read_bytes())
    staged=[row for row in manifest["locations"] if "local_bench_plan" in row]
    assert len(staged)==1
    for row in manifest["locations"]:
        stem=folder/("mekan-"+row["id"])
        doc,_=chunks(stem.with_suffix(".glb").read_bytes())
        if row not in staged:
            assert not carries_bench(doc)
            continue
        entry=row["local_bench_plan"]
        config=entry["plan"]["tezgah"]
        result=verify_bench(doc,row,entry["plan"],entry["sha256"])
        assert len(result["drawers"])==config["cekmece_sayisi"]
        assert not doc.get("animations"),"Tezgâh eylemi onaysız biçimde GLB zamanına bağlandı."
        bpy.ops.wm.open_mainfile(filepath=str(stem.with_suffix(".blend")),use_scripts=False)
        verify_scene(config,True)
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(stem.with_suffix(".glb")))
        verify_scene(config,False)
        print(f"AURA_BENCH_OK: {row['id']}, {len(result['drawers'])} independent drawers, {config['acilim_cm']}cm bounded travel.")


if __name__=="__main__":
    verify(Path(sys.argv[sys.argv.index("--")+1]))
