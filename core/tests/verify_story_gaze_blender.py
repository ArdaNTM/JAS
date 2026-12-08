"""Open the independently saved Blender files and re-imported GLBs; measure evaluated meshes."""
import json
from pathlib import Path
import sys

import bpy

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
sys.path.insert(0,str(Path(__file__).resolve().parent))
from story_character_gaze import GAZE_PROFILE, GAZE_TARGETS
from verify_story_iris_blender import capture, height


def centroid(points):
    return sum(points[1:],points[0].copy())/len(points)


def examine(actor):
    scene=bpy.context.scene
    rig=next(r for r in scene.objects if r.type=="ARMATURE" and r.get("aura_story_id")==actor)
    assert rig["aura_eye_gaze"]==GAZE_PROFILE
    rig.animation_data.use_nla=False
    rig.animation_data.action=None
    scene.frame_set(1)
    parts=[o for o in scene.objects if o.type=="MESH" and o.get("aura_eye_gaze")==GAZE_PROFILE]
    assert len(parts)==8
    fixed=[o for o in scene.objects if o.type=="MESH" and o.get("aura_portrait_part") in {"eye","lid","lash","face"}]
    assert len(fixed)>=9
    baseline={o:capture(o) for o in parts+fixed}
    magnitudes=[]
    for name,direction in GAZE_TARGETS:
        for obj in parts:
            assert any(m.type=="ARMATURE" and m.object==rig for m in obj.modifiers)
            keys=obj.data.shape_keys.key_blocks
            assert len(keys)==4 and "Göz kapama" in keys
            keys[name].value=1.
        bpy.context.view_layer.update()
        for obj in parts:
            delta=centroid(capture(obj))-centroid(baseline[obj])
            assert .003 < direction*delta.x < .009 and abs(delta.y)<.000003 and abs(delta.z)<.000003, (obj.name,delta)
            magnitudes.append(abs(delta.x))
        for obj in fixed:
            assert all((a-b).length<.000003 for a,b in zip(baseline[obj],capture(obj),strict=True))
        for obj in parts:obj.data.shape_keys.key_blocks[name].value=0.
    # Whole iris still blinks on just one side while both pupils face the same direction.
    left=next(o for o in parts if o.get("aura_face_side")=="L" and o.get("aura_portrait_part")=="iris")
    right=next(o for o in parts if o.get("aura_face_side")=="R" and o.get("aura_portrait_part")=="iris")
    for obj in parts:obj.data.shape_keys.key_blocks["Bakış sol"].value=.75
    bpy.context.view_layer.update()
    open_left,open_right=capture(left),capture(right)
    left.data.shape_keys.key_blocks["Göz kapama"].value=1.
    bpy.context.view_layer.update()
    assert height(capture(left))/height(open_left)<.30
    assert all((a-b).length<.000003 for a,b in zip(open_right,capture(right),strict=True))
    assert max(magnitudes)-min(magnitudes)<.000003
    return magnitudes[0]


def verify(folder):
    manifest=json.loads((folder/"manifest.json").read_bytes())
    selection=[row["id"] for row in manifest["characters"] if row.get("local_eye_gaze")==GAZE_PROFILE]
    assert set(selection)=={"ipek","jale"}
    for actor in selection:
        stem=folder/("karakter-"+actor)
        bpy.ops.wm.open_mainfile(filepath=str(stem.with_suffix(".blend")),use_scripts=False)
        authored=examine(actor)
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(stem.with_suffix(".glb")))
        portable=examine(actor)
        assert abs(authored-portable)<.000003
        print(f"AURA_GAZE_OK: {actor}: {1000*portable:.3f} mm, iki yön, sabit göz kapakları, bağımsız göz kırpma")


if __name__=="__main__":
    verify(Path(sys.argv[sys.argv.index("--")+1]))
