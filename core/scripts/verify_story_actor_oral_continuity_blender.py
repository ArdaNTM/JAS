"""Measure edited triangles of one known original native asset, offline."""
import json
from pathlib import Path
import sys

if not __debug__:
    raise RuntimeError("Kapsam denetimleri devre dışı bırakılamaz.")
import bpy
import numpy as np
from fractions import Fraction
sys.path.insert(0,str(Path(__file__).parent))
from story_actor_pose_continuity import triangle_envelope

NAMES=("Derin • düzenlenebilir insan anatomisi","Dişler ve diş eti","Dil")
base_path,proposed_path,output=map(Path,sys.argv[sys.argv.index("--")+1:])
def load(path):
    bpy.ops.wm.open_mainfile(filepath=str(path),load_ui=False,use_scripts=False)
    assert not bpy.data.libraries and not bpy.data.texts
    result={}
    for name in NAMES:
        body=bpy.data.objects[name]
        data=body.data
        keys=data.shape_keys.key_blocks
        assert data.shape_keys.use_relative and keys["jawOpen"].relative_key==keys["Basis"]
        assert keys["jawOpen"].value==0.0
        data.calc_loop_triangles()
        result[name]=tuple(np.array([tuple(v.co) for v in keys[k].data],dtype=float)
                           for k in ("Basis","jawOpen"))+(np.array([tuple(t.vertices) for t in data.loop_triangles]),)
    return result

old=load(base_path)
new=load(proposed_path)
summary={}
warnings=[]
for name in NAMES:
    basis, original, tris=old[name]
    b2, target, t2=new[name]
    assert np.array_equal(basis,b2) and np.array_equal(tris,t2)
    mask=np.any(np.any(original[tris]!=target[tris],axis=2),axis=1)
    assert mask.any()
    changed=tris[mask]
    cases=list(zip(basis[changed].tolist(),original[changed].tolist(),target[changed].tolist(),strict=True))
    for index,(a,b,c) in zip(np.flatnonzero(mask),cases,strict=True):
        figures=triangle_envelope(a,b,c,area_ratio_min=Fraction(43,100), area_ratio_max=Fraction(41,10),
                                  orientation_min=Fraction(61,100),budget=8)
        bad=[(k,check.state,str(check.witness)) for k,check in figures.items() if check.state!="geçti"]
        if bad:
            warnings.append([name,int(index),bad])
    summary[name]={"yuzeyler":len(cases),"kural_sayisi":6}
    print("AURA_DERIN_CONTINUITY",name,len(cases),"warnings",len(warnings),flush=True)
output.write_text(json.dumps({"profile":"tek-agiz-cercevesi-1","aglar":summary,"sorunlar":warnings},ensure_ascii=False,indent=2)+"\n")
assert not warnings, warnings[:10]
