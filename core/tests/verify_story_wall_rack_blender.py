"""Native backplate, material choices, real closed mesh parts and independent bin actions."""
import json
from pathlib import Path
import sys

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from story_dialogue_glb import chunks
from story_wall_rack_plan import FRAME, BIN_PARTS, MODULE_PARTS, TRAVEL, module_positions, rack_origin, carries_rack, verify_rack


def inspect(rack,native,detailed):
    scene=bpy.context.scene
    kit=next(o for o in scene.objects if o.get("aura_wall_rack_id")==rack["id"])
    assert (kit.matrix_world.translation-Vector(rack_origin(rack))).length<.000003
    modules={o["aura_rack_slot"]:o for o in kit.children if "aura_rack_module" in o}
    bins={o["aura_rack_bin"]:o for o in scene.objects if "aura_rack_bin" in o}
    assert set(bins)=={i for i,k in enumerate(rack["moduller"],1) if k=="saklama"}
    assert {o["aura_rack_piece"] for o in kit.children if o.type=="MESH"}==FRAME
    if detailed:
        assert not any(o.name.startswith(("Alet paneli dikmesi","Takım yuvası")) for o in scene.objects)
        assert any(o.name.startswith("Bakım rafı tablası") for o in scene.objects)
        assert any(o.name.startswith("Pencere altlığı") for o in scene.objects)
    for i,(kind,x,_) in enumerate(module_positions(rack),1):
        m=modules[i]
        assert m.get("aura_rack_module")==kind and abs(m.location.x-x)<.000003
        assert {o["aura_rack_piece"] for o in m.children if o.type=="MESH"}==MODULE_PARTS[kind]
        if i in bins:
            assert (bins[i].location-Vector((0,-.153,.14))).length<.000003
            assert {o["aura_rack_piece"] for o in bins[i].children if o.type=="MESH"}==BIN_PARTS
    if not native:return
    visible=[o for o in scene.objects if o.type=="MESH" and "aura_rack_piece" in o]
    for obj in visible:
        mesh=bmesh.new()
        try:
            mesh.from_mesh(obj.data)
            assert all(e.is_manifold for e in mesh.edges) and mesh.calc_volume()>0.
        finally:
            mesh.free()
    stable={o:o.matrix_world.translation.copy() for o in [*bins.values(),*modules.values()]}
    for slot,basket in bins.items():
        grip=next(o for o in basket.children if o.get("aura_rack_piece")=="handle")
        base=grip.matrix_world.translation.copy()
        assert basket.animation_data.action is None
        action=bpy.data.actions[f"Duvar rafı kutusu {slot} · çıkar ve yerleştir"]
        assert action.use_fake_user and list(action.frame_range)==[1.,49.]
        basket.animation_data.action=action
        if hasattr(action,"slots"):basket.animation_data.action_slot=action.slots[0]
        for frame,travel in ((1,0.),(25,TRAVEL),(49,0.)):
            scene.frame_set(frame)
            bpy.context.view_layer.update()
            assert (base-grip.matrix_world.translation-Vector((0,travel,0))).length<.000003
            for other,expected in stable.items():
                if other!=basket:assert (other.matrix_world.translation-expected).length<.000003
        basket.animation_data.action=None
        basket.location.y=-2.
        bpy.context.view_layer.update()
        assert abs(basket.matrix_world.translation.y-(stable[basket].y-TRAVEL))<.000003
        basket.location.y=-.153
        bpy.context.view_layer.update()


def verify(folder):
    manifest=json.loads((folder/"manifest.json").read_bytes())
    staged=[row for row in manifest["locations"] if "local_wall_rack_plan" in row]
    assert len(staged)==1
    for row in manifest["locations"]:
        stem=folder/("mekan-"+row["id"])
        doc,_=chunks(stem.with_suffix(".glb").read_bytes())
        if row not in staged:
            assert not carries_rack(doc)
            continue
        entry=row["local_wall_rack_plan"]
        rack=entry["plan"]["raf"]
        report=verify_rack(doc,row,entry["plan"],entry["sha256"])
        assert len(report["modules"])==len(rack["moduller"]) and not doc.get("animations")
        bpy.ops.wm.open_mainfile(filepath=str(stem.with_suffix(".blend")),use_scripts=False)
        inspect(rack,True,bool(doc.get("images")))
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(stem.with_suffix(".glb")))
        inspect(rack,False,bool(doc.get("images")))
        print(f"AURA_WALL_RACK_OK: {row['id']}, {rack['moduller']}, {rack['moduller'].count('saklama')} bounded storage bins.")


if __name__=="__main__":
    verify(Path(sys.argv[sys.argv.index("--")+1]))
