"""Owned demo edition: one editable interior cheek relief, not a production authoring command."""
from pathlib import Path
import math
import sys

import bpy


def edit_fixture(original:Path,output:Path):
    assert output.name=="karakter-ipek.blend" and output.parent!=original.parent
    bpy.ops.wm.open_mainfile(filepath=str(original),use_scripts=False)
    scene=bpy.context.scene
    rig=next(o for o in scene.objects if o.type=="ARMATURE" and o.get("aura_story_id")=="ipek")
    source=next(o for o in scene.objects if o.type=="MESH" and o.get("aura_portrait_part")=="face")
    keys=source.data.shape_keys.key_blocks
    assert len(keys)>=2 and len(source.data.vertices)>=400
    base=[v.co.copy() for v in keys[0].data]
    zlow=min(pt.z for pt in base)
    high=max(pt.z for pt in base)
    old_peak=min(pt.y for pt in base)
    centre=zlow+(high-zlow)*.48
    affected=0
    peak=0.
    for i,pt in enumerate(base):
        if pt.y>=-.025:
            continue
        r=math.hypot((pt.x+.042)/.034,(pt.z-centre)/.028)
        if r>=1.:
            continue
        offset=.0065*(1.-r*r)**2
        for key in keys:
            key.data[i].co.y-=offset
        peak=max(peak,offset)
        affected+=1
    assert 8<=affected<=200 and peak>=.0052
    assert abs(min(pt.co.y for pt in keys[0].data)-old_peak)<.00001
    bpy.context.view_layer.update()
    bpy.ops.wm.save_as_mainfile(filepath=str(output))
    bpy.ops.object.select_all(action="DESELECT")
    keep={rig,*rig.children_recursive}
    for obj in keep:
        obj.select_set(True)
    bpy.context.view_layer.objects.active=rig
    bpy.ops.export_scene.gltf(filepath=str(output.with_suffix(".glb")),export_format="GLB",
                              use_selection=True,export_animations=True,export_animation_mode="ACTIONS",
                              export_extras=True,export_anim_slide_to_zero=False)
    print("AURA_PORTRE_TEST_YANAK_OK",affected,peak,flush=True)


if __name__=="__main__":
    a,b=sys.argv[sys.argv.index("--")+1:]
    edit_fixture(Path(a),Path(b))
