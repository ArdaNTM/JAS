"""Synchronized editable mouth shape targets and a shared Blender action."""
from __future__ import annotations

from story_dialogue_plan import CLIP_NAME, PARTS, POSES

# Width ratios and vertical opening at the lip seam in normalized stature
# coordinates. The inner patch shares the displaced lip boundary and sits
# behind both lip surfaces. No teeth, voice synthesis, or biometric input.
CURVES={
    "a":(1.02,.0100,.0004),
    "e":(1.21,.0042,.0002),
    "i":(1.14,.0019,.0000),
    "o":(.78,.0072,.0030),
    "u":(.58,.0032,.0049),
    "m":(.94,.0000,.0010),
}


def fitted_lip_targets(item,points,unit,front,outline,*,columns=25):
    part=item.get("aura_portrait_part")
    nx=len(points)//2
    if columns not in (25,37) or nx%columns or len(points)!=2*nx:
        raise ValueError("Ağız biçimi sütunları düzenlenebilir ağla uyuşmadı.")
    for code,(width,gap,pout) in CURVES.items():
        key=item.shape_key_add(name=POSES[code])
        for i,(x,y,z) in enumerate(points):
            u=2.*(i%columns)/(columns-1)-1.
            _,seam,bell=outline(u)
            x_new=x*width
            if part=="lip-seam":
                # Real closed shell inside the gap; the lip edges cover the
                # small overlap to avoid daylight around the patch.
                z_new=seam+((-.68 if (i%nx)//columns==0 else .34)*gap+z-seam)*bell
                y_new=front(x_new,z_new)-(.00148+pout)*bell-.00036
                if i>=nx:y_new+=.00060
            else:
                s=.32 if part=="lip-upper" else -.68
                compression=.73 if code=="m" else 1.
                z_new=seam+(z-seam)*compression+s*gap*bell
                # Preserve the lip's local thickness relative to its fitted head surface.
                depth=y-front(x,z)
                y_new=front(x_new,z_new)+depth-pout*bell
            key.data[i].co=unit(x_new,y_new,z_new)
    item["aura_dialogue_part"]=part


def key_dialogue(objects,job):
    import bpy
    found=set()
    for mesh in objects:
        part=mesh.get("aura_dialogue_part")
        if part not in PARTS:continue
        if part in found:raise ValueError("Yinelenen ağız biçimi ağı.")
        found.add(part)
        keys=mesh.data.shape_keys
        animation=keys.animation_data_create()
        action=bpy.data.actions.new(CLIP_NAME+"-"+part)
        action.use_fake_user=True
        animation.action=action
        for code,label in POSES.items():
            shape=keys.key_blocks[label]
            for row in job["kareler"]:
                shape.value=float(row["agiz"]==code)
                shape.keyframe_insert(data_path="value",frame=row["kare"])
            shape.value=0.
        if hasattr(action,"fcurves"):
            curves=list(action.fcurves)
        else:
            curves=[curve for layer in action.layers for strip in layer.strips
                    for bag in [strip.channelbag(animation.action_slot)] if bag
                    for curve in bag.fcurves]
        if len(curves)!=len(POSES):raise ValueError("Düzenlenebilir ağız eğrileri eksik.")
        for curve in curves:
            for knot in curve.keyframe_points:knot.interpolation="LINEAR"
    if found!=set(PARTS):raise ValueError("Üç bağlı ağız ağı birden gerekli.")
