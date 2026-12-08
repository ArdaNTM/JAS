"""Independent native and GLB reopen: real geometry, emissive tints, editable lamps."""
import json
from pathlib import Path
import sys

import bpy
import bmesh
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from story_dialogue_glb import chunks
from story_practical_light_plan import PALETTE,LUMINAIRE_PARTS,bulb_origin,carries_lights,verify_lights


def close_vector(actual,expected,epsilon=.00003):
    assert max(abs(a-b) for a,b in zip(actual,expected,strict=True))<epsilon,(actual,expected)


def inspect(lamps,scene,portable=False):
    anchors={o["aura_practical_light_id"]:o for o in scene.objects if "aura_practical_light_id" in o}
    assert set(anchors)=={a["id"] for a in lamps}
    lights={o["aura_blender_practical_id"]:o for o in scene.objects if "aura_blender_practical_id" in o}
    assert set(lights)==(set() if portable else set(anchors))
    for lamp in lamps:
        id=lamp["id"];anchor=anchors[id]
        close_vector(anchor.matrix_world.translation,bulb_origin(lamp))
        if not portable:
            native=lights[id]
            assert native.type=="LIGHT" and native.data.type=="POINT"
            assert abs(native.data.energy-lamp["guc"])<.00003
            assert native.data.use_custom_distance and abs(native.data.cutoff_distance-lamp["menzil_cm"]/100.)<.00003
            close_vector(native.data.color,PALETTE[lamp["renk"]][0])
            assert len(native.constraints)==1 and native.constraints[0].target==anchor
            anchor.location.x+=.053
            bpy.context.view_layer.update()
            lamp_moved=native.evaluated_get(bpy.context.evaluated_depsgraph_get()).matrix_world.translation
            assert (lamp_moved-(Vector(bulb_origin(lamp))+Vector((.053,0,0)))).length<.00003
            anchor.location.x-=.053
            bpy.context.view_layer.update()
        parts={o["aura_practical_part"]:o for o in anchor.children if "aura_practical_part" in o}
        assert set(parts)==LUMINAIRE_PARTS
        for key,obj in parts.items():
            assert obj.type=="MESH" and len(obj.data.vertices)>=8 and len(obj.data.materials)==1
            if not portable:
                bm=bmesh.new()
                try:
                    bm.from_mesh(obj.data)
                    assert all(e.is_manifold for e in bm.edges) and abs(bm.calc_volume())>.00001,key
                finally:bm.free()
        emitter=parts["diffuser"].data.materials[0].node_tree.nodes["Principled BSDF"]
        close_vector(emitter.inputs["Emission Color"].default_value[:3],PALETTE[lamp["renk"]][0])
        assert emitter.inputs["Emission Strength"].default_value>.95


def verify(folder):
    manifest=json.loads((folder/"manifest.json").read_bytes())
    staged=[row for row in manifest["locations"] if "local_practical_light_plan" in row]
    assert len(staged)==1
    for row in manifest["locations"]:
        stem=folder/("mekan-"+row["id"])
        doc,_=chunks(stem.with_suffix(".glb").read_bytes())
        if row not in staged:
            assert not carries_lights(doc)
            continue
        entry=row["local_practical_light_plan"]
        lamp_plan=entry["plan"]
        report=verify_lights(doc,row,lamp_plan,entry["sha256"])
        assert len(report)==len(lamp_plan["lambalar"])
        assert "KHR_lights_punctual" not in doc.get("extensionsUsed",[])
        bpy.ops.wm.open_mainfile(filepath=str(stem.with_suffix(".blend")),use_scripts=False)
        inspect(lamp_plan["lambalar"],bpy.context.scene)
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(stem.with_suffix(".glb")))
        assert not any(o.type=="LIGHT" for o in bpy.context.scene.objects)
        inspect(lamp_plan["lambalar"],bpy.context.scene,portable=True)
        print(f"AURA_LAMPS_OK: {row['id']}, {len(report)} editable real point lights, {len(report)*5} portable mesh parts.")


if __name__=="__main__":
    verify(Path(sys.argv[sys.argv.index("--")+1]))
