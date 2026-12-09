"""Original, editable closed hair-lock meshes following continuous scalp guides."""
from __future__ import annotations

import math

from character_face_detail_blender import loft_shell

ZONES=("tepe","sol","sag","ense")
LOD_COUNTS={"duz":32,"dalgali":40,"kivircik":48}
MATERIAL_PROFILES=(("gölge",.77,.76),("ana",.66,1.),("kenar",.59,1.15))
PART_SIGN={"orta":0,"sol":-1,"sag":1}


def mod(x,a=math.tau):return (x+a)%a
def clamp(x,a,b):return max(a,min(b,x))
def dot(a,b):return sum(u*v for u,v in zip(a,b,strict=True))
def mul(a,x):return tuple(v*x for v in a)
def add(a,b):return tuple(x+y for x,y in zip(a,b,strict=True))
def sub(a,b):return tuple(x-y for x,y in zip(a,b,strict=True))
def cross(a,b):return (a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0])
def unit(a):
    s=math.sqrt(dot(a,a))
    if s<1e-10:raise ValueError("Saç kılavuzu dejenere.")
    return mul(a,1/s)


def sculpt_scalp(f,t,edge,crown,side,r,breadth,depth,recipe):
    """Lower the old high cap; use a broad fitted part and controlled volume."""
    vol=recipe["sac_hacmi"]/105.
    texture=recipe["sac_dokusu"]
    sign=PART_SIGN[recipe["sac_ayrimi"]]
    part_center=-math.pi/2+sign*.28
    distance=(t-part_center+math.pi)%math.tau-math.pi
    forehead=max(0.,-math.sin(t))
    root=math.sin(math.pi*f)
    groove=math.exp(-(distance/.12)**2)*root*forehead
    corrugation={"duz":.0010,"dalgali":.0024,"kivircik":.0036}[texture]
    profile=math.sin(t*9+2.6*f)*root
    edge+=corrugation*.65*math.sin(13*t)*max(0.,.78-forehead)
    crown=crown*(.78+.14*vol)
    radius=r*(.985+.11*(vol-1)*root)+corrugation*profile
    swept=side*.58*math.sin(math.pi*f/2)+sign*.005*root
    latitude=f*1.43
    z=edge+(crown-edge)*math.sin(latitude)-.0033*groove
    return (swept+.064*breadth*radius*math.cos(t),.058*depth*radius*math.sin(t),z)


def scalp_point(rows,theta,f):
    """Bilinear sample of the same capped surface exported for this actor."""
    count=len(rows[0]); n=len(rows)
    i=mod(theta)/math.tau*count
    u=int(i);w=i-u
    r=clamp(f,0.,1.)*(n-1)
    j=min(int(r),n-2);v=r-j
    lerp=lambda a,b,t:add(mul(a,1-t),mul(b,t))
    return lerp(lerp(rows[j][u],rows[j][(u+1)%count],w),
                lerp(rows[j+1][u],rows[j+1][(u+1)%count],w),v)


def guides(recipe):
    texture=recipe["sac_dokusu"];sign=PART_SIGN[recipe["sac_ayrimi"]]
    count=LOD_COUNTS[texture]
    split=-math.pi/2+sign*.28
    for i in range(count):
        theta=math.tau*(i+.33)/count
        center=mod(theta-split+math.pi)-math.pi
        # The part remains empty; neighbouring groups turn away from it.
        avoid=1 if center>=0 else -1
        theta+=avoid*.048*math.exp(-(center/.15)**2)
        depth=.85+.025*math.cos(theta*3)
        if i%7==0:
            zone="tepe";tip=.18+.045*math.cos(theta*3)
        elif math.sin(theta)>.50:
            zone="ense";tip=.037+.043*(1+math.sin(theta*3))/2
        elif math.cos(theta)>=0:
            zone="sag";tip=.032+.067*(1+math.cos(theta*3))/2
        else:
            zone="sol";tip=.032+.067*(1+math.cos(theta*3))/2
        swing=avoid*(.075+.018*math.cos(theta*2))+sign*.14
        wave={"duz":.014,"dalgali":.086,"kivircik":.124}[texture]
        turns={"duz":.42,"dalgali":1.12,"kivircik":1.85}[texture]
        yield i,zone,theta,depth,tip,swing,wave,turns


def _store_lock(parts,zone,tone,rings):
    points,faces=loft_shell(rings)
    destination=parts[zone,tone]
    n=len(destination[0])
    destination[0].extend(points)
    destination[1].extend(tuple(n+v for v in face) for face in faces)
    destination[2]+=1


def haircraft(rows,height,recipe,*,fitted=None):
    parts={(zone,i):[[],[],0] for zone in ZONES for i in (0,1,2)}
    skull=(0.,0.,sum(p[2] for p in rows[0])/len(rows[0])+.029*height)
    texture=recipe["sac_dokusu"]
    amount=recipe["sac_hacmi"]/105.
    supported=[]
    for i,zone,theta,root,tip,swing,wave,turns in guides(recipe):
        samples=[]
        segments=19 if texture=="kivircik" else 15
        for j in range(segments):
            t=j/(segments-1)
            # Adjacent locks share a guide phase. Changing the phase
            # arbitrarily per lock makes strands cross into rope-like knots.
            phase=math.tau*(turns*t+.085*math.sin(theta))
            twist=wave*math.sin(phase)*math.sin(math.pi*t*.86)
            a=theta+swing*t**1.25+twist
            f=root*(1-t)+tip*t
            scalp=scalp_point(rows,a,f)
            normal=unit(sub(scalp,skull))
            lift=height*(.00017+.00116*math.sin(math.pi*t)**.66+.00019*(i%3))
            lead=scalp if fitted is not None else add(scalp,mul(normal,lift))
            samples.append((lead,normal,t))
        tone=(0 if i%6==0 else 2 if i%5==0 else 1)
        if fitted is not None:
            from character_hair_attachment import attachment_path
            scales=[]
            for _,_,t in samples:
                envelope=.29+.71*math.sin(math.pi*t)**.64
                taper=envelope*(1.-.53*t**2)
                scales.append((height*(.0031+.00030*(i%4))*taper*amount,
                               height*(.00101+.00016*(i%3))*taper*amount))
            # The prior scaffold's floating center is not an anchor. Pass
            # its real cap samples and preserve approved path and silhouette.
            result=attachment_path(*fitted,samples,scales,height)
            supported.append((zone,tone,samples,scales,result))
            continue
        else:
            rings=[]
            for j,(center,normal,t) in enumerate(samples):
                tangent=unit(sub(samples[min(j+1,segments-1)][0],samples[max(j-1,0)][0]))
                lateral=unit(cross(normal,tangent))
                outward=unit(cross(tangent,lateral))
                envelope=.29+.71*math.sin(math.pi*t)**.64
                taper=envelope*(1.-.53*t**2)
                diameter=height*(.0031+.00030*(i%4))*taper*amount
                thickness=height*(.00101+.00016*(i%3))*taper*amount
                rings.append([add(center,add(mul(lateral,diameter*math.cos(phase)),mul(outward,thickness*math.sin(phase))))
                              for phase in (math.tau*k/8 for k in range(8))])
        _store_lock(parts,zone,tone,rings)
    if supported:
        from character_hair_attachment import refine_recovered_tube
        repaired=any(runtime.recovered for _,_,_,_,runtime in supported)
        for zone,tone,samples,scales,runtime in supported:
            if repaired:
                runtime=refine_recovered_tube(*fitted,samples,scales,height,runtime,loft_shell)
            _store_lock(parts,zone,tone,runtime.rings)
    return [(zone,tone,*part) for (zone,tone),part in parts.items() if part[2]]
