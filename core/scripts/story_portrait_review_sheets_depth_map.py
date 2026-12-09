"""Exact bounded face-ray comparison in a fixed orthographic pixel grid."""
from __future__ import annotations

from array import array
import struct

from story_portrait_review_sheets_png import HEIGHT, WIDTH, write_rgb
from story_portrait_review_sheets_silhouette_mask import (
    HALF, MAX_CANDIDATES, MAX_TRIANGLES, PIXELS, SUBPIXEL, clip, edge, fixed_point,
)

QUANTUM=10_000 # 0.1 mm per unit, source Blender units are meters.
MAX_RAY=80_000
MAX_DELTA=3200
THRESHOLD=3
NEITHER=-32768
ONLY_BEFORE=-32767
ONLY_AFTER=32767
RAY_BYTES=PIXELS*4
MAP_BYTES=PIXELS*2
_STATS=("ortak","sabit","yaklasan","uzaklasan","yalniz_once","yalniz_sonra",
        "ortanca_q","en_yakin_q","en_uzak_q")
PALETTE={
    "bos":(19,26,35),
    "yalniz_once":(249,202,79),
    "yalniz_sonra":(210,144,238),
    "sabit":(114,129,146),
    "yaklasan1":(249,149,116),"yaklasan2":(244,103,87),"yaklasan3":(220,58,67),
    "uzaklasan1":(132,204,217),"uzaklasan2":(65,174,207),"uzaklasan3":(26,121,175),
}


def sample(value):
    x,y=fixed_point(value)
    return x,y,round(value[2]*QUANTUM)


class NearestFace:
    """Pixel-centre, winding-independent, nearest geometric depth (not photo-color)."""
    def __init__(self):
        self.depth=array("i",[0])*PIXELS
        self.candidates=0
        self.triangles=0

    def add(self,a,b,c):
        self.triangles+=1
        clip(self.triangles<=MAX_TRIANGLES,"Ortak portre derinlik üçgeni sayısı sınırı aşıyor.")
        area=edge(a,b,c[0],c[1])
        if area==0:
            return
        if area<0:
            b,c=c,b
            area=-area
        x1=max(0,(min(a[0],b[0],c[0])-HALF+SUBPIXEL-1)//SUBPIXEL)
        x2=min(WIDTH-1,(max(a[0],b[0],c[0])-HALF)//SUBPIXEL)
        y1=max(0,(min(a[1],b[1],c[1])-HALF+SUBPIXEL-1)//SUBPIXEL)
        y2=min(HEIGHT-1,(max(a[1],b[1],c[1])-HALF)//SUBPIXEL)
        if x1>x2 or y1>y2:
            return
        self.candidates+=(x2-x1+1)*(y2-y1+1)
        clip(self.candidates<=MAX_CANDIDATES,"Portre derinlik örnekleri hesaplama sınırını aşıyor.")
        # Orthographic ray depth is affine across each screen triangle.
        # Using deterministic integer barycentrics leaves < 0.1 mm rounding
        # and shares the same subpixel coverage convention as silhouette.
        weights=((b,c),(c,a),(a,b))
        col=[-(end[1]-start[1])*SUBPIXEL for start,end in weights]
        row=[(end[0]-start[0])*SUBPIXEL for start,end in weights]
        cx,cy=SUBPIXEL*x1+HALF,SUBPIXEL*y1+HALF
        v0,v1,v2=[edge(start,end,cx,cy) for start,end in weights]
        d0,d1,d2=col
        y0,y1_step,y2_step=row
        za,zb,zc=a[2],b[2],c[2]
        clip(all(0<depth<=MAX_RAY for depth in (za,zb,zc)),"Yüz derinliği yerel kamera sınırının dışında.")
        target=self.depth
        half=area//2
        for y in range(y1,y2+1):
            u0,u1,u2=v0,v1,v2
            begin=y*WIDTH+x1
            for index in range(begin,begin+x2-x1+1):
                if u0>=0 and u1>=0 and u2>=0:
                    hit=(u0*za+u1*zb+u2*zc+half)//area
                    old=target[index]
                    if old==0 or hit<old:
                        target[index]=hit
                u0+=d0
                u1+=d1
                u2+=d2
            v0+=y0
            v1+=y1_step
            v2+=y2_step


def ray_bytes(values):
    clip(len(values)==PIXELS and max(values)<=MAX_RAY and min(values)>=0 and any(values),
         "Yüz örnekleri boş veya derinlik alanının dışında.")
    return struct.pack(f"<{PIXELS}I",*values)


def decode_rays(raw):
    clip(len(raw)==RAY_BYTES,"Yüz derinlik tablosunun bayt sayısı geçersiz.")
    values=struct.unpack(f"<{PIXELS}I",raw)
    clip(any(values) and max(values)<=MAX_RAY,"Yüz örnekleri boş veya derinlik alanının dışında.")
    return values


def delta(before,after):
    clip(len(before)==PIXELS and len(after)==PIXELS,"İki derinlik tablosunun piksel sayısı eşit olmalı.")
    values=[]
    for old,new in zip(before,after,strict=True):
        if old and new:
            value=old-new
            clip(abs(value)<=MAX_DELTA,"Yüz yüzeyleri ortak derinlik farkı sınırını aşıyor.")
        else:
            value=ONLY_BEFORE if old else ONLY_AFTER if new else NEITHER
        values.append(value)
    return values


def encode_map(values):
    statistics(values)
    return struct.pack(f"<{PIXELS}h",*values)


def decode_map(raw):
    clip(len(raw)==MAP_BYTES,"Portre derinlik tablosu 320 × 320 işaretli sayı içermeli.")
    result=struct.unpack(f"<{PIXELS}h",raw)
    statistics(result)
    return result


def statistics(data):
    clip(len(data)==PIXELS,"Portre derinlik tablosunun boyutu farklı.")
    old_only=new_only=stable=near=far=near_max=far_max=0
    histogram={}
    for value in data:
        if value==NEITHER:
            continue
        if value==ONLY_BEFORE:
            old_only+=1
            continue
        if value==ONLY_AFTER:
            new_only+=1
            continue
        clip(type(value) is int and -MAX_DELTA<=value<=MAX_DELTA,"Derinlik farkı veya özel değer geçersiz.")
        histogram[value]=histogram.get(value,0)+1
        if value>=THRESHOLD:
            near+=1
            near_max=max(near_max,value)
        elif value<=-THRESHOLD:
            far+=1
            far_max=max(far_max,-value)
        else:
            stable+=1
    common=near+far+stable
    clip(common>=500,"İki gerçek yüz arasında yeterli ortak inceleme örneği bulunamadı.")
    target=(common-1)//2
    acc=0
    median=0
    for value,count in sorted(histogram.items()):
        acc+=count
        if acc>target:
            median=value
            break
    return dict(zip(_STATS,(common,stable,near,far,old_only,new_only,median,near_max,far_max),strict=True))


def palette_for(value):
    if value==NEITHER:
        return "bos"
    if value==ONLY_BEFORE:
        return "yalniz_once"
    if value==ONLY_AFTER:
        return "yalniz_sonra"
    if abs(value)<THRESHOLD:
        return "sabit"
    band=1 if abs(value)<10 else 2 if abs(value)<30 else 3
    return f"{'yaklasan' if value>0 else 'uzaklasan'}{band}"


def overlay_rows(values):
    clip(len(values)==PIXELS,"Derinlik katmanının görüntü boyutu farklı.")
    shades={key:bytes(rgb) for key,rgb in PALETTE.items()}
    pixels=[shades[palette_for(value)] for value in values]
    return [b"".join(pixels[i:i+WIDTH]) for i in range(0,PIXELS,WIDTH)]


def overlay(values):
    return write_rgb(overlay_rows(values),WIDTH,HEIGHT)
