"""Measure optical ownership and preserved silhouette in real loaded Player/Cycles images."""
import argparse
from collections import Counter
import json
from pathlib import Path

from verify_story_lip_craft_renders import frame

PLAY_ROI=(260,185,725,460)
CYCLES_ROI=(105,65,283,213)
COLORS={(0,255,0):"pupil",(255,0,0):"iris",(0,0,255):"ring"}
ROLES=("kisi-11","kisi-25")


def load(path,expect):
    width,height,pixels,_=frame(path)
    if (width,height)!=expect:
        raise ValueError(f"{path.name}: gerçek optik kadraj sabit boyutu kaybetti.")
    return pixels


def visible(row,x):
    return tuple(row[3*x:3*x+3])


def color_tag(p,is_godot):
    if is_godot:return COLORS.get(p)
    # Cycles captures PBR and the diagnostic dyes through its real film
    # transform. Saturated green/red/blue differ much more than skin light.
    red,green,blue=p
    if green>120 and green-red>27 and green-blue>27:return "pupil"
    if blue>120 and blue-red>36 and blue-green>30:return "ring"
    if red>120 and red-green>38 and red-blue>48:return "iris"
    return None


def mask(image,box,*,godot):
    x0,y0,x1,y1=box
    counts=Counter()
    colors={}
    for y in range(y0,y1):
        for x in range(x0,x1):
            tag=color_tag(visible(image[y],x),godot)
            if tag:
                colors[(x,y)]=tag
                counts[tag]+=1
    return counts,colors


def changed(a,b,box,level):
    x0,y0,x1,y1=box
    total=0
    for y in range(y0,y1):
        for x in range(x0,x1):
            total+=max(abs(p-q) for p,q in zip(visible(a[y],x),visible(b[y],x),strict=True))>level
    return total


def split_edges(colors,tag):
    """Count detached line islands ahead of the main optic on each row."""
    rows:dict[int,list[int]]={}
    for (x,y),kind in colors.items():
        if kind==tag:rows.setdefault(y,[]).append(x)
    return sum(sum(b-a>1 for a,b in zip(sorted(x),sorted(x)[1:])) for x in rows.values())


def godot_evidence(source,candidate):
    out={}
    dim=960,640
    paths=(source,candidate)
    for role in ROLES:
        values={}
        for pose in ("open","gaze","closed"):
            old,new=[mask(load(path/f"{role}-right-{pose}-ownership.png",dim),PLAY_ROI,godot=True) for path in paths]
            full_before,full_after=set(old[1]),set(new[1])
            if full_before!=full_after:
                raise ValueError(f"{role}/{pose}: gözün gerçek dış silueti veya kapanma açıklığı farklı.")
            if pose=="closed":
                if full_after:
                    raise ValueError(f"{role}: gerçek kapalı gözde pigment veya göz bebeği görünüyor.")
                continue
            if (new[0]["pupil"]<1.6*old[0]["pupil"] or new[0]["iris"]<1.45*old[0]["iris"] or
                new[0]["ring"]<=1100 or new[0]["ring"]>=old[0]["ring"]):
                raise ValueError(f"{role}/{pose}: katmanlar pigment ve bağımsız göz çevresini görünür kılmadı.")
            values[pose]={
                "önce":dict(old[0]),"sonra":dict(new[0]),
                "iris_kesik":(split_edges(old[1],"iris"),split_edges(new[1],"iris")),
                "dış_siluet":len(full_after),
            }
        prefix=f"{role}-right-open"
        opening=[load(path/f"{prefix}.png",dim) for path in paths]
        hidden=[load(path/f"{prefix}-without-edits.png",dim) for path in paths]
        visible_change=changed(*opening,PLAY_ROI,level=10)
        guarded_change=changed(*hidden,PLAY_ROI,level=10)
        if not (visible_change>1200 and guarded_change<=5):
            raise ValueError(f"{role}: PBR farkı gerçek düzenlenen optik yüzeylere bağlı değil.")
        values["pbr_farkı"]=visible_change
        values["iki_yüzey_gizli_fark"]=guarded_change
        out[role]=values
    return out


def cycles_evidence(folder):
    out={}
    dim=400,272
    for role in ROLES:
        old,new=[mask(load(folder/f"{role}-open-{state}-ownership.png",dim),CYCLES_ROI,godot=False)
                 for state in ("before","after")]
        if not (new[0]["pupil"]>=1.35*old[0]["pupil"] and
                new[0]["iris"]>=1.25*old[0]["iris"] and new[0]["ring"]>=600 and
                .93<=len(new[1])/len(old[1])<=1.13):
            raise ValueError(f"{role}: gerçek Cycles katmanları veya görünür iris sınırı kayboldu: {old[0]}, {new[0]}.")
        variants=[["pbr","without-edits"],["pbr","without-edits"]]
        old_open,old_control=[load(folder/f"{role}-open-before-{kind}.png",dim) for kind in variants[0]]
        new_open,new_control=[load(folder/f"{role}-open-after-{kind}.png",dim) for kind in variants[1]]
        primary=changed(old_open,new_open,CYCLES_ROI,level=22)
        residual=changed(old_control,new_control,CYCLES_ROI,level=22)
        if not (primary>=500 and residual<primary*.18):
            raise ValueError(f"{role}: Cycles farkı yerel optiğe bağlanmadı: {primary}, {residual}.")
        out[role]={"önce":dict(old[0]),"sonra":dict(new[0]),"pbr_farkı":primary,"iki_yüzey_gizli_fark":residual}
    return out


if __name__=="__main__":
    cli=argparse.ArgumentParser()
    for key in ("before","after","cycles"):cli.add_argument("--"+key,type=Path,required=True)
    opt=cli.parse_args()
    print(json.dumps({"Godot":godot_evidence(opt.before,opt.after),"Cycles":cycles_evidence(opt.cycles)},
                     ensure_ascii=False))
