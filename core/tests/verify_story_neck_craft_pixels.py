"""Measure both real native Cycles source pairs and loaded Godot material views."""
import argparse
import json
from pathlib import Path

from verify_story_lip_craft_renders import frame


def same_size(*images):
    if len({(i[0],i[1]) for i in images})!=1 or len({i[3] for i in images})!=len(images):
        raise AssertionError("Eş ölçülü, ayrı gerçek görüntüler gerekli.")


def delta(original,edited,value,region):
    same_size(original,edited)
    w,h,before,_=original
    _,_,after,_=edited
    area=local=0
    peak=0
    left,top,right,bottom=region
    for y,(prior,later) in enumerate(zip(before,after,strict=True)):
        for x in range(w):
            i=x*3
            diff=max(abs(prior[i+k]-later[i+k]) for k in range(3))
            if diff>=value:
                area+=1
                peak=max(peak,diff)
                if left*w<=x<=right*w and top*h<=y<=bottom*h:
                    local+=1
    return area,local,peak


def source_pair(path,key):
    a=frame(path/f"{key}-once.png")
    b=frame(path/f"{key}-sonra.png")
    area,local,peak=delta(a,b,12,(.12,.10,.88,.93))
    if not (65<=area<=a[0]*a[1]*.08 and local>=.75*area and peak>=18):
        raise AssertionError("Kaynak boyun bölgelerine bağlı gerçek Blender farkı ölçülemedi.")
    return {"piksel":area,"yerel":local,"tepe":peak,"once":a[3],"sonra":b[3]}


def material_set(path,key):
    source,normal,paint=(frame(path/f"{key}-{suffix}.png") for suffix in ("malzeme","normal","pigment"))
    same_size(source,normal,paint)
    w,h,_,_=source
    result={}
    for mode,img in (("normal",normal),("pigment",paint)):
        area,local,peak=delta(source,img,11,(.06,0.,.94,1.))
        if not (w*h*.20<=area<=w*h*.60 and local>=.97*area and peak>=25):
            raise AssertionError("Yerel Godot malzeme modu gerçek seçili boyun karelerini korumadı.")
        for points in ((0,0),(w-1,0),(w-1,h-1)):
            x,y=points
            if source[2][y][x*3:x*3+3]!=img[2][y][x*3:x*3+3]:
                raise AssertionError("Boyun yüzey düğmesi arka planı değiştirdi.")
        result[mode]={"yuzey_pikselleri":area,"tepe":peak,"sha256":img[3]}
    return {"modlar":result,"kaynak_sha256":source[3]}


def verify(blender,godot):
    report={}
    for role in ("kisi-1","kisi-25"):
        for frame_id in (9,10):
            key=f"{role}-{frame_id}"
            report[key]={"Blender":source_pair(blender,key),"Godot":material_set(godot,key)}
        a,b=(frame(godot/f"{role}-{i}-malzeme.png") for i in (9,10))
        if delta(a,b,16,(0.,0.,1.,1.))[0]<a[0]*a[1]*.10:
            raise AssertionError("Ön ve üç çeyrek Godot kadrajları aynı kaldı.")
    return report


if __name__=="__main__":
    cli=argparse.ArgumentParser()
    cli.add_argument("--blender",type=Path,required=True)
    cli.add_argument("--godot",type=Path,required=True)
    args=cli.parse_args()
    print("AURA_NECK_CRAFT_PIXELS_OK: "+json.dumps(verify(args.blender,args.godot),ensure_ascii=False))
