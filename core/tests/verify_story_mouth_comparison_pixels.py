"""Incremental pixel proof for the real isolated Godot portrait pair."""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from verify_story_lip_craft_renders import frame


def actual_difference(original,revised):
    width,height,before,_=original
    w,h,after,_=revised
    if (w,h)!=(width,height) or (w,h)!=(320,200):
        raise AssertionError("Eş portre pencerelerinin gerçek çözünürlüğü değişti.")
    changed=local=0
    for y,(a,b) in enumerate(zip(before,after,strict=True)):
        for x in range(width):
            ch=3*x
            if max(abs(a[ch+i]-b[ch+i]) for i in range(3))<18:
                continue
            changed+=1
            if w*.17<x<w*.83 and h*.25<y<h*.76:
                local+=1
    return {"piksel":changed,"agiz":local,"toplam":width*height}


def verify(folder:Path):
    keys=("notr-a","notr-b","referans-a","acik-b","referans-o","yuvarlak-b","referans-karisim","karisim-b")
    pictures={label:frame(folder/(label+".png")) for label in keys}
    neutral=pictures["notr-a"]
    if len(set(b"".join(neutral[2])))<40:
        raise AssertionError("Oluşturulan A görüntüsü gerçek yüz yerine düz arka plan.")
    if any(pictures[key][2]!=neutral[2] for key in ("notr-b","referans-a","referans-o","referans-karisim")):
        raise AssertionError("B değişirken A referansı aynı görüntüyü korumadı.")
    result={}
    for key in ("acik-b","yuvarlak-b","karisim-b"):
        result[key]=actual_difference(neutral,pictures[key])
        row=result[key]
        if not 240<=row["agiz"]<=row["toplam"]*.19 or row["agiz"]<row["piksel"]*.98:
            raise AssertionError("B değişikliği gerçek ağız biçiminin yerel piksel sınırına bağlı değil.")
    result["aciktan_yuvarlaga"]=actual_difference(pictures["acik-b"],pictures["yuvarlak-b"])
    result["tamdan_karisima"]=actual_difference(pictures["yuvarlak-b"],pictures["karisim-b"])
    if min(result[key]["agiz"] for key in ("aciktan_yuvarlaga","tamdan_karisima"))<210:
        raise AssertionError("Seçilen biçim veya karışım, gerçek B görüntüsünü değiştirmedi.")
    return result


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--kareler",type=Path,required=True)
    args=parser.parse_args()
    print("AURA_MOUTH_COMPARISON_PIXELS_OK:",json.dumps(verify(args.kareler),ensure_ascii=False))


if __name__=="__main__":
    main()
