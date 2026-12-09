"""Falsifiable pixel proof of the actual Godot review camera lifecycle."""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from verify_story_lip_craft_renders import frame


def appearance(pixels,w,h):
    values={"turuncu_engel":0,"beyaz_doygun":0,"orta_ton":0,"lacivert_fon":0}
    for y,row in enumerate(pixels):
        if not h*.18<y<h*.83:
            continue
        for x in range(w):
            if not w*.17<x<w*.83:
                continue
            r,g,b=row[3*x:3*x+3]
            if r>=225 and 118<=g<=225 and b<=165 and r-b>=60:
                values["turuncu_engel"]+=1
            if min(r,g,b)>=230:
                values["beyaz_doygun"]+=1
            if 65<=r<=209 and 60<=g<=209 and 75<=b<=220:
                values["orta_ton"]+=1
            if max(r,g,b)<64:
                values["lacivert_fon"]+=1
    return values


def delta(a,b):
    if a[:2]!=b[:2]:
        raise AssertionError("Eş Godot kadrajının piksel boyutu değişti.")
    n=0
    area=a[0]*a[1]
    for old,new in zip(a[2],b[2],strict=True):
        for x in range(0,len(old),3):
            n+=int(max(abs(old[x+i]-new[x+i]) for i in range(3))>=16)
    return n/area


def verify(folder:Path):
    observations={}
    pictures={}
    for view in ("oda","goz","kisma","sabit","oda-donus"):
        a=frame(folder/(view+"-once.png"))
        b=frame(folder/(view+"-sonra.png"))
        pictures[view]=(a,b)
        one=appearance(a[2],*a[:2]);two=appearance(b[2],*b[:2])
        difference=delta(a,b)
        observations[view]={"once":one,"sonra":two,"anlamli_fark":round(difference,5),
                            "once_izi":a[3],"sonra_izi":b[3]}
        if view in ("goz","kisma","sabit"):
            if one["turuncu_engel"]<100 or two["turuncu_engel"]>max(25,one["turuncu_engel"]*.025):
                raise AssertionError(f"{view}: eski ekipman engeli gerçek portre pikselinden ayrılmadı.")
            if difference<.025 or two["orta_ton"]<5000:
                raise AssertionError(f"{view}: yakın yüz temizlenmek yerine kapatılmış olabilir.")
        elif difference>.005:
            raise AssertionError(f"{view}: portre dışında mevcut oda görüntüsü değişti.")
    if delta(pictures["goz"][1],pictures["kisma"][1])<.001:
        raise AssertionError("Temiz göz kadrajı gerçek kısılma biçimini görünür kılmıyor.")
    flat=observations["sabit"]
    if flat["once"]["beyaz_doygun"]<150 or flat["sonra"]["beyaz_doygun"]>flat["once"]["beyaz_doygun"]*.30:
        raise AssertionError("Eş kamerada dengeli ışık aşırı beyaz taşmasını gidermedi.")
    return observations


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--kareler",type=Path,required=True)
    args=parser.parse_args()
    print("AURA_PORTRAIT_CLEAN_STAGE_IMAGE_OK:",json.dumps(verify(args.kareler),ensure_ascii=False))


if __name__=="__main__":
    main()
