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
SWING_DEPTH=.050
SWING_HEIGHT=2.04
SWING_JAMB_GAP=.02
SWING_MAX_WIDTH_CM=130
CEILING_DEPTH=.18
CEILING_FINISH={"siva":"tavan-siva","ahsap":"tavan-ahsap"}
WINDOW_REVEAL=.045
WALL_DIRECTIONS={"dogu":(1,0),"bati":(-1,0),"kuzey":(0,1),"guney":(0,-1)}
WINDOW_FRAME="pencere-cerceve"
WINDOW_PANE="pencere-cam"
DOOR_HEIGHT=2.18
FLOOR_DEPTH=.22
RISER_CM=24
MAX_HEIGHT_CM=96
RAMP_MAX_WIDTH_CM=120
RAMP_INSET=.50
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
    elevation:int=0


@dataclass(frozen=True)
class Door:
    a:str
    b:str
    width_cm:int


@dataclass(frozen=True)
class Window:
    room:str
    side:str
    width_cm:int
    sill_cm:int
    height_cm:int
    glazing:str


@dataclass(frozen=True)
class Ceiling:
    room:str
    aperture_cm:int
    finish:str


@dataclass(frozen=True)
class Swing:
    a:str
    b:str
    toward:str
    finish:str


@dataclass(frozen=True)
class Interlock:
    a:str
    b:str
    room:str
    side:str

    @property
    def gate(self):return "kapi-kanat-"+self.a+"-"+self.b

    @property
    def panel(self):return "kilit-panel-"+self.a+"-"+self.b

    @property
    def indicator(self):return "kilit-sinyal-"+self.a+"-"+self.b


@dataclass(frozen=True)
class Level:
    rooms:tuple[Room,...]
    doors:tuple[Door,...]
    start:str
    goal:str
    route:tuple[str,...]
    windows:tuple[Window,...]=()
    ceilings:tuple[Ceiling,...]=()
    swings:tuple[Swing,...]=()
    interlocks:tuple[Interlock,...]=()


@dataclass(frozen=True)
class Block:
    id:str
    kind:str
    center:tuple[float,float,float]
    extent:tuple[float,float,float]
    tone:str


@dataclass(frozen=True)
class Ramp:
    id:str
    low:Room
    high:Room
    door:Door
    kind:str="rampa"
    tone:str="rampa"

    @property
    def center(self):
        return point(self.low)


def ramps(level):
    rooms={r.id:r for r in level.rooms}
    for door in level.doors:
        a,b=rooms[door.a],rooms[door.b]
        if a.elevation==b.elevation:continue
        low,high=sorted((a,b),key=lambda room:room.elevation)
        yield Ramp("rampa-"+low.id+"-"+high.id,low,high,door)


def ramp_mesh(ramp):
    """Actual closed wedge: surface begins in the low room and joins upper slab."""
    dx=ramp.high.x-ramp.low.x;dy=ramp.high.y-ramp.low.y
    width=ramp.door.width_cm/200.
    rise=(ramp.high.elevation-ramp.low.elevation)/100.
    # +/- flank in a consistent right-handed frame. The construction base
    # sits below the lower slab top; top rises in the approved direction.
    vertices=[(forward*dx-side*dy,forward*dy+side*dx,height)
              for height_left,height_right in ((-.045,-.045),(0.,rise))
              for forward,side,height in ((RAMP_INSET,-width,height_left),(2.,-width,height_right),
                                          (2.,width,height_right),(RAMP_INSET,width,height_left))]
    faces=((3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7))
    return vertices,faces


def need(ok,message):
    if not ok: raise ValueError(message)


def parse_level(raw, locations):
    need(1<=len(raw)<=MAX_BYTES,"Mekân planı boş veya 16 KiB sınırını aşıyor.")
    try:
        job=decode(raw)
    except ValueError as exc:
        raise ValueError(str(exc).replace("Kıyafet","Mekân")) from None
    need(type(job) is dict and type(job.get("surum")) is int and job["surum"] in {1,2,3,4,5,6},
         "Mekân planı 1–6 arası desteklenen bir sürümde olmalı.")
    openings=job["surum"]>=3
    roofs=job["surum"]>=4
    gates=job["surum"]>=5
    puzzles=job["surum"]==6
    allowed=FIELDS|({"pencereler"} if openings else set())|({"tavanlar"} if roofs else set())|({"kanatlar"} if gates else set())|({"kilitler"} if puzzles else set())
    need(set(job)==allowed,"Mekân planında bilinmeyen alan var.")
    raised=job["surum"]>=2
    rows=job["odalar"]
    need(type(rows) is list and 2<=len(rows)<=16,"2–16 özgün oda tanımla.")
    ids={row["id"] for row in locations}
    found={}; occupied=set()
    for row in rows:
        need(type(row) is dict and set(row)==(ROOM_FIELDS|{"kot_cm"} if raised else ROOM_FIELDS),"Oda beklenen alanları içermeli.")
        name,place,x,y,floor=(row[k] for k in ("id","mekan","x","y","zemin"))
        need(type(name) is str and ID.fullmatch(name) and name not in found,"Oda kimliği geçersiz veya yineleniyor.")
        need(type(place) is str and place in ids,"Oda mevcut bir öykü mekânına bağlı olmalı.")
        need(type(x) is int and type(y) is int and -4<=x<=4 and -4<=y<=4 and (x,y) not in occupied,
             "Oda konumu ayrılmış ve −4 ile 4 arasında tam sayı hücresi olmalı.")
        need(type(floor) is str and floor in FLOORS,"Zemin taş, ahşap, seramik veya beton olmalı.")
        elevation=row.get("kot_cm",0)
        need(type(elevation) is int and 0<=elevation<=MAX_HEIGHT_CM and elevation%RISER_CM==0,
             "Oda kotu 0, 24, 48, 72 veya 96 cm olmalı.")
        found[name]=Room(name,place,x,y,floor,elevation);occupied.add((x,y))
    start,goal=job["baslangic"],job["varis"]
    need(type(start) is str and type(goal) is str and start in found and goal in found and start!=goal,
         "Başlangıç ve varış farklı, tanımlı odalar olmalı.")
    rows=job["gecitler"]
    need(type(rows) is list and 1<=len(rows)<=24,"1–24 oda geçidi tanımla.")
    uphill=set()
    links={}; walk={key:set() for key in found}
    for row in rows:
        need(type(row) is dict and set(row)==DOOR_FIELDS,"Geçit yalnız iki oda ve bir genişlik alır.")
        a,b,w=(row[k] for k in ("a","b","genislik_cm"))
        need(type(a) is str and type(b) is str and a in found and b in found and a!=b,"Geçit iki farklı tanımlı oda arasında olmalı.")
        u,v=found[a],found[b]
        need(abs(u.x-v.x)+abs(u.y-v.y)==1,"Sadece aynı duvarı paylaşan odalar arasında geçit açılır.")
        need(type(w) is int and 95<=w<=180,"Geçit genişliği 95–180 cm arasında tam sayı olmalı.")
        rise=abs(u.elevation-v.elevation)
        if rise:
            low=min((u,v),key=lambda room:room.elevation).id
            need(rise==RISER_CM and w<=RAMP_MAX_WIDTH_CM and low not in uphill,
                 "Kot geçidi için fark 24 cm, genişlik 95–120 cm olmalı; alt odada tek yükselen geçit olabilir.")
            uphill.add(low)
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
    windows={}
    if openings:
        choices=job["pencereler"]
        need(type(choices) is list and len(choices)<=32,"En fazla 32 dış duvar penceresi seç.")
        for choice in choices:
            fields={"oda","cephe","genislik_cm","denizlik_cm","yukseklik_cm","cam"}
            need(type(choice) is dict and set(choice)==fields,"Pencere yalnız desteklenen altı alanı alır.")
            room,side,width,sill,height,glass=(choice[k] for k in
                ("oda","cephe","genislik_cm","denizlik_cm","yukseklik_cm","cam"))
            need(type(room) is str and room in found and type(side) is str and side in WALL_DIRECTIONS,
                 "Pencere için bilinen dış oda duvarını seç.")
            need(type(width) is int and 70<=width<=160 and type(sill) is int and sill in {90,110,130}
                 and type(height) is int and height in {60,90} and type(glass) is str and glass in {"acik","saydam"},
                 "Pencere genişliği 70–160 cm; denizlik 90/110/130 cm, yükseklik 60/90 cm, cam açık veya saydam olmalı.")
            dx,dy=WALL_DIRECTIONS[side]
            target=found[room]
            need((target.x+dx,target.y+dy) not in occupied and (room,side) not in windows,
                 "Pencere yalnız boş dış duvara açılır; duvar başına tek pencere.")
            windows[room,side]=Window(room,side,width,sill,height,glass)
    ceilings={}
    if roofs:
        choices=job["tavanlar"]
        need(type(choices) is list and len(choices)<=16,"En fazla 16 oda tavanı tanımla.")
        for choice in choices:
            fields={"oda","aciklik_cm","yuzey"}
            need(type(choice) is dict and set(choice)==fields,"Tavan yalnız oda, tepe açıklığı ve yüzey alır.")
            room,width,finish=(choice[k] for k in ("oda","aciklik_cm","yuzey"))
            need(type(room) is str and room in found and room not in ceilings,"Her bilinen odanın en fazla bir tavanı olabilir.")
            need(type(width) is int and (width==0 or 60<=width<=160 and width%10==0) and
                 type(finish) is str and finish in CEILING_FINISH,"Tepe açıklığı kapalı veya 60–160 cm (10 cm adımlı); yüzey sıva ya da ahşap olmalı.")
            ceilings[room]=Ceiling(room,width,finish)
    swings={}
    targets=set()
    gate_names=set()
    if gates:
        choices=job["kanatlar"]
        need(type(choices) is list and len(choices)<=12,"En fazla 12 hareketli kapı kanadı seç.")
        for choice in choices:
            fields={"a","b","acilis","yuzey"}
            need(type(choice) is dict and set(choice)==fields,"Kapı kanadı iki oda, açılış yönü ve yüzey alır.")
            a,b,target,finish=(choice[k] for k in ("a","b","acilis","yuzey"))
            need(all(type(v) is str for v in (a,b,target,finish)) and finish in {"ahsap","boyalimetal"},
                 "Kapı odaları, açılış yönü ve yüzeyi geçersiz.")
            pair=tuple(sorted((a,b)))
            door=links.get(pair)
            need(door is not None and target in pair and pair not in swings,
                 "Kanat yalnız mevcut, yinelenmemiş geçide eklenir.")
            need(found[a].elevation==found[b].elevation and door.width_cm<=SWING_MAX_WIDTH_CM,
                 "Hareketli kapı yalnız aynı kottaki 95–130 cm geçide sığar.")
            need(target not in uphill and target not in targets,
                 "Kanadın açıldığı odada yükselen rampa veya ikinci hareketli kanat olamaz.")
            stable="-".join(pair)
            need(stable not in gate_names,"Kapı kimlikleri birleşince çakışıyor; oda kimliğini değiştir.")
            gate_names.add(stable)
            targets.add(target)
            swings[pair]=Swing(*pair,target,finish)
    interlocks={}
    if puzzles:
        choices=job["kilitler"]
        need(type(choices) is list and len(choices)<=8,"En fazla sekiz kapı kilidi ve kumanda seç.")
        panels=set()
        window_walls={(w.room,w.side) for w in windows.values()}
        by_cell={(r.x,r.y):r.id for r in found.values()}
        for choice in choices:
            fields={"a","b","kumanda_oda","cephe"}
            need(type(choice) is dict and set(choice)==fields,"Kilit iki kapı odası, kumanda odası ve duvar alır.")
            a,b,room,side=(choice[k] for k in ("a","b","kumanda_oda","cephe"))
            need(all(type(v) is str for v in (a,b,room,side)) and room in found and side in WALL_DIRECTIONS,
                 "Kilit kumandası için bilinen oda ve duvarı seç.")
            pair=tuple(sorted((a,b)))
            need(pair in swings and pair not in interlocks,"Kilit yalnız mevcut, yinelenmemiş hareketli kapıya bağlanır.")
            dx,dy=WALL_DIRECTIONS[side]
            station=found[room]
            other=by_cell.get((station.x+dx,station.y+dy))
            need((room,side) not in panels and (room,side) not in window_walls and
                 (other is None or tuple(sorted((room,other))) not in links),
                 "Kumanda yalnız geçitsiz, penceresiz boş duvara yerleşir.")
            panels.add((room,side))
            interlocks[pair]=Interlock(*pair,room,side)
    model=Level(tuple(found[k] for k in sorted(found)),tuple(links[k] for k in sorted(links)),start,goal,
                 tuple(reversed(route)),tuple(windows[k] for k in sorted(windows)),tuple(ceilings[k] for k in sorted(ceilings)),
                 tuple(swings[k] for k in sorted(swings)),tuple(interlocks[k] for k in sorted(interlocks)))
    if model.interlocks:interaction_route(model)
    return model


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
    return room.x*ROOM_SIZE,room.y*ROOM_SIZE,room.elevation/100.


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


@dataclass(frozen=True)
class Leaf:
    id:str
    hinge:tuple[float,float,float]
    extent:tuple[float,float,float]
    offset:tuple[float,float,float]
    center:tuple[float,float,float]
    toward:tuple[int,int]
    rotation:int
    tone:str
    width:float
    spec:Swing
    kind:str="kapi-kanat"


def leaf_geometry(level):
    gates={(s.a,s.b):s for s in level.swings}
    for room,other,dx,dy,_,door in edges(level):
        if not door or (door.a,door.b) not in gates:continue
        gate=gates[door.a,door.b]
        half=door.width_cm/200.
        span=2*(half-SWING_JAMB_GAP)
        x,y,z=point(room)
        wall=(x+dx*2.,y+dy*2.,z)
        flank=(-dy,dx)
        direction=1 if gate.toward==other.id else -1
        hinge=(wall[0]-flank[0]*span/2,wall[1]-flank[1]*span/2,wall[2])
        local=(flank[0]*span/2,flank[1]*span/2,SWING_HEIGHT/2)
        yield Leaf("kapi-kanat-"+gate.a+"-"+gate.b,hinge,
                   (SWING_DEPTH if dx else span,span if dx else SWING_DEPTH,SWING_HEIGHT),
                   local,wall,(direction*dx,direction*dy),-90*direction,"kanat-"+gate.finish,span,gate)


def interaction_route(level):
    """Plan a deterministic witness without walking through any locked edge."""
    unresolved={(lock.a,lock.b):lock for lock in level.interlocks}
    current=level.start
    march=[]

    def reachable(origin):
        graph={r.id:set() for r in level.rooms}
        for door in level.doors:
            if (door.a,door.b) not in unresolved:
                graph[door.a].add(door.b)
                graph[door.b].add(door.a)
        queue=deque([origin])
        parents={origin:None}
        while queue:
            node=queue.popleft()
            for other in sorted(graph[node]):
                if other not in parents:
                    parents[other]=node
                    queue.append(other)
        return parents

    def path(parents,goal):
        traced=[]
        while goal is not None:
            traced.append(goal)
            goal=parents[goal]
        return list(reversed(traced))

    while unresolved:
        parents=reachable(current)
        found=next(((key,lock) for key,lock in sorted(unresolved.items()) if lock.room in parents),None)
        need(found is not None,"Kumandaların hepsine sırayla ulaşılamıyor; kapalı kilit zincirini değiştir.")
        key,lock=found
        march.append({"kumanda":lock.panel,"canlandir":path(parents,lock.room),"kapi":lock.gate})
        current=lock.room
        del unresolved[key]
    return {"adimlar":march,"varis":path(reachable(current),level.goal)}


def panel_geometry(level):
    by_id={r.id:r for r in level.rooms}
    for lock in level.interlocks:
        room=by_id[lock.room]
        dx,dy=WALL_DIRECTIONS[lock.side]
        x,y,z=point(room)
        # Mounted on the inner face of a solid wall; the face projects
        # only 7 cm into the room and doesn't change its collision hull.
        x+=dx*1.865;y+=dy*1.865
        yield lock,Block(lock.panel,"kilit-panel",(x,y,z+1.32),(.09,.27,.34) if dx else (.27,.09,.34),"kilit-panel")
        x-=dx*.050;y-=dy*.050
        yield lock,Block(lock.indicator,"kilit-sinyal",(x,y,z+1.36),(.02,.104,.085) if dx else (.104,.02,.085),"kilit-sinyal")


def ceiling_geometry(room, ceiling):
    """Emit a solid slab or four fitted, non-overlapping cutout panels."""
    x,y,z=point(room)
    mid=z+WALL_HEIGHT+CEILING_DEPTH/2
    key="tavan-"+room.id
    tone=CEILING_FINISH[ceiling.finish]
    half=ROOM_SIZE/2
    span=ceiling.aperture_cm/200.
    if not span:
        yield Block(key,"tavan",(x,y,mid),(ROOM_SIZE,ROOM_SIZE,CEILING_DEPTH),tone)
        return
    reach=(half+span)/2
    apron=half-span
    for side,sign in (("bati",-1),("dogu",1)):
        yield Block(key+"-"+side,"tavan",(x+sign*reach,y,mid),(apron,ROOM_SIZE,CEILING_DEPTH),tone)
    for side,sign in (("guney",-1),("kuzey",1)):
        yield Block(key+"-"+side,"tavan",(x,y+sign*reach,mid),(2*span,apron,CEILING_DEPTH),tone)


def geometry(level):
    """Canonical mesh recipes. Solid walls and openings use the same rendered geometry."""
    for room in level.rooms:
        x,y,z=point(room)
        yield Block("zemin-"+room.id,"zemin",(x,y,z-FLOOR_DEPTH/2),(ROOM_SIZE,ROOM_SIZE,FLOOR_DEPTH),room.floor)
    corners={}
    for room in level.rooms:
        for dx in (-1,1):
            for dy in (-1,1):
                key=room.x*2+dx,room.y*2+dy
                corners.setdefault(key,[]).append(room.elevation/100.)
    for (x,y),heights in sorted(corners.items()):
        low,top=min(heights),max(heights)+WALL_HEIGHT
        yield Block(f"kose-{x+9}-{y+9}","duvar",(x*ROOM_SIZE/2,y*ROOM_SIZE/2,(low+top)/2),
                    (WALL_WIDTH,WALL_WIDTH,top-low),"kose")
    yield from ramps(level)
    yield from leaf_geometry(level)
    for _, piece in panel_geometry(level):yield piece
    ceilings={c.room:c for c in level.ceilings}
    for room in level.rooms:
        if room.id in ceilings:yield from ceiling_geometry(room,ceilings[room.id])
    windows={(w.room,w.side):w for w in level.windows}
    for room,other,dx,dy,tag,door in edges(level):
        x,y,z=point(room)
        mate=other.elevation/100. if other is not None else z
        low,high=sorted((z,mate))
        top=high+WALL_HEIGHT
        x+=dx*ROOM_SIZE/2;y+=dy*ROOM_SIZE/2
        tag_base=room.id+"-"+tag
        # A separate masonry corner fills the joint exactly. A second wall
        # no longer overlaps the first or creates coplanar seams in the render.
        half=(ROOM_SIZE-WALL_WIDTH)/2
        def wall(suffix, offset, z, width, tall, shade, *, kind="duvar"):
            return Block(kind+"-"+tag_base+suffix,kind,(x+dy*offset,y+dx*offset,z),(WALL_WIDTH if dx else width,
                         width if dx else WALL_WIDTH,tall),shade)
        aperture=windows.get((room.id,tag))
        if aperture:
            clear=aperture.width_cm/200.
            bottom=z+aperture.sill_cm/100.
            head=bottom+aperture.height_cm/100.
            rough=clear+WINDOW_REVEAL
            foot=bottom-WINDOW_REVEAL
            crown=head+WINDOW_REVEAL
            span=half-rough
            for sign,side_name in ((-1,"-sol"),(1,"-sag")):
                yield wall("-pencere"+side_name,sign*(rough+span/2),(z+top)/2,span,top-z,"dis")
                yield wall(side_name,sign*(clear+WINDOW_REVEAL/2),(bottom+head)/2,WINDOW_REVEAL,
                           head-bottom,WINDOW_FRAME,kind=WINDOW_FRAME)
            yield wall("-denizlik",0,(z+foot)/2,rough*2,foot-z,"dis")
            yield wall("-pencere-lento",0,(top+crown)/2,rough*2,top-crown,"dis")
            yield wall("-alt",0,(foot+bottom)/2,rough*2,WINDOW_REVEAL,WINDOW_FRAME,kind=WINDOW_FRAME)
            yield wall("-ust",0,(head+crown)/2,rough*2,WINDOW_REVEAL,WINDOW_FRAME,kind=WINDOW_FRAME)
            if aperture.glazing=="saydam":
                sheet=wall("",0,(bottom+head)/2,clear*2,head-bottom,WINDOW_PANE,kind=WINDOW_PANE)
                # A thin sealed pane occupies the exact clear aperture, but
                # only the surrounding wall/frame owns character collision.
                yield Block(sheet.id,sheet.kind,sheet.center,
                            (.009 if dx else sheet.extent[0],.009 if dy else sheet.extent[1],sheet.extent[2]),sheet.tone)
            continue
        if door is None:
            yield wall("",0,(low+top)/2,2*half,top-low,"dis" if other is None else "ic")
            continue
        half_open=door.width_cm/200
        span=half-half_open
        for direction,name in ((-1,"-sol"),(1,"-sag")):
            yield wall(name,direction*(half_open+span/2),(low+top)/2,span,top-low,"pervaz")
        yield wall("-ust",0,high+(WALL_HEIGHT+DOOR_HEIGHT)/2,2*half_open,WALL_HEIGHT-DOOR_HEIGHT,"lento")
        if high>low:
            side=1 if mate>z else -1
            base=wall("-alt",0,(low+high)/2,2*half_open,high-low,"pervaz")
            yield Block(base.id,base.kind,(x+dx*side*WALL_WIDTH/4,y+dy*side*WALL_WIDTH/4,base.center[2]),
                        (WALL_WIDTH/2 if dx else 2*half_open,2*half_open if dx else WALL_WIDTH/2,base.extent[2]),base.tone)
        # A visible transition strip beside the slab surface. It is not a collider
        # and stays below the allowed knee/foot envelope.
        yield Block("esik-"+tag_base,"esik",(x,y,high+.005),(WALL_WIDTH*1.55 if dx else 2*half_open,
                    2*half_open if dx else WALL_WIDTH*1.55,.010),"esik")


def model_index(level, locations):
    labels={row["id"]:row["label"] for row in locations}
    return {
        "surum":1,
        "odalar":[{"id":r.id,"mekan":r.location,"etiket":labels[r.location],"konum":[r.x*ROOM_SIZE,r.elevation/100.,-r.y*ROOM_SIZE],
                  "zemin":r.floor} for r in level.rooms],
        "gecitler":[{"a":d.a,"b":d.b,"genislik_cm":d.width_cm} for d in level.doors],
        "baslangic":level.start,"varis":level.goal,"ornek_rota":list(level.route),
        "duvar_yuksekligi":WALL_HEIGHT,"gecit_yuksekligi":DOOR_HEIGHT,"oda_genisligi":ROOM_SIZE,
        "parca_sayisi":sum(1 for _ in geometry(level)),
        "kilitler":{lock.panel:{"kapi":lock.gate,"oda":lock.room,"isaret":lock.indicator,
                         "konum":[piece.center[0],piece.center[2],-piece.center[1]]}
                    for lock,piece in panel_geometry(level) if piece.id==lock.panel},
        "etkilesim_rotasi":interaction_route(level) if level.interlocks else {},
        "kanatlar":{leaf.id:{"a":leaf.spec.a,"b":leaf.spec.b,"acilis":leaf.spec.toward,"yon":leaf.rotation,
            "mentese":[leaf.hinge[0],leaf.hinge[2],-leaf.hinge[1]],"esik":[leaf.center[0],leaf.center[2],-leaf.center[1]],
            "yon_vektor":[leaf.toward[0],0,-leaf.toward[1]],"genislik":leaf.width,
            "boyut":[leaf.extent[0],leaf.extent[2],leaf.extent[1]]} for leaf in leaf_geometry(level)},
        "tavanlar":[{"oda":c.room,"aciklik_cm":c.aperture_cm,"yuzey":c.finish} for c in level.ceilings],
        "tavan_kalinligi":CEILING_DEPTH,
        "pencereler":[{"oda":w.room,"cephe":w.side,"genislik_cm":w.width_cm,"denizlik_cm":w.sill_cm,
                         "yukseklik_cm":w.height_cm,"cam":w.glazing} for w in level.windows],
        "rampalar":{r.id:{"alt":r.low.id,"ust":r.high.id,"genislik_cm":r.door.width_cm,
                          "kot_farki_cm":r.high.elevation-r.low.elevation} for r in ramps(level)},
    }
