"""Original, reviewed one-storey level graph, independent of external art assets."""
from __future__ import annotations

from collections import deque
from dataclasses import dataclass
import hashlib
from pathlib import Path

from story_costume_plan import ID, SHA, decode

MAX_BYTES=16_384
ROOM_SIZE=4.
WALL_WIDTH=.18
WALL_HEIGHT=2.75
DOOR_HEIGHT=2.18
FLOOR_DEPTH=.22
FLOORS=("tas","ahsap","seramik","beton")
ROOM_FIELDS={"id","mekan","x","y","zemin"}
DOOR_FIELDS={"a","b","genislik_cm"}
FIELDS={"surum","odalar","gecitler","baslangic","varis"}


@dataclass(frozen=True)
class Room:
    id:str
    location:str
    x:int
    y:int
    floor:str


@dataclass(frozen=True)
class Door:
    a:str
    b:str
    width_cm:int


@dataclass(frozen=True)
class Level:
    rooms:tuple[Room,...]
    doors:tuple[Door,...]
    start:str
    goal:str
    route:tuple[str,...]


@dataclass(frozen=True)
class Block:
    id:str
    kind:str
    center:tuple[float,float,float]
    extent:tuple[float,float,float]
    tone:str


def need(ok,message):
    if not ok: raise ValueError(message)


def parse_level(raw, locations):
    need(1<=len(raw)<=MAX_BYTES,"Mekân planı boş veya 16 KiB sınırını aşıyor.")
    try:
        job=decode(raw)
    except ValueError as exc:
        raise ValueError(str(exc).replace("Kıyafet","Mekân")) from None
    need(type(job) is dict and set(job)==FIELDS and type(job["surum"]) is int and job["surum"]==1,
         "Mekân planı sürüm 1 olmalı ve desteklenen alanları içermeli.")
    rows=job["odalar"]
    need(type(rows) is list and 2<=len(rows)<=16,"2–16 özgün oda tanımla.")
    ids={row["id"] for row in locations}
    found={}; occupied=set()
    for row in rows:
        need(type(row) is dict and set(row)==ROOM_FIELDS,"Oda yalnız desteklenen beş alanı içermeli.")
        name,place,x,y,floor=(row[k] for k in ("id","mekan","x","y","zemin"))
        need(type(name) is str and ID.fullmatch(name) and name not in found,"Oda kimliği geçersiz veya yineleniyor.")
        need(type(place) is str and place in ids,"Oda mevcut bir öykü mekânına bağlı olmalı.")
        need(type(x) is int and type(y) is int and -4<=x<=4 and -4<=y<=4 and (x,y) not in occupied,
             "Oda konumu ayrılmış ve −4 ile 4 arasında tam sayı hücresi olmalı.")
        need(type(floor) is str and floor in FLOORS,"Zemin taş, ahşap, seramik veya beton olmalı.")
        found[name]=Room(name,place,x,y,floor);occupied.add((x,y))
    start,goal=job["baslangic"],job["varis"]
    need(type(start) is str and type(goal) is str and start in found and goal in found and start!=goal,
         "Başlangıç ve varış farklı, tanımlı odalar olmalı.")
    rows=job["gecitler"]
    need(type(rows) is list and 1<=len(rows)<=24,"1–24 oda geçidi tanımla.")
    links={}; walk={key:set() for key in found}
    for row in rows:
        need(type(row) is dict and set(row)==DOOR_FIELDS,"Geçit yalnız iki oda ve bir genişlik alır.")
        a,b,w=(row[k] for k in ("a","b","genislik_cm"))
        need(type(a) is str and type(b) is str and a in found and b in found and a!=b,"Geçit iki farklı tanımlı oda arasında olmalı.")
        u,v=found[a],found[b]
        need(abs(u.x-v.x)+abs(u.y-v.y)==1,"Sadece aynı duvarı paylaşan odalar arasında geçit açılır.")
        need(type(w) is int and 95<=w<=180,"Geçit genişliği 95–180 cm arasında tam sayı olmalı.")
        pair=tuple(sorted((a,b)))
        need(pair not in links,"Aynı ortak duvarda yinelenen geçit var.")
        links[pair]=Door(*pair,w);walk[a].add(b);walk[b].add(a)
    from_start={start:None}
    pending=deque([start])
    while pending:
        node=pending.popleft()
        for other in sorted(walk[node]):
            if other not in from_start:
                from_start[other]=node
                pending.append(other)
    need(len(from_start)==len(found),"Başlangıçtan bütün odalara yürünebilir bir geçit zinciri olmalı.")
    route=[]; node=goal
    while node is not None:
        route.append(node);node=from_start[node]
    return Level(tuple(found[k] for k in sorted(found)),tuple(links[k] for k in sorted(links)),start,goal,tuple(reversed(route)))


def read_level(path:Path, locations, *, approved_sha=None):
    if approved_sha is not None:
        need(type(approved_sha) is str and SHA.fullmatch(approved_sha),"Mekân planı onay izi geçersiz.")
    with path.open("rb") as reader:
        raw=reader.read(MAX_BYTES+1)
    model=parse_level(raw,locations)
    sha=hashlib.sha256(raw).hexdigest()
    if approved_sha is not None:
        need(approved_sha==sha,"Mekân planı onay izi dosyayla eşleşmiyor.")
    return model,raw,sha


def point(room:Room):
    return room.x*ROOM_SIZE,room.y*ROOM_SIZE,0.


def edges(level):
    """Emit shared seams once, including adjacent but explicitly unlinked rooms."""
    by_cell={(room.x,room.y):room for room in level.rooms}
    doors={(door.a,door.b):door for door in level.doors}
    for room in level.rooms:
        for dx,dy,tag in ((1,0,"dogu"),(-1,0,"bati"),(0,1,"kuzey"),(0,-1,"guney")):
            adjacent=by_cell.get((room.x+dx,room.y+dy))
            if adjacent is not None and adjacent.id<room.id:continue
            door=doors.get(tuple(sorted((room.id,adjacent.id)))) if adjacent is not None else None
            yield room,adjacent,dx,dy,tag,door


def geometry(level):
    """Canonical mesh recipes. Solid walls and openings use the same rendered geometry."""
    for room in level.rooms:
        x,y,_=point(room)
        yield Block("zemin-"+room.id,"zemin",(x,y,-FLOOR_DEPTH/2),(ROOM_SIZE,ROOM_SIZE,FLOOR_DEPTH),room.floor)
    corners={(room.x*2+dx,room.y*2+dy) for room in level.rooms for dx in (-1,1) for dy in (-1,1)}
    for x,y in sorted(corners):
        yield Block(f"kose-{x+9}-{y+9}","duvar",(x*ROOM_SIZE/2,y*ROOM_SIZE/2,WALL_HEIGHT/2),
                    (WALL_WIDTH,WALL_WIDTH,WALL_HEIGHT),"kose")
    for room,other,dx,dy,tag,door in edges(level):
        x,y,_=point(room)
        x+=dx*ROOM_SIZE/2;y+=dy*ROOM_SIZE/2
        tag_base=room.id+"-"+tag
        # A separate masonry corner fills the joint exactly. A second wall
        # no longer overlaps the first or creates coplanar seams in the render.
        half=(ROOM_SIZE-WALL_WIDTH)/2
        def wall(suffix, offset, z, width, tall, shade, *, kind="duvar"):
            return Block(kind+"-"+tag_base+suffix,kind,(x+dy*offset,y+dx*offset,z),(WALL_WIDTH if dx else width,
                         width if dx else WALL_WIDTH,tall),shade)
        if door is None:
            yield wall("",0,WALL_HEIGHT/2,2*half,WALL_HEIGHT,"dis" if other is None else "ic")
            continue
        half_open=door.width_cm/200
        span=half-half_open
        for direction,name in ((-1,"-sol"),(1,"-sag")):
            yield wall(name,direction*(half_open+span/2),WALL_HEIGHT/2,span,WALL_HEIGHT,"pervaz")
        yield wall("-ust",0,(WALL_HEIGHT+DOOR_HEIGHT)/2,2*half_open,WALL_HEIGHT-DOOR_HEIGHT,"lento")
        # A visible transition strip beside the slab surface. It is not a collider
        # and stays below the allowed knee/foot envelope.
        yield Block("esik-"+tag_base,"esik",(x,y,.005),(WALL_WIDTH*1.55 if dx else 2*half_open,
                    2*half_open if dx else WALL_WIDTH*1.55,.010),"esik")


def model_index(level, locations):
    labels={row["id"]:row["label"] for row in locations}
    return {
        "surum":1,
        "odalar":[{"id":r.id,"mekan":r.location,"etiket":labels[r.location],"konum":[r.x*ROOM_SIZE,0.,-r.y*ROOM_SIZE],
                  "zemin":r.floor} for r in level.rooms],
        "gecitler":[{"a":d.a,"b":d.b,"genislik_cm":d.width_cm} for d in level.doors],
        "baslangic":level.start,"varis":level.goal,"ornek_rota":list(level.route),
        "duvar_yuksekligi":WALL_HEIGHT,"gecit_yuksekligi":DOOR_HEIGHT,"oda_genisligi":ROOM_SIZE,
        "parca_sayisi":sum(1 for _ in geometry(level)),
    }
