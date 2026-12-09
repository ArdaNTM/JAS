"""Stock Blender corroboration; this test deliberately never loads MPFB."""
import bpy
import json
import math
from pathlib import Path
import sys

blend,glb,summary=map(Path,sys.argv[sys.argv.index("--")+1:])
ROLE="Derin • düzenlenebilir insan anatomisi"
ARMATURE="Derin • oyun iskeleti"
MORPHS={"cheekSquintLeft","cheekSquintRight","eyeBlinkLeft","eyeBlinkRight",
        "jawOpen","mouthSmileLeft","mouthSmileRight"}


def offline():
    assert not bpy.app.online_access
    assert all("mpfb" not in addon.module.lower() for addon in bpy.context.preferences.addons)
    assert not any(name.startswith("bl_ext.user_default.mpfb") for name in sys.modules)


def inventory(raw):
    offline()
    rig,=tuple(obj for obj in bpy.context.scene.objects if obj.type=="ARMATURE")
    assert rig.name==ARMATURE
    assert len(rig.data.bones)==53
    mesh=tuple(obj for obj in rig.children_recursive if obj.type=="MESH")
    assert len(mesh)==9 and all(len(obj.data.vertices)>0 for obj in mesh)
    assert all(obj.library is None and obj.data.library is None and
               any(item.type=="ARMATURE" and item.object==rig for item in obj.modifiers) for obj in mesh)
    human=next(obj for obj in mesh if obj.name==ROLE)
    keys=human.data.shape_keys.key_blocks
    base=keys[0]
    assert len(keys)==(78 if raw else 8)
    if raw:
        assert len(human.data.vertices)==19158 and human.get("aura_role")=="derin-kurgu"
        assert not bpy.data.libraries and not bpy.data.texts
        assert all(image.packed_file for image in bpy.data.images if image.source=="FILE" and image.users)
    else:
        assert 8000<len(human.data.vertices)<40000
        assert set(k.name for k in keys[1:])==MORPHS
    assert all(obj.data.uv_layers for obj in mesh)
    movement={}
    for name in sorted(MORPHS):
        key=keys.get(name)
        assert key is not None
        values=[(point.co-neutral.co).length for point,neutral in zip(key.data,base.data,strict=True)]
        assert all(math.isfinite(x) for x in values)
        count=sum(d>.00001 for d in values)
        assert count>20 and max(values)>.0003
        movement[name]={"etkilenen":count,"genislik":max(values)}
    return {"kemikler":sorted(b.name for b in rig.data.bones),"parcalar":sorted(obj.name for obj in mesh),
            "ten_noktalari":len(human.data.vertices),"dil_ve_dis":"Dil" in [obj.name for obj in mesh],
            "mimik_hareketi":movement}


offline()
bpy.ops.wm.open_mainfile(filepath=str(blend),load_ui=False,use_scripts=False)
source=inventory(True)
bpy.ops.wm.read_factory_settings(use_empty=True)
offline()
assert bpy.ops.import_scene.gltf(filepath=str(glb))=={"FINISHED"}
game=inventory(False)
assert source["kemikler"]==game["kemikler"] and source["parcalar"]==game["parcalar"]
assert source["dil_ve_dis"] and game["dil_ve_dis"]
summary.write_text(json.dumps({"duzenlenebilir":source,"tasınabilir":game},ensure_ascii=False)+"\n",encoding="utf-8")
print("AURA_ONE_RECIPE_OFFLINE_BLENDER_OK",len(source["kemikler"]),len(game["mimik_hareketi"]))
