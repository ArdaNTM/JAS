"""Measure fitted gaze changes in real Blender/Godot pairs and scope neutral review."""
import argparse
import json
from pathlib import Path

from verify_story_lip_craft_renders import frame


def spatial_delta(reference,check,threshold,bounds):
    w,h,before,_=reference
    ww,hh,after,_=check
    if (w,h)!=(ww,hh):
        raise AssertionError("Aynı gerçek kamera karesi boyutları eşleşmedi.")
    affected=local=0
    peak=0
    left,top,right,bottom=bounds
    for j,(prior,current) in enumerate(zip(before,after,strict=True)):
        for i in range(w):
            p=3*i
            difference=max(abs(prior[p+k]-current[p+k]) for k in (0,1,2))
            if difference<threshold:continue
            affected+=1
            peak=max(peak,difference)
            if left*w<=i<=right*w and top*h<=j<=bottom*h:
                local+=1
    return {"piksel":affected,"yerel":local,"tepe":peak}


def validate(folder:Path,engine:str):
    result={}
    for role in ("kisi-11","kisi-25"):
        a=frame(folder/f"{role}-notr-old.png")
        b=frame(folder/f"{role}-notr-new.png")
        if a[:2]!=b[:2] or a[2]!=b[2]:
            raise AssertionError("Kavisli bakış kaymış olsa bile sıfırda gerçek açık göz aynı kalmalı.")
        item={"notr":{"piksel_farki":0,"sha256":b[3]}}
        for pose in ("sag","sol"):
            old=frame(folder/f"{role}-{pose}-old.png")
            new=frame(folder/f"{role}-{pose}-new.png")
            bounds=(.24,.46,.74,.62) if engine=="Godot" else (.15,.39,.84,.64)
            report=spatial_delta(old,new,12,bounds)
            if not (110<report["piksel"]<.018*old[0]*old[1] and report["yerel"]>=.96*report["piksel"]
                    and report["tepe"]>25):
                raise AssertionError(f"{engine}/{role}/{pose}: göz dışı fark veya gerçek hareket eksik: {report}.")
            item[pose]={**report,"once_sha256":old[3],"sonra_sha256":new[3]}
        if engine=="Godot":
            center=frame(folder/f"{role}-merkez-new.png")
            if center[:2]!=b[:2] or center[2]!=b[2]:
                raise AssertionError("Merkezle karşılaştır düğmesi yalnız gerçek nötr görünümü vermedi.")
            left=frame(folder/f"{role}-ceyrek-sol-new.png")
            right=frame(folder/f"{role}-ceyrek-sag-new.png")
            change=spatial_delta(left,right,18,(0.,0.,1.,1.))
            if change["piksel"]<left[0]*left[1]*.08 or left[3]==right[3]:
                raise AssertionError("İki üç çeyrek gerçek kamera görünümü birbirinden farklı değil.")
            item["merkez"]={"piksel_farki":0}
            item["ceyrekler"]={**change,"sol_sha256":left[3],"sag_sha256":right[3]}
        result[role]=item
    return result


if __name__=="__main__":
    cli=argparse.ArgumentParser()
    cli.add_argument("--blender",type=Path,required=True)
    cli.add_argument("--godot",type=Path,required=True)
    args=cli.parse_args()
    result={"Blender":validate(args.blender,"Blender"),"Godot":validate(args.godot,"Godot")}
    print("AURA_BENT_GAZE_PIXELS_OK: "+json.dumps(result,ensure_ascii=False))
