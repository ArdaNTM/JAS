"""Measure real fixed Cycles geometry and Godot material-only frame pairs."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import struct
import sys

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from story_portrait_review_sheets_png import read_rgb, SHEET_HEIGHT, SHEET_WIDTH

ROLES=("kisi-3","kisi-20")
ANGLES=("on","uc-ceyrek")


def frame(path):
    if path.is_symlink() or not path.is_file() or path.stat().st_size>4*1024*1024:
        raise ValueError(f"{path.name}: yerel boyutlu sabit kamera karesi gerekli.")
    blob=path.read_bytes()
    if len(blob)<64:
        raise ValueError("Kamera karesi eksik.")
    w,h=struct.unpack_from(">II",blob,16)
    if not 200<=w<=SHEET_WIDTH or not 180<=h<=SHEET_HEIGHT:
        raise ValueError("Yerel kadrajın doğrulama boyutu geçersiz.")
    rgb=read_rgb(blob,w,h)
    return (w,h,rgb,hashlib.sha256(blob).hexdigest())


def witness(source,revised,*,engine):
    width,height,before,first=frame(source)
    w,h,after,second=frame(revised)
    if (w,h)!=(width,height) or first==second:
        raise ValueError(f"{engine}: aynı kamera için iki farklı gerçek kare bekleniyor.")
    # Multipixel color changes must be concentrated around the actual area
    # of interest rather than a new light, background, or a stale frame.
    significant=[]
    level=32 if engine=="Blender" else 16
    for y,(a,b) in enumerate(zip(before,after,strict=True)):
        for x in range(width):
            ch=3*x
            change=max(abs(a[ch+i]-b[ch+i]) for i in range(3))
            if change>=level:
                significant.append((x,y,change))
    if len(significant)<160 or len(significant)>width*height*.40:
        raise AssertionError(f"{engine}: dudak tonunun gerçek bölgesel ekran etkisi doğrulanmadı.")
    if engine=="Blender":
        within=sum(width*.18<x<width*.82 and height*.24<y<height*.69 for x,y,_ in significant)
        floor=.90
    else:
        within=sum(width*.09<x<width*.91 and height*.20<y<height*.80 for x,y,_ in significant)
        floor=.90
    share=within/len(significant)
    if share<floor:
        raise AssertionError(f"{engine}: dudak etrafı yerine kadrajın geri kalanı değişti.")
    return {"piksel":len(significant),"yerel_oran":round(share,4),
            "tepe_kanal_farki":max(strength for _,_,strength in significant),
            "once_izi":first,"sonra_izi":second}


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--blender",type=Path,required=True)
    parser.add_argument("--godot",type=Path,required=True)
    args=parser.parse_args()
    observed={"Blender":{},"Godot":{}}
    for role in ROLES:
        for shot in ANGLES:
            stem=f"{role}-{shot}"
            observed["Blender"][stem]=witness(args.blender/(stem+"-once.png"),
                args.blender/(stem+"-sonra.png"),engine="Blender")
        observed["Godot"][role]=witness(args.godot/(role+"-pigment-kapali.png"),
            args.godot/(role+"-pigment.png"),engine="Godot")
    print("AURA_LIP_CRAFT_PIXELS_OK",json.dumps(observed,ensure_ascii=False))


if __name__=="__main__":
    main()
