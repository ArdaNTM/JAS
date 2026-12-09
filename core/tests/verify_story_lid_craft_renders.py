"""Measure true fitted eyelids in fixed renderer pairs, not digest differences."""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from verify_story_lip_craft_renders import frame


def pair(before:Path,after:Path,engine:str):
    w,h,old,old_sha=frame(before)
    width,height,new,new_sha=frame(after)
    if (w,h)!=(width,height) or old_sha==new_sha:
        raise ValueError(f"{before.name}: aynı gerçek kamera boyutunda ayrı kareler gerekli.")
    changed=local=0
    peak=0
    threshold=27 if engine=="Blender" else 17
    for y,(a,b) in enumerate(zip(old,new,strict=True)):
        for x in range(w):
            c=x*3
            diff=max(abs(a[c+i]-b[c+i]) for i in range(3))
            if diff<threshold:
                continue
            changed+=1
            peak=max(peak,diff)
            # The Godot frame is on the right eye with part of the paired
            # left eye at the left edge, not a crop of just one eyelid.
            in_lid_frame=(w*.06<x<w*.95 and h*.15<y<h*.86) if engine=="Blender" else (
                0<=x<w*.74 and h*.30<y<h*.75)
            if in_lid_frame:
                local+=1
    floor=(48 if engine=="Blender" else 130)
    if changed<floor or changed>.45*w*h or local<.94*changed:
        raise AssertionError(f"{before.name}: değişiklik göz kapağının gerçek yerel kadrajına bağlı değil.")
    return {"piksel":changed,"goz_bolgesi":local,"tepe_fark":peak,"once":old_sha,"sonra":new_sha}


def verify(blender:Path,godot:Path):
    observed={"Blender":{},"Godot":{}}
    for owner,state in (("kisi-20","notr"),("kisi-25","notr"),("kisi-25","kisma")):
        for shot in ("on","ceyrek"):
            stem=f"{owner}-{state}-{shot}"
            observed["Blender"][stem]=pair(blender/(stem+"-once.png"),blender/(stem+"-sonra.png"),"Blender")
        stem=f"{owner}-{state}"
        observed["Godot"][stem]=pair(godot/(stem+"-once.png"),godot/(stem+"-sonra.png"),"Godot")
    return observed


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--blender",type=Path,required=True)
    parser.add_argument("--godot",type=Path,required=True)
    args=parser.parse_args()
    print("AURA_LID_CRAFT_PIXELS_OK",json.dumps(verify(args.blender,args.godot),ensure_ascii=False))


if __name__=="__main__":
    main()
