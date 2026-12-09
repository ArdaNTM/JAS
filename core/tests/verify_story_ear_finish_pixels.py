"""Measure unchanged ownership, actual PBR tint and unrelated pixels after import."""
import argparse
import json
from pathlib import Path
from statistics import median

from verify_story_lip_craft_renders import frame

PALETTE={"left":(0,255,0),"right":(0,0,255)}
VIEWS=("front","left","right")
ROLES=("kisi-11","kisi-25")


def load(path,dims):
    w,h,rows,_=frame(path)
    if (w,h)!=dims:
        raise AssertionError(f"{path.name}: aynı gerçek önizleme boyutu gerekli.")
    return rows


def rgb_at(rows,x,y):
    return tuple(rows[y][3*x:3*x+3])


def chroma(value):
    return max(value)-min(value)


def channel_median(rows,points):
    data=[rgb_at(rows,x,y) for x,y in points]
    return tuple(round(median(rgb[i] for rgb in data),1) for i in range(3))


def colors(rows,ic):
    ids=set()
    expected=bytes(ic)
    for y,row in enumerate(rows):
        for x in range(len(row)//3):
            offset=x*3
            if row[offset:offset+3]==expected:ids.add((x,y))
    return ids


def differences(a,b,threshold=3):
    return {(x,y) for y,(line1,line2) in enumerate(zip(a,b,strict=True))
            for x in range(len(line1)//3)
            if max(abs(line1[x*3+k]-line2[x*3+k]) for k in range(3))>threshold}


def godot_evidence(source,candidate):
    out={}
    dim=960,640
    paths=(source,candidate)
    snapshots=[json.loads((folder/"mesh-state.json").read_bytes()) for folder in paths]
    if snapshots[0]!=snapshots[1] or set(snapshots[0])!={"kisi-11","kisi-25","kisi-16"}:
        raise AssertionError("Ağ, mimik, iskelet veya kulak dışındaki malzeme değişti.")
    for role in ROLES:
        out[role]={}
        for view in VIEWS:
            name=f"{role}-{view}"
            ordinary=[load(path/f"{name}.png",dim) for path in paths]
            owner=[load(path/f"{name}-ownership.png",dim) for path in paths]
            hidden=[load(path/f"{name}-without-ears.png",dim) for path in paths]
            if differences(*hidden):
                raise AssertionError(f"{name}: kulaklar gizlenince başka bir yüzey değişti.")
            proof={}
            union=set()
            for side in PALETTE:
                points,latest=[colors(shot,PALETTE[side]) for shot in owner]
                if points!=latest:
                    raise AssertionError(f"{name}/{side}: yüzeye ait dış çizgi değişti.")
                if side!=view and view!="front":
                    if points:raise AssertionError(f"{name}: karşı kulak ayrı odakta açığa çıktı.")
                    continue
                if len(points)<(600 if view=="front" else 30000):
                    raise AssertionError(f"{name}/{side}: gerçek kıkırdak kamerada görünmüyor.")
                old,new=[channel_median(shot,points) for shot in ordinary]
                if chroma(old)>18 or not (chroma(new)>=24 and max(new)<min(old)-14):
                    raise AssertionError(f"{name}/{side}: normal PBR, gerçek ten boyamasına geçmedi: {old} → {new}.")
                if not (new[0]>new[1]>new[2] if role=="kisi-11" else new[0]<new[1]<new[2]):
                    raise AssertionError(f"{name}/{side}: görünen kulak oyuncunun özgün ten tonuna ait değil.")
                proof[side]={"shape_pixels":len(points),"before_rgb":old,"after_rgb":new}
                union|=points
            changed=differences(*ordinary)
            # Tiny edge AA or overdraw can never account for an unrelated
            # material change. Compare interior ownership without shrinking it.
            halo={(x+dx,y+dy) for x,y in union for dx in (-1,0,1) for dy in (-1,0,1)}
            if len(changed&union)<.94*len(union) or len(changed-halo)>3:
                raise AssertionError(f"{name}: gerçek boya farkı yalnız kulak kabuğuna ait değil.")
            out[role][view]={"ownership":proof,"pbr_pixels":len(changed),"unrelated":len(changed-halo),"hidden_control":0}
    return out


def cycles_evidence(folder):
    dim=400,272
    out={}
    for role in ROLES:
        out[role]={}
        for side in ("l","r"):
            name=f"{role}-{side}"
            controls=[load(folder/f"{name}-{tag}.png",dim) for tag in ("white-control","native","ownership")]
            area=set()
            for y,row in enumerate(controls[2]):
                for x in range(len(row)//3):
                    r,g,b=rgb_at(controls[2],x,y)
                    if g>120 and g-r>30 and g-b>24:area.add((x,y))
            if len(area)<4500:raise AssertionError(f"{name}: Cycles kulak yüzeyine sahiplik atayamadı.")
            white,artist=[channel_median(shot,area) for shot in controls[:2]]
            if max(white)>245 or chroma(artist)<chroma(white)+9 or sum(white)-sum(artist)<25:
                raise AssertionError(f"{name}: Blender'da gerçek boyalı malzeme nötr kontrolle aynı kaldı.")
            if not (artist[0]>artist[1]>artist[2] if role=="kisi-11" else artist[0]<artist[1]<artist[2]):
                raise AssertionError(f"{name}: Cycles'ta özgün ten tonu kayboldu.")
            out[role][side]={"before_white_control":white,"authored_native":artist,"ear_pixels":len(area)}
    return out


if __name__=="__main__":
    cli=argparse.ArgumentParser()
    for key in ("before","after","cycles"):cli.add_argument("--"+key,type=Path,required=True)
    opt=cli.parse_args()
    print(json.dumps({"Godot":godot_evidence(opt.before,opt.after),"Cycles":cycles_evidence(opt.cycles)},
                     ensure_ascii=False))
