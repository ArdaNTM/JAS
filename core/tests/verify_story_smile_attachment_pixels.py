"""Measure stable neutral frames and real local smile differences in both renderers."""
import argparse
import json
from pathlib import Path

from verify_story_lip_craft_renders import frame


def match(folder,key,pose):
    old=frame(folder/f"{key}-{pose}-old.png")
    new=frame(folder/f"{key}-{pose}-new.png")
    if old[:2]!=new[:2]:
        raise AssertionError("Eş kadraj ölçüsü değişti.")
    return old,new


def changes(original,edited,min_diff,region):
    w,h,before,_=original
    _,_,after,_=edited
    left,top,right,bottom=region
    affected=local=0
    peak=0
    for j,(prior,current) in enumerate(zip(before,after,strict=True)):
        for i in range(w):
            p=3*i
            difference=max(abs(prior[p+k]-current[p+k]) for k in (0,1,2))
            if difference<min_diff:continue
            affected+=1
            peak=max(peak,difference)
            if left*w<=i<=right*w and top*h<=j<=bottom*h:
                local+=1
    return {"piksel":affected,"yerel":local,"tepe":peak}


def validate(folder,engine):
    result={}
    for role in ("kisi-11","kisi-25"):
        a,b=match(folder,role,"notr")
        if a[2]!=b[2]:
            raise AssertionError("Gülümseme değeri sıfırken gerçek nötr ağız değişti.")
        item={"notr":{"piksel_farki":0,"sha256":b[3]}}
        for pose in (("gulumse","karisik") if role=="kisi-25" else ("gulumse",)):
            a,b=match(folder,role,pose)
            if engine=="Blender":
                bounds=(.27,.20,.74,.62)
                minimum=37
            elif role=="kisi-11":
                bounds=(.43,.57,.57,.73)
                minimum=85
            else:
                bounds=(.28,.32,.72,.61)
                minimum=500
            report=changes(a,b,12,bounds)
            if not (minimum<report["piksel"]<.026*a[0]*a[1] and report["yerel"]>=.96*report["piksel"]):
                raise AssertionError(f"{engine}/{role}/{pose}: ağız dışı fark veya gerçek hareket eksik: {report}")
            item[pose]={**report,"once_sha256":a[3],"sonra_sha256":b[3]}
        result[role]=item
    return result


if __name__=="__main__":
    cli=argparse.ArgumentParser()
    cli.add_argument("--blender",type=Path,required=True)
    cli.add_argument("--godot",type=Path,required=True)
    args=cli.parse_args()
    result={"Blender":validate(args.blender,"Blender"),"Godot":validate(args.godot,"Godot")}
    print("AURA_SMILE_ATTACHMENT_PIXELS_OK: "+json.dumps(result,ensure_ascii=False))
