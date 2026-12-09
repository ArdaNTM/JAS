"""Deterministic bounded contour coverage and its reversible semantic overlay.

This is a fixed-resolution geometry projection. It performs no image
recognition and never labels shading or surface color as geometry.
"""
from __future__ import annotations

import math

from story_portrait_review_sheets_png import HEIGHT, WIDTH, write_rgb

SUBPIXEL = 256
HALF = SUBPIXEL//2
PIXELS = WIDTH*HEIGHT
MAX_CANDIDATES = 18_000_000
MAX_TRIANGLES = 175_000
# Distinct lightness assists color-impaired readers. Exact direct-color marks
# also allow the numerical report to be cross-checked from the saved overlay.
FIELDS = (
    (19,26,35),  # neither edition
    (255,171,56),  # before only
    (62,224,199),  # after only
    (127,140,159),  # overlap
)
REGIONS = ("bas","yuz")


def clip(condition: bool,text: str):
    if not condition:
        raise ValueError(text)


def edge(a,b,x,y):
    return (b[0]-a[0])*(y-a[1])-(b[1]-a[1])*(x-a[0])


def fixed_point(value):
    """Blender normalized coordinates → point in a top-down raster."""
    x,y,z=value
    clip(all(math.isfinite(v) for v in (x,y,z)) and -.00005<x<1.00005 and -.00005<y<1.00005 and .03<z<8.,
         "Portre üçgeni onaylı ortak kamera alanının dışında.")
    return round(x*WIDTH*SUBPIXEL),round((1-y)*HEIGHT*SUBPIXEL)


class Coverage:
    """Union of closed projected triangles at the pixel centers."""
    def __init__(self):
        self.data=bytearray(PIXELS)
        self.candidates=0
        self.triangles=0

    def add(self,a,b,c):
        self.triangles+=1
        clip(self.triangles<=MAX_TRIANGLES,"Portre incelemesindeki üçgen sayısı sınırı aşıyor.")
        area=edge(a,b,*c)
        if not area:
            return
        if area<0:
            b,c=c,b
        x1=max(0,(min(a[0],b[0],c[0])-HALF+SUBPIXEL-1)//SUBPIXEL)
        x2=min(WIDTH-1,(max(a[0],b[0],c[0])-HALF)//SUBPIXEL)
        y1=max(0,(min(a[1],b[1],c[1])-HALF+SUBPIXEL-1)//SUBPIXEL)
        y2=min(HEIGHT-1,(max(a[1],b[1],c[1])-HALF)//SUBPIXEL)
        if x1>x2 or y1>y2:
            return
        self.candidates+=(x2-x1+1)*(y2-y1+1)
        clip(self.candidates<=MAX_CANDIDATES,"Portre izdüşümü hesaplama sınırını aşıyor.")
        corners=((a,b),(b,c),(c,a))
        column=[-(end[1]-start[1])*SUBPIXEL for start,end in corners]
        row=[(end[0]-start[0])*SUBPIXEL for start,end in corners]
        cx,cy=SUBPIXEL*x1+HALF,SUBPIXEL*y1+HALF
        at=[edge(start,end,cx,cy) for start,end in corners]
        d0,d1,d2=column
        y0,y1_step,y2_step=row
        v0,v1,v2=at
        target=self.data
        for y in range(y1,y2+1):
            u0,u1,u2=v0,v1,v2
            begin=y*WIDTH+x1
            for index in range(begin,begin+x2-x1+1):
                if not target[index] and u0>=0 and u1>=0 and u2>=0:
                    target[index]=1
                u0+=d0
                u1+=d1
                u2+=d2
            v0+=y0
            v1+=y1_step
            v2+=y2_step


def binary(raw: bytes) -> bytes:
    clip(len(raw)==PIXELS and max(raw)<=1 and any(raw),
         "Portre maskesi boş, geçersiz veya beklenen boyutta değil.")
    return raw


def mask_pairs(before: bytes,after: bytes):
    old,new=binary(before),binary(after)
    return bytes(a+2*b for a,b in zip(old,new,strict=True))


def union_fits(head:bytes,face:bytes):
    return all(not f or h for h,f in zip(binary(head),binary(face),strict=True))


def coverage_record(both: bytes) -> dict:
    clip(len(both)==PIXELS and max(both)<=3,"Portre katmanı geçersiz renk sınıfı içeriyor.")
    seen=[0]*4
    old=[WIDTH,HEIGHT,-1,-1]
    new=old.copy()
    for i,category in enumerate(both):
        seen[category]+=1
        if category:
            y,x=divmod(i,WIDTH)
            for box,side in ((old,1),(new,2)):
                if category&side:
                    box[0]=min(box[0],x)
                    box[1]=min(box[1],y)
                    box[2]=max(box[2],x)
                    box[3]=max(box[3],y)
    clip(old[2]>=0 and new[2]>=0,"İki portre sürümünde de gerçek bir izdüşüm bulunmalı.")
    return {"ortak":seen[3],"eklenen":seen[2],"cikarilan":seen[1],"once_kutu":old,"sonra_kutu":new}


def overlay_png(categories: bytes) -> bytes:
    table=[bytes(rgb) for rgb in FIELDS]
    # The report later decodes every exact PNG color back to these categories.
    coverage_record(categories)
    rows=[b"".join(table[v] for v in categories[start:start+WIDTH]) for start in range(0,PIXELS,WIDTH)]
    return write_rgb(rows,WIDTH,HEIGHT)


def decode_overlay(rows: list[bytes]) -> bytes:
    clip(len(rows)==HEIGHT and all(len(row)==WIDTH*3 for row in rows),"Siluet görüntüsünün boyutu geçersiz.")
    table={bytes(color):i for i,color in enumerate(FIELDS)}
    try:
        colors=bytes(table[row[i:i+3]] for row in rows for i in range(0,len(row),3))
    except KeyError as error:
        raise ValueError("Siluet görüntüsündeki işaretler doğrulanamadı.") from error
    coverage_record(colors)
    return colors
