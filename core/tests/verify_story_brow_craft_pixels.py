"""Measure local image changes between paired native software-rendered portraits."""
from pathlib import Path
import argparse
import json

from verify_story_lip_craft_renders import frame


def changes(original,sculpted,engine,pose):
    w,h,before,a=frame(original)
    x,y,after,b=frame(sculpted)
    if (w,h)!=(x,y) or a==b:
        raise AssertionError("Aynı boyda, ayrı gerçek yerel kaş kareleri gerekli.")
    bounds=(.16,.25,.92,.79) if engine=="Blender" else (.24,.22,.79,.51)
    low_count=900 if engine=="Blender" else 3600
    significant=local=0
    lo=[w,h];hi=[0,0]
    for j,(olda,newa) in enumerate(zip(before,after,strict=True)):
        for i in range(w):
            q=3*i
            d=max(abs(olda[q+p]-newa[q+p]) for p in (0,1,2))
            if d<16:continue
            significant+=1
            if bounds[0]*w<=i<=bounds[2]*w and bounds[1]*h<=j<=bounds[3]*h:
                local+=1
            lo[0]=min(lo[0],i);lo[1]=min(lo[1],j)
            hi[0]=max(hi[0],i);hi[1]=max(hi[1],j)
    if not (low_count<=significant<w*h*.06 and local>=significant*(.94 if engine=="Blender" else .998)):
        raise AssertionError(f"{engine}/{pose}: sabit kamerada kaş dışı fark oluştu.")
    if engine=="Godot":
        # Same unedited scene, eyes, chin and lighting, not a crop swap.
        if before[0]!=after[0] or before[-1]!=after[-1] or before[int(h*.78):]!=after[int(h*.78):]:
            raise AssertionError("Kaş işçiliği korunmuş alt yüzü veya oda görüntüsünü değiştirdi.")
    return {"piksel":significant,"yerel":local,"cevre":[*lo,*hi],"once":a,"sonra":b}


def verify(blender,godot):
    result={}
    for engine,root,first,last in (("Blender",blender,"once","sonra"),("Godot",godot,"old","fixed")):
        result[engine]={}
        for role in ("kisi-11","kisi-25"):
            for pose in ("notr","mimik"):
                name=f"{role}-{pose}"
                result[engine][name]=changes(root/f"{name}-{first}.png",root/f"{name}-{last}.png",engine,pose)
            neutral=result[engine][role+"-notr"]
            expression=result[engine][role+"-mimik"]
            if neutral["cevre"]==expression["cevre"]:
                raise AssertionError("Etkin kaş mimiği aynı fiziksel bölgeyi değiştirmeden kaldı.")
    return result


if __name__=="__main__":
    cli=argparse.ArgumentParser()
    cli.add_argument("--blender",type=Path,required=True)
    cli.add_argument("--godot",type=Path,required=True)
    args=cli.parse_args()
    print("AURA_BROW_CRAFT_PIXELS_OK: "+json.dumps(verify(args.blender,args.godot),ensure_ascii=False))
