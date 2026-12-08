"""Original modular flooring recipes, shared by local Blender and package verification."""
from __future__ import annotations

from dataclasses import dataclass
import hashlib
import math

MIN_EDGE=.205
BOUND=1.849
LOW=.001
BEVEL_PLANE=.005
HIGH=.008
# A doorway's preserved brass sill extends to 0.1395 m inside each room.
# Finish stops at least 0.151 m in from the boundary and remains below the sill.
FINISH={
    "ahsap": ([(.265,.121,.046),(.350,.171,.071),(.220,.091,.032),(.308,.141,.064)], .68, 0.),
    "tas": ([(.222,.262,.241),(.289,.317,.275),(.196,.238,.222),(.268,.289,.241)], .81, 0.),
    "seramik": ([(.079,.238,.247),(.111,.290,.294),(.056,.179,.195),(.245,.342,.314)], .38, 0.),
    "beton": ([(.276,.282,.290),(.283,.291,.302),(.266,.275,.284),(.312,.314,.322)], .87, 0.),
}


@dataclass(frozen=True)
class Module:
    x0: float
    y0: float
    x1: float
    y1: float
    pigment: int


def splits(length, width, offset):
    grid=[0.]
    for step in range(1,math.ceil(length/width)+1):
        segment=step*width-offset
        if MIN_EDGE<=segment<=length-MIN_EDGE:
            grid.append(segment)
    return [*grid,length]


def modules(room):
    """Fixed bounded clipping and staggered courses, no assets or URIs."""
    length=BOUND*2
    if room.floor=="ahsap":
        cols,rows,gap=1.11,.24,.010
    elif room.floor=="tas":
        cols,rows,gap=.83,.55,.019
    elif room.floor=="seramik":
        cols,rows,gap=.46,.46,.017
    else:
        cols,rows,gap=1.26,1.26,.012
    coords=splits(length,rows,0.)
    for line,(y0,y1) in enumerate(zip(coords,coords[1:])):
        offset=((line%3)*cols/3 if room.floor=="ahsap" else line%2*cols/2 if room.floor=="tas" else 0.)
        columns=splits(length,cols,offset)
        for column,(x0,x1) in enumerate(zip(columns,columns[1:])):
            token=hashlib.sha256(f"{room.id}:{line}:{column}".encode()).digest()[0]
            pigment=(3 if (line+column)%4==0 else token%3) if room.floor=="seramik" else token%4
            x0,x1=x0-BOUND+gap/2,x1-BOUND-gap/2
            ya,yb=y0-BOUND+gap/2,y1-BOUND-gap/2
            # Alternate the grain alignment for adjoining wood rooms.
            if room.floor=="ahsap" and (room.x+room.y)%2:
                yield Module(ya,x0,yb,x1,pigment)
            else:
                yield Module(x0,ya,x1,yb,pigment)


def mesh_data(room):
    """Independent closed chamfered components, with exact material ranges."""
    vertices=[]
    faces=[]
    face_shades=[]
    for panel in modules(room):
        first=len(vertices)
        for height,inset in ((LOW,0.),(BEVEL_PLANE,0.),(HIGH,.003)):
            vertices.extend((
                (panel.x0+inset,panel.y0+inset,height), (panel.x1-inset,panel.y0+inset,height),
                (panel.x1-inset,panel.y1-inset,height), (panel.x0+inset,panel.y1-inset,height),
            ))
        faces.extend(((first+3,first+2,first+1,first),(first+8,first+9,first+10,first+11)))
        for ring in range(2):
            for i in range(4):
                j=(i+1)%4
                a=first+4*ring
                faces.append((a+i,a+j,a+4+j,a+4+i))
        face_shades.extend([panel.pigment]*10)
    return vertices,faces,face_shades


def floor_index(level):
    answer={}
    for room in level.rooms:
        counts=[0]*4
        for module in modules(room):counts[module.pigment]+=1
        answer["kaplama-"+room.id]={
            "oda":room.id,"zemin":room.floor,"taban":LOW,"tepe":HIGH,
            "adet":sum(counts),"tonlar":counts,
        }
    return answer
