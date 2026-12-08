"""Read saved Blender and re-imported GLB independently and compare evaluated brow curves."""
import json
from pathlib import Path
import sys

import bpy

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
sys.path.insert(0,str(Path(__file__).resolve().parent))
from story_character_brows import BROW_PROFILE,BROW_TARGETS
from verify_story_iris_blender import capture


def inspect(actor):
    scene=bpy.context.scene
    rig=next(r for r in scene.objects if r.type=="ARMATURE" and r.get("aura_story_id")==actor)
    assert rig["aura_brow_expression"]==BROW_PROFILE
    rig.animation_data.use_nla=False
    rig.animation_data.action=None
    scene.frame_set(1)
    brows={o.get("aura_face_side"):o for o in scene.objects if o.type=="MESH" and o.get("aura_brow_expression")==BROW_PROFILE}
    assert set(brows)=={"L","R"}
    fixed=[o for o in scene.objects if o.type=="MESH" and o.get("aura_portrait_part") in {"face","eye","lid","iris"}]
    original={o:capture(o) for o in [*brows.values(),*fixed]}
    result={}
    for side in brows:
        obj=brows[side]
        opposite=brows["L" if side=="R" else "R"]
        assert any(m.type=="ARMATURE" and m.object==rig for m in obj.modifiers)
        keys=obj.data.shape_keys.key_blocks
        assert list(k.name for k in keys)[1:]==["Kaş kaldır",*BROW_TARGETS]
        for name in BROW_TARGETS:
            keys[name].value=1.
            bpy.context.view_layer.update()
            delta=[a-b for a,b in zip(capture(obj),original[obj],strict=True)]
            high,low=max(v.z for v in delta),min(v.z for v in delta)
            assert high-low>.004, (actor,side,name,low,high)
            if name==BROW_TARGETS[0]:
                assert low<-.004 and high>-.00005
            else:
                assert low>.0005 and high>.006
            for other in [opposite,*fixed]:
                assert max((a-b).length for a,b in zip(capture(other),original[other],strict=True))<.000003
            result[side,name]=(low,high)
            keys[name].value=0.
            bpy.context.view_layer.update()
    return result


def verify(folder):
    manifest=json.loads((folder/"manifest.json").read_bytes())
    selection=[row["id"] for row in manifest["characters"] if row.get("local_brow_expression")==BROW_PROFILE]
    assert set(selection)=={"ipek","jale"}
    for actor in selection:
        stem=folder/("karakter-"+actor)
        bpy.ops.wm.open_mainfile(filepath=str(stem.with_suffix(".blend")),use_scripts=False)
        authored=inspect(actor)
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(stem.with_suffix(".glb")))
        portable=inspect(actor)
        for key in authored:
            assert max(abs(a-b) for a,b in zip(authored[key],portable[key],strict=True))<.000003
        print("AURA_BROWS_OK",actor,{k:[round(1000*v,3) for v in span] for k,span in portable.items()})


if __name__=="__main__":
    verify(Path(sys.argv[sys.argv.index("--")+1]))
