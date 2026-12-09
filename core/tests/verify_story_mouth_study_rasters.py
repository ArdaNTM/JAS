"""Measure fixed-view Godot mouth controls through actual rendered frames."""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from verify_story_lip_craft_renders import frame

SHOTS=("notr","a","e","i","o","u","m","a-klip","oda-once","oda-sonra")


def difference(source,revised,cutoff=20,center_only=False):
    width,height,old,_=source
    w,h,new,_=revised
    if (w,h)!=(width,height):
        raise AssertionError("Ağız kadrajı görüntü boyutunu değiştirdi.")
    changed=local=0
    for y,(a,b) in enumerate(zip(old,new,strict=True)):
        for x in range(width):
            ch=3*x
            magnitude=max(abs(a[ch+i]-b[ch+i]) for i in range(3))
            if magnitude<cutoff:continue
            changed+=1
            if width*.14<x<width*.86 and height*.12<y<height*.88:
                local+=1
    if center_only and (changed<=600 or local<.965*changed):
        raise AssertionError("Ağız biçimi yalnızca gerçek yakın kadrajını değiştirmedi.")
    return {"piksel":changed,"agiz":local,"oran":round(changed/(w*h),6)}


def run(folder:Path):
    frames={key:frame(folder/(key+".png")) for key in SHOTS}
    if len({frames[key][3] for key in SHOTS[:7]})!=7:
        raise AssertionError("Nötr ile altı gerçek ağız biçiminin görüntüleri ayrı değil.")
    observed={}
    for key in ("a","e","i","o","u"):
        observed[key]=difference(frames["notr"],frames[key],center_only=True)
    observed["kapama"]=difference(frames["a"],frames["m"],center_only=True)
    observed["yuvarlama"]=difference(frames["a"],frames["o"],center_only=True)
    observed["elle_klip"]=difference(frames["a"],frames["a-klip"])
    observed["odaya_donus"]=difference(frames["oda-once"],frames["oda-sonra"])
    if observed["elle_klip"]["oran"]>.001:
        raise AssertionError("Elle A incelemesi asıl A klibindeki gerçek oyunun biçiminden ayrıldı.")
    if observed["odaya_donus"]["oran"]>.001:
        raise AssertionError("Geçici ağız yakın çekimi normal oda görüntüsünü değiştirdi.")
    return observed


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--kareler",type=Path,required=True)
    args=parser.parse_args()
    print("AURA_MOUTH_STUDY_PIXELS_OK:",json.dumps(run(args.kareler),ensure_ascii=False))


if __name__=="__main__":
    main()
