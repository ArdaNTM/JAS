"""Measure the nasal spur in the exported Godot player's real ownership raster.

The fixed boxes are registered to the two synthetic 960×640 right-closeup
fixtures, not to arbitrary character anatomy. Count interruptions and the
length of disconnected green preceding the main lower-lid strip. PBR and
lower-hidden frames guard against comparing two different views as a fix.
"""
import argparse
from itertools import groupby
import json
from pathlib import Path

from verify_story_lip_craft_renders import frame

WIDTH=960
HEIGHT=640
CROPS={"kisi-11": (305,471,350,410), "kisi-25": (274,501,362,418)}
GREEN=(0,255,0)


def load(source:Path):
    width,height,pixels,_=frame(source)
    if (width,height)!=(WIDTH,HEIGHT):
        raise AssertionError(f"Native tek göz görüntüsü 960×640 değil: {source}.")
    return pixels


def read_pixel(image,x,y):
    at=3*x
    return tuple(image[y][at:at+3])


def green_runs(image,crop):
    x_min,x_max,y_min,y_max=crop
    result=[]
    for y in range(y_min,y_max):
        row=(read_pixel(image,x,y)==GREEN for x in range(x_min,x_max))
        runs=[sum(1 for _ in group) for green,group in groupby(row) if green]
        if runs:result.append(runs)
    return {"kesik":sum(len(runs)-1 for runs in result),
            "kopuk_piksel":sum(sum(runs[:-1]) for runs in result),
            "alt_kapak_piksel":sum(sum(runs) for runs in result)}


def changed(file_a,file_b,crop,*,threshold):
    x_min,x_max,y_min,y_max=crop
    a,b=load(file_a),load(file_b)
    return sum(max(abs(u-v) for u,v in zip(read_pixel(a,x,y),read_pixel(b,x,y)))>threshold
               for y in range(y_min,y_max) for x in range(x_min,x_max))


def verify(before,after):
    measurements={}
    for role,box in CROPS.items():
        name=f"{role}-right-partial"
        prefix=[folder/name for folder in (before,after)]
        masks=[green_runs(load(item.with_name(item.name+"-ownership.png")),box) for item in prefix]
        old,new=masks
        if not (old["kesik"]>=30 and new["kesik"]<=old["kesik"]*.90 and
                new["kopuk_piksel"]<=old["kopuk_piksel"]*.88 and new["alt_kapak_piksel"]>=old["alt_kapak_piksel"]):
            raise AssertionError(f"{role}: gerçek kapak temasındaki parçalı çizgi azalmadı: {masks}.")
        visible=changed(*(p.with_suffix(".png") for p in prefix),box,threshold=5)
        without=changed(*(p.with_name(p.name+"-without-lower.png") for p in prefix),box,threshold=5)
        if not (visible>300 and without<visible*.14):
            raise AssertionError(f"{role}: gerçek PBR farkı alt kapakta izole olmadı ({visible}, {without}).")
        measurements[role]={"önce":old,"sonra":new,"pbr_farkı":visible,"alt_gizli_fark":without}
    print(json.dumps(measurements,ensure_ascii=False))


if __name__=="__main__":
    cli=argparse.ArgumentParser()
    cli.add_argument("--once",type=Path,required=True)
    cli.add_argument("--sonra",type=Path,required=True)
    arg=cli.parse_args()
    verify(arg.once,arg.sonra)
