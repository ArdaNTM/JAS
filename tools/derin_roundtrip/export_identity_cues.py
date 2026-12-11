"""Read-only input Blender proof: export identity-safe facial sample and receipt.

Use a separate Blender process with --disable-autoexec. Only the new GLB and
receipt are written; original Blender/XCF/texture files are not changed.
The animation is an artificial diagnostic clip, not lip-synced speech.
"""
import bpy
import hashlib
import json
import numpy as np
from pathlib import Path
import sys
import time

CONTROLS = (
    "jawOpen", "auraOptionalIndependentLipClose", "mouthSmileLeft", "mouthSmileRight",
    "eyeBlinkLeft", "eyeBlinkRight", "cheekSquintLeft", "cheekSquintRight",
)
CUES = {
    "jawOpen": {1:0., 8:.63, 14:.63, 21:.15, 31:0.},
    "auraOptionalIndependentLipClose": {1:0., 8:0., 14:.42, 21:.25, 31:0.},
    "mouthSmileLeft": {1:0., 8:0., 14:0., 21:.50, 31:0.},
    "mouthSmileRight": {1:0., 8:0., 14:0., 21:.50, 31:0.},
}


def coords(seq):
    v=np.empty(len(seq)*3,dtype=np.float32)
    seq.foreach_get("co",v)
    return v.reshape((-1,3))


def evaluated(obj):
    bpy.context.view_layer.update()
    mesh=obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
    return coords(mesh.vertices)


def prepare(obj):
    keys=obj.data.shape_keys
    if not keys:
        return None
    if not keys.use_relative:
        raise ValueError(f"{obj.name}: absolute keys not supported")
    ordered=list(keys.key_blocks)
    basis=ordered[0]
    for key in ordered[1:]:
        if key.relative_key!=basis or key.vertex_group:
            raise ValueError(f"{obj.name}: unsupported relative key {key.name}")
    identity={k.name:float(k.value) for k in ordered[1:] if k.name.startswith("$")}
    if not all(np.isfinite(list(identity.values()))):
        raise ValueError("Nonfinite identity weight")
    keys.animation_data_clear()
    for k in ordered[1:]:
        if k.name not in identity:
            k.value=0.
    neutral=evaluated(obj)
    base=coords(basis.data)
    shift=np.zeros(base.shape,dtype=np.float64)
    for k in ordered[1:]:
        if k.name in identity:
            shift+=(coords(k.data).astype(np.float64)-base)*identity[k.name]
    affected=sum(1 for v in identity.values() if abs(v)>1e-7)
    kept=[k for k in ordered[1:] if k.name in CONTROLS]
    values={k.name:coords(k.data) for k in kept}
    for key in reversed(ordered[1:]):
        if key.name not in CONTROLS:
            obj.shape_key_remove(key)
    basis.data.foreach_set("co",(base+shift).astype(np.float32).reshape(-1))
    for key in kept:
        key.data.foreach_set("co",(values[key.name]+shift).astype(np.float32).reshape(-1))
    obj.data.update()
    actual=evaluated(obj)
    if actual.shape!=neutral.shape:
        raise ValueError("Evaluated topology changed while baking identity")
    err=float(np.max(np.linalg.norm(actual-neutral,axis=1)))
    if err>2e-6:
        raise ValueError(f"{obj.name}: neutral changed {err} m")
    for key in kept:
        for frame,value in CUES.get(key.name,{}).items():
            key.value=value
            key.keyframe_insert(data_path="value",frame=frame,group="diagnostic cues")
        key.value=0.
    anim=keys.animation_data
    if anim and anim.action:
        anim.action.name="Derin diagnostic"
    return {"controls":[k.name for k in kept],"active_identity_keys_baked":affected,
            "neutral_vertices":len(neutral),"max_neutral_displacement_mm":err*1000}


def main():
    args=sys.argv[sys.argv.index("--")+1:]
    if len(args)!=1 or not bpy.data.filepath:
        raise ValueError("Expected loaded native Blender input and new directory")
    out=Path(args[0]).resolve()
    out.mkdir(exist_ok=False)
    source=Path(bpy.data.filepath)
    digest=hashlib.sha256(source.read_bytes()).hexdigest()
    scene=bpy.context.scene
    objs=[o for o in scene.objects if o.type=="MESH"]
    rigs=[o for o in scene.objects if o.type=="ARMATURE"]
    if len(rigs)!=1 or not objs:
        raise ValueError("Expected one character rig")
    start=time.monotonic()
    report={}
    for o in objs:
        result=prepare(o)
        if result is not None:
            report[o.name]=result
    shape_sets=[set(r["controls"]) for r in report.values()]
    if not any(set(CONTROLS)<=s for s in shape_sets):
        raise ValueError("Missing complete face control set")
    if not any(r["active_identity_keys_baked"]>0 for r in report.values()):
        raise ValueError("Identity bake could not be exercised")
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs+rigs:
        o.select_set(True)
    scene.frame_start=1
    scene.frame_end=31
    scene.render.fps=30
    scene.frame_set(1)
    target=out/"face-cue-test.glb"
    rc=bpy.ops.export_scene.gltf(
        filepath=str(target),export_format="GLB",use_selection=True,
        export_animations=True,export_animation_mode="SCENE",export_morph=True,
        export_morph_animation=True,
    )
    if rc!={"FINISHED"} or not target.is_file() or target.stat().st_size==0:
        raise ValueError("GLB export failed")
    if hashlib.sha256(source.read_bytes()).hexdigest()!=digest:
        raise ValueError("Original source changed")
    receipt={"status":"diagnostic-only","source_sha256":digest,"version":bpy.app.version_string,
             "bones_native":len(rigs[0].data.bones),"meshes":report,
             "export_seconds":time.monotonic()-start,"glb_bytes":target.stat().st_size,
             "synthetic_animation":True,"tts_tested":False,"fbx_tested":False}
    (out/"receipt.json").write_text(json.dumps(receipt,indent=2,ensure_ascii=False),encoding="utf-8")
    print("DERIN_EXPORT_PROOF",json.dumps(receipt,ensure_ascii=False),flush=True)


if __name__=="__main__":
    main()
