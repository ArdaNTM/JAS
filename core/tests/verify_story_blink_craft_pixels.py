"""Confirm real rendered eyelid closure without changing the open eye frame."""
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


def delta(original,edited,min_diff,region):
    w,h,before,_=original
    _,_,after,_=edited
    left,top,right,bottom=region
    affected=local=lost_bright=0
    for j,(prior,current) in enumerate(zip(before,after,strict=True)):
        for i in range(w):
            p=3*i
            difference=max(abs(prior[p+k]-current[p+k]) for k in (0,1,2))
            if difference<min_diff:continue
            affected+=1
            if left*w<=i<=right*w and top*h<=j<=bottom*h:
                local+=1
                rgb=prior[p:p+3]
                if rgb[0]>=172 and rgb[1]>=169 and rgb[2]>=143 and sum(rgb)-sum(current[p:p+3])>=72:
                    lost_bright+=1
    return {"piksel":affected,"yerel":local,"parlaklik_sizintisi_kalkti":lost_bright}


def validate(folder,engine):
    result={}
    for role in ("kisi-11","kisi-25"):
        a,b=match(folder,role,"acik")
        if a[2]!=b[2]:
            raise AssertionError("Kırpma değeri sıfırken gerçek açık gözün görünümü değişti.")
        item={"acik":{"piksel_farki":0,"sha256":b[3]}}
        for pose in ("ara","kapali"):
            a,b=match(folder,role,pose)
            if a[3]==b[3]:
                raise AssertionError("Düzeltilmiş fiziksel kırpma görüntüye yansımadı.")
            bounds=(.24,.46,.75,.66) if engine=="Godot" else (.035,.28,.96,.72)
            report=delta(a,b,16,bounds)
            minimum=2_500 if engine=="Godot" else 600
            if not (minimum<report["piksel"]<.07*a[0]*a[1] and report["yerel"]>=.96*report["piksel"]):
                raise AssertionError(f"{engine}/{role}/{pose}: göz dışı fark veya fiziksel görünüm eksik: {report}")
            if pose=="kapali" and engine=="Godot" and report["parlaklik_sizintisi_kalkti"]<160:
                raise AssertionError("Godot görüntüsünde kapalı gözdeki açık renk sızıntı azalmadı.")
            if engine=="Godot" and (a[2][:int(a[1]*.42)]!=b[2][:int(b[1]*.42)] or
                                    a[2][int(a[1]*.69):]!=b[2][int(b[1]*.69):]):
                raise AssertionError("Kırpma başka yüz parçasını veya sahne fonunu değiştirdi.")
            item[pose]={**report,"once_sha256":a[3],"sonra_sha256":b[3]}
        result[role]=item
    return result


if __name__=="__main__":
    cli=argparse.ArgumentParser()
    cli.add_argument("--blender",type=Path,required=True)
    cli.add_argument("--godot",type=Path,required=True)
    args=cli.parse_args()
    result={"Blender":validate(args.blender,"Blender"),"Godot":validate(args.godot,"Godot")}
    print("AURA_BLINK_CRAFT_PIXELS_OK: "+json.dumps(result,ensure_ascii=False))
