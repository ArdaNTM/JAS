"""Measure reference-camera differences in real Cycles/Godot portrait frames."""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from verify_story_lip_craft_renders import frame


def actual_delta(a,b,engine):
    width,height,old,old_sha=frame(a)
    w,h,new,new_sha=frame(b)
    if (w,h)!=(width,height) or old_sha==new_sha:
        raise AssertionError("Aynı gerçek kamera/sahne için farklı fiziksel sonuç gerekli.")
    threshold=19 if engine=="Blender" else 14
    changed=local=0
    peak=0
    for y,(prior,after) in enumerate(zip(old,new,strict=True)):
        for x in range(width):
            ch=3*x
            difference=max(abs(prior[ch+i]-after[ch+i]) for i in range(3))
            if difference<threshold:
                continue
            changed+=1
            peak=max(peak,difference)
            if width*.06<x<width*.95 and height*.25<y<height*.86:
                local+=1
    minimum=40 if engine=="Blender" else 350
    if changed<minimum or local<.965*changed or changed>.28*width*height:
        raise AssertionError("Deri farkı gerçek yerel yanak/çene alanına bağlı değil.")
    return {"piksel":changed,"yerel":local,"tepe_fark":peak,"once":old_sha,"sonra":new_sha}


def verify(blender:Path,godot:Path):
    report={}
    for engine,folder in (("Blender",blender),("Godot",godot)):
        report[engine]={}
        for role in ("kisi-20","kisi-25"):
            for angle in ("on","ceyrek"):
                key=f"{role}-{angle}"
                report[engine][key]=actual_delta(folder/(key+"-once.png"),folder/(key+"-sonra.png"),engine)
    return report


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--blender",type=Path,required=True)
    parser.add_argument("--godot",type=Path,required=True)
    args=parser.parse_args()
    verdict=verify(args.blender,args.godot)
    print("AURA_LOWER_FACE_PIXELS_OK",json.dumps(verdict,ensure_ascii=False))


if __name__=="__main__":
    main()
