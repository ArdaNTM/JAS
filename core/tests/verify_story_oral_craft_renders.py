"""Measure true mouth articulation across fixed Cycles/Godot frame pairs."""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from verify_story_lip_craft_renders import frame


def pair(before:Path,after:Path,level:int):
    w,h,old,old_sha=frame(before)
    width,height,new,new_sha=frame(after)
    if (w,h)!=(width,height):
        raise ValueError(f"{before.name}: aynı gerçek kamera boyutu korunmalı.")
    changed=local=brighten=0
    peak=0
    for y,(a,b) in enumerate(zip(old,new,strict=True)):
        for x in range(w):
            at=x*3
            diff=[b[at+i]-a[at+i] for i in range(3)]
            distance=max(map(abs,diff))
            if distance<level:
                continue
            changed+=1
            peak=max(peak,distance)
            if w*.15<=x<=w*.85 and h*.15<=y<=h*.80:
                local+=1
                brighten+=sum(diff)>3*level
    return {"fark":changed,"agiz_bolgesi":local,"aydinlanan":brighten,
            "buyuk_fark":peak,"once":old_sha,"sonra":new_sha}


def verify(frames,*,engine,angles):
    observed={}
    level=27 if engine=="Blender" else 18
    limits={"Blender":65,"Godot":130}
    for angle in angles:
        prefix=angle+"-" if angle else ""
        observed[angle or "on"]={}
        for pose in ("dinlen","a","o","m"):
            base=frames/f"{prefix}{pose}-once.png"
            revised=frames/f"{prefix}{pose}-sonra.png"
            observed[angle or "on"][pose]=pair(base,revised,level)
        poses=observed[angle or "on"]
        open_peak=max(poses[k]["fark"] for k in ("a","o"))
        for code in ("a","o"):
            p=poses[code]
            if (p["fark"]<limits[engine] or p["aydinlanan"]<limits[engine]//3
                or p["agiz_bolgesi"]/p["fark"]<.94):
                raise AssertionError(f"{engine} {angle} {code}: gerçek görünür mine, iç ton ve yerel kamera farkı yetersiz.")
        for code in ("dinlen","m"):
            if poses[code]["fark"]>max(12,open_peak*.04):
                raise AssertionError(f"{engine} {angle} {code}: kapalı dudak arkasından görünen değişiklik var.")
    return observed


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--blender",type=Path,required=True)
    parser.add_argument("--godot",type=Path,required=True)
    args=parser.parse_args()
    observed={"Blender":verify(args.blender,engine="Blender",angles=("on","ceyrek")),
              "Godot":verify(args.godot,engine="Godot",angles=("",))}
    print("AURA_ORAL_CRAFT_PIXELS_OK",json.dumps(observed,ensure_ascii=False))


if __name__=="__main__":
    main()
