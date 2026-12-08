"""First-party safe editable pattern mesh and the authored fabric materials."""
from __future__ import annotations

import math

from story_costume_plan import FINISH, linear

# Place appliqué visibly over each known cut's existing garment detail, rather
# than allowing an arbitrary bone/object/file coordinate from the plan.
LOCATIONS={
    "saha-ceketi":(.064,-.096,.587,.015,.006),
    "atolye-onlugu":(.044,-.107,.523,.020,.013),
    "gozlem-pelerini":(.009,-.092,.752,.014,.006),
}


def fabrics(make, spec):
    body,edge=FINISH[spec["kumas"]]
    return (make("Öykü kumaşı · "+spec["kumas"],linear(spec["ana_renk"]),body),
            make("Öykü dikişi · "+spec["kumas"],linear(spec["ayrinti_rengi"]),edge))


def tagged(outfit, spec, sha):
    outfit.rig["aura_authored_costume_sha256"]=sha
    outfit.rig["aura_authored_costume_cut"]=spec["kiyafet"]
    outfit.rig["aura_authored_costume_finish"]=spec["kumas"]
    outfit.rig["aura_authored_costume_pattern"]=spec["desen"]
    outfit.rig["aura_authored_costume_base"]=spec["ana_renk"]
    outfit.rig["aura_authored_costume_trim"]=spec["ayrinti_rengi"]
    # Each stitch is a closed finite-thickness part using the same editable
    # torso/shoulder weights and exact edge material as the parent garment.
    if spec["desen"]=="yalin":
        return
    x,y,z,w,h=LOCATIONS[spec["kiyafet"]]
    # The patch uses the base pigment so each stitch maintains the chosen
    # contrasting trim hue even when attached to a trim-colored pocket flap.
    patch_rows=[[(x+(w+.004)*sign,y,z+offset) for sign in (-1,1)] for offset in (h+.004,-h-.004)]
    backing=outfit.shell("Öykü dikişi · dokuma zemin",patch_rows,mat=outfit.primary,direction="front",thickness=.0011)
    backing["aura_authored_stitch_base"]=True
    if spec["desen"]=="cift-dikis":
        segments=[((-w,-h),(w,-h)),((-w,h),(w,h))]
    else:
        loop=((0.,h),(w,0.),(0.,-h),(-w,0.))
        segments=list(zip(loop, loop[1:]+loop[:1]))
    for idx,((ax,az),(bx,bz)) in enumerate(segments,1):
        length=math.hypot(bx-ax,bz-az)
        t=.0013/length
        u,v=(bz-az)*t,(ax-bx)*t
        rows=[[(x+a+u*i,y-.002,z+b+v*i) for i in (-1,1)] for a,b in ((ax,az),(bx,bz))]
        stitch=outfit.shell(f"Öykü dikişi · {idx}",rows,mat=outfit.edge,direction="front",thickness=.0011)
        stitch["aura_authored_stitch"]=idx
