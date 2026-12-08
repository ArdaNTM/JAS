"""Original contained rooftop planting: heightfield soil and closed organic organs."""
from __future__ import annotations

import hashlib
import math
import random


BED_SEED = 71403
BIOMES = ("koku-otu", "al-yaprak")
EXTENT_Y = (-.075,.884)


class Parts:
    def __init__(self):
        self.vertices,self.faces=[],[]

    def add(self,vertices,faces):
        n=len(self.vertices)
        self.faces.extend(tuple(n+i for i in f) for f in faces)
        self.vertices.extend(vertices)

    def mesh(self,detail,label,material,kind,bed,*,tile=.4):
        import bmesh

        obj=detail.mesh(label,self.vertices,self.faces,material,tile)
        bm=bmesh.new()
        try:
            bm.from_mesh(obj.data)
            bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
            bm.to_mesh(obj.data)
        finally:
            bm.free()
        for polygon in obj.data.polygons:
            polygon.use_smooth=len(polygon.vertices) <= 4
        obj["aura_biome"]=bed
        obj["aura_organic_part"]=kind
        return obj


def wrapped_rows(rows):
    n=len(rows[0])
    faces=[]
    for r in range(len(rows)-1):
        for i in range(n):
            j=(i+1)%n
            faces.append((r*n+i,r*n+j,(r+1)*n+j,(r+1)*n+i))
    faces.extend((tuple(reversed(range(n))),tuple(range((len(rows)-1)*n,len(rows)*n))))
    return [v for row in rows for v in row],faces


def stem(parts, points, radii, radial=7):
    """Tapered stem sections follow a smooth three-dimensional branch axis."""
    from mathutils import Vector

    points=[Vector(p) for p in points]
    rings=[]
    for i,point in enumerate(points):
        tangent=(points[min(i+1,len(points)-1)]-points[max(i-1,0)]).normalized()
        perpendicular=tangent.cross(Vector((0,1,0))).normalized()
        up=tangent.cross(perpendicular)
        rings.append([tuple(point+radii[i]*(math.cos(t)*perpendicular+math.sin(t)*up))
                      for t in (math.tau*j/radial for j in range(radial))])
    parts.add(*wrapped_rows(rings))


def blade(parts,origin,angle,length,width,lift,roll,*,serration):
    """Solid, bent leaf with shaped lobe widths, displaced vein, and a back surface."""
    x,y,z=origin
    angle=math.radians(angle)
    dx,dy=math.cos(angle),math.sin(angle)
    outline=(.12,.47,.86,1.,.80,.48,.07)
    points=[]
    for thickness in (0.,-.0018):
        for i,profile in enumerate(outline):
            t=i/(len(outline)-1)
            for column in (-1,0,1):
                ripple=serration*math.sin(math.pi*i*.81)
                reach=width*(profile+abs(column)*ripple)*column/2
                arch=lift*math.sin(math.pi*t*.82)+roll*reach*t
                ridge=width*.12*(1-abs(column))*math.sin(math.pi*t)
                points.append((x+dx*length*t-dy*reach,y+dy*length*t+dx*reach,z+arch+ridge+thickness))
    n=len(points)//2
    faces=[]
    for r in range(6):
        for c in range(2):
            a=3*r+c
            f=(a,a+3,a+4,a+1)
            faces.extend((f,tuple(n+i for i in reversed(f))))
    outline_ids=(0,1,2,5,8,11,14,17,20,19,18,15,12,9,6,3)
    faces.extend((a,b,b+n,a+n) for a,b in zip(outline_ids,outline_ids[1:]+outline_ids[:1]))
    parts.add(points,faces)


def terrain(x, y, phase):
    dune=math.sin((x*2.7+y)*math.tau+phase)*math.cos((y*3.1-x)*math.tau)*.008
    ripples=math.cos((y*17.0+x*13.0)*math.tau+phase)*.003
    trough=-.015*math.exp(-((y-.4)/.103)**2)
    return .819+dune+ripples+trough


def soil(cx,phase):
    n,m=29,17
    top=[]
    for i in range(n):
        xx=-.97+1.94*i/(n-1)
        for j in range(m):
            y=EXTENT_Y[0]+(EXTENT_Y[1]-EXTENT_Y[0])*j/(m-1)
            top.append((cx+xx,y,terrain(xx,y,phase)))
    count=len(top)
    points=top+[(x,y,.758) for x,y,_ in top]
    faces=[]
    for i in range(n-1):
        for j in range(m-1):
            a=i*m+j
            quad=(a,a+m,a+m+1,a+1)
            # Alternate triangles to avoid the visible single-direction fan.
            b,c,d=quad[1:]
            tris=((a,b,c),(a,c,d)) if (i+j)%2==0 else ((a,b,d),(b,c,d))
            for f in tris:
                faces.extend((f,tuple(count+k for k in reversed(f))))
    edge=(list(range(m))+[i*m+m-1 for i in range(1,n)]+
          list(range(count-2,count-m-1,-1))+[i*m for i in range(n-2,0,-1)])
    faces.extend((a,b,b+count,a+count) for a,b in zip(edge,edge[1:]+edge[:1]))
    return points,faces


def plant(detail,cx,x,y,salt,big,bed,phase,*,custom=None):
    rng=random.Random(salt)
    h=rng.uniform(.27,.38) if big else rng.uniform(.28,.44)
    if custom:
        h=custom["boy_cm"]/100
    z=terrain(x,y,phase)-.004
    core=(cx+x,y,z)
    drift=rng.uniform(-.041,.041)
    chain=[(core[0]+drift*t*t,y+.036*t*t,z+h*t) for t in (0.,.24,.49,.73,1.)]
    frame, leaves, buds=Parts(),Parts(),Parts()
    stem(frame,chain,(.013,.011,.008,.005,.0028))
    bearing=rng.uniform(0.,360.)
    for i,t in enumerate((.21,.34,.47,.6,.71,.83,.94)):
        aim=bearing+137.508*i
        a=math.radians(aim)
        start=(core[0]+drift*t*t,y+.036*t*t,z+h*t)
        r=(.065 if big else .051)*(1-.35*t)
        reach=(rng.uniform(.155,.218) if big else rng.uniform(.095,.157))*(1-.38*t)
        spread=reach*(.58 if big else .19)
        tip=(start[0]+r*math.cos(a),start[1]+r*math.sin(a),start[2]+.025)
        stem(frame,[start,tip],(.0048,.0022))
        blade(leaves,tip,aim,reach,spread,.039 if big else .045,rng.uniform(-.6,.6),serration=.039 if big else .028)
        if big:
            blade(leaves,start,aim+28,reach*.65,spread*.65,.021,-.45,serration=.035)
    top=chain[-1]
    for i in range(6):
        a=bearing+60*i
        r=.046 if big else .035
        blade(buds,top,a,r,.020 if big else .012,.013,-.27,serration=.015)
    label="Al yaprak" if big else "Koku otu"
    suffix=custom["id"] if custom else str(salt%100)
    rs=frame.mesh(detail,f"{label} · dallar {suffix}", "root", "branch", bed)
    ls=leaves.mesh(detail,f"Bahçe yaprağı · {label} {suffix}", "foliage" if big else "herb", "leaf",bed)
    bs=buds.mesh(detail,f"{label} · tomurcuk {suffix}", "copper-petal" if big else "violet-petal","petal",bed)
    for o in (rs,ls,bs):
        o["aura_plant_id"]=custom["id"] if custom else f"{bed}-{salt%100}"
        if custom:
            o["aura_garden_species"]=custom["tur"]
            o["aura_garden_bed"]=custom["yatak"]


def plant_roof(detail,custom=None):
    for i,cx in enumerate((-2.1,2.1)):
        bed=BIOMES[i]
        phase=1.27+i*1.98
        ground=Parts()
        ground.add(*soil(cx,phase))
        ground.mesh(detail,f"Bahçe toprağı · {bed}","earth","soil",bed,tile=.53)
        plan=((-.65,.15),(-.08,.16),(.51,.17),(-.47,.66),(.09,.64),(.65,.66))
        rng=random.Random(BED_SEED+i)
        if custom:
            from story_garden_plan import BEDS
            for row in custom["bitkiler"]:
                if row["yatak"]!=BEDS[i]:
                    continue
                salt=int.from_bytes(hashlib.sha256(row["id"].encode("ascii")).digest()[:8],"big")
                plant(detail,cx,row["x_cm"]/100,row["y_cm"]/100,salt,row["tur"]=="al-yaprak",bed,phase,custom=row)
        else:
            for j,(x,y) in enumerate(plan):
                plant(detail,cx,x+rng.uniform(-.047,.047),y+rng.uniform(-.025,.025),BED_SEED+i*10+j,
                      i==1,bed,phase)
        if custom and not custom["sulama_yolu"]:
            continue
        for j in range(12):
            xx=-.89+.16*j
            yz=.4+.015*math.sin(1.7*j)
            z=terrain(xx,yz,phase)+.006
            detail.beam(f"Sulama hattı · {bed} {j+1}",(cx+xx,yz,z),(cx+xx+.155,yz,z),.012,"steel")
