"""Exact reviewed room furnishing and practical lights; no arbitrary asset inputs."""
from __future__ import annotations

from dataclasses import dataclass
import hashlib

from story_costume_plan import COLOR, SHA, decode, linear
from story_level_plan import ROOM_SIZE, need

MAX_BYTES=16_384
CORNERS={"kuzeybati":(-1.,1.),"kuzeydogu":(1.,1.),"guneybati":(-1.,-1.),"guneydogu":(1.,-1.)}
FINISH={"ahsap":(.76,.0),"boyalimetal":(.58,.14),"seramik":(.42,.0)}
LIGHTS={"sicak":"#FFDAA5","dogal":"#FAEEDB","serin":"#B9D2FF"}


@dataclass(frozen=True)
class Prop:
    room:str
    corner:str
    kind:str
    rotation:int
    color:str
    finish:str


@dataclass(frozen=True)
class Practical:
    room:str
    tone:str
    power:int


@dataclass(frozen=True)
class Dressing:
    props:tuple[Prop,...]
    lights:tuple[Practical,...]


@dataclass(frozen=True)
class DressPiece:
    id:str
    kind:str
    center:tuple[float,float,float]
    extent:tuple[float,float,float]
    tone:str
    color:tuple[float,float,float,float]
    rough:float
    metallic:float
    bevel:float
    rotation:int
    collider:bool
    light:Practical|None=None


# label, center in metres, extents, second pigment, rounded joinery, solid
RECIPES={
    "raf":(
        ("sol-dikme",(-.475,0,.91),(.065,.48,1.82),False,.018,True),
        ("sag-dikme",(.475,0,.91),(.065,.48,1.82),False,.018,True),
        ("arka-panel",(0,.215,.91),(.92,.045,1.82),True,.014,True),
        *[(f"raf-{i}",(0,0,z),(.91,.42,.045),False,.012,True) for i,z in enumerate((.16,.60,1.03,1.47,1.80))],
        ("ust-kayit",(0,-.224,1.70),(.92,.028,.10),True,.012,False),
    ),
    "bank":(
        ("sol-kayak",(-.432,0,.217),(.067,.465,.434),True,.023,True),
        ("sag-kayak",(.432,0,.217),(.067,.465,.434),True,.023,True),
        ("oturak",(0,0,.468),(1.04,.49,.108),False,.042,True),
        ("sol-derz",(-.29,-.242,.468),(.016,.018,.062),True,.005,False),
        ("sag-derz",(.29,-.242,.468),(.016,.018,.062),True,.005,False),
    ),
    "calisma-masasi":(
        *[(f"ayak-{i}",(.444*x,.265*y,.385),(.068,.070,.77),True,.012,True)
          for i,(x,y) in enumerate(((-1,-1),(1,-1),(-1,1),(1,1)))],
        ("tabla",(0,0,.793),(1.07,.69,.059),False,.024,True),
        ("arka-kayit",(0,.269,.706),(.89,.049,.12),False,.009,True),
        ("cekmece",(-.17,-.28,.678),(.48,.068,.122),False,.018,True),
        ("cekmece-kulpu",(-.17,-.329,.688),(.20,.031,.023),True,.009,False),
    ),
    "saklama-dolabi":(
        ("govde",(0,0,.542),(.98,.58,1.084),True,.028,True),
        ("sol-kapak",(-.243,-.300,.567),(.442,.055,.96),False,.026,False),
        ("sag-kapak",(.243,-.300,.567),(.442,.055,.96),False,.026,False),
        ("sol-kulp",(-.075,-.336,.64),(.024,.024,.15),True,.009,False),
        ("sag-kulp",(.075,-.336,.64),(.024,.024,.15),True,.009,False),
        ("ust-kapak",(0,0,1.107),(1.065,.62,.066),False,.020,True),
    ),
}


def parse_dressing(raw, level, *, level_sha):
    need(1<=len(raw)<=MAX_BYTES,"Döşeme planı boş veya 16 KiB sınırını aşıyor.")
    try:
        job=decode(raw)
    except ValueError as exc:
        raise ValueError(str(exc).replace("Kıyafet","Döşeme")) from None
    need(type(job) is dict and set(job)=={"surum","mekan_sha256","esya","islar"} and type(job["surum"]) is int and job["surum"]==1,
         "Yalnız sürüm 1 döşeme planı desteklenir.")
    need(type(level_sha) is str and SHA.fullmatch(level_sha) and job["mekan_sha256"]==level_sha,
         "Döşeme başka bir mekân dosyasına bağlı. Önce eşleşen mekânı aç.")
    props,lights=job["esya"],job["islar"]
    need(type(props) is list and type(lights) is list and len(props)<=32 and len(lights)<=16 and props+lights,
         "En az bir öğe, en fazla 32 eşya ve 16 ışık seç.")
    known={r.id for r in level.rooms}
    occupied=set(); lit=set()
    furnishing=[]
    for row in props:
        need(type(row) is dict and set(row)=={"oda","kose","tur","yon","renk","yuzey"} and
             all(type(value) is str for key,value in row.items() if key!="yon"),
             "Eşya yalnız desteklenen altı alanı içermeli.")
        room,corner,kind,rotation,color,finish=(row[k] for k in ("oda","kose","tur","yon","renk","yuzey"))
        need(room in known and corner in CORNERS and (room,corner) not in occupied,
             "Her eşya bilinen odanın boş bir köşesine yerleşmeli.")
        need(type(rotation) is int and rotation in {0,90,180,270},"Yönü 0, 90, 180 veya 270 derece seç.")
        need(kind in RECIPES and finish in FINISH,"Eşya biçimi veya yüzeyi desteklenmiyor.")
        need(COLOR.fullmatch(color),"Eşya rengini #093A54 gibi altı haneli büyük harfli kodla belirt.")
        occupied.add((room,corner))
        furnishing.append(Prop(room,corner,kind,rotation,color,finish))
    fixtures=[]
    for row in lights:
        need(type(row) is dict and set(row)=={"oda","ton","guc"},"Işık yalnız oda, ton ve güç alanlarını alır.")
        room,tone,power=(row[k] for k in ("oda","ton","guc"))
        need(type(room) is str and room in known and room not in lit,"Her odanın en fazla bir pratik ışığı olabilir.")
        need(type(tone) is str and tone in LIGHTS,"Sıcak, doğal veya serin ışık tonu seç.")
        need(type(power) is int and 40<=power<=180,"Işık gücü 40–180 arasında tam sayı olmalı.")
        lit.add(room);fixtures.append(Practical(room,tone,power))
    return Dressing(tuple(sorted(furnishing,key=lambda a:(a.room,a.corner))),tuple(sorted(fixtures,key=lambda a:a.room)))


def read_dressing(path, level, *, level_sha, approved_sha=None):
    if approved_sha is not None:
        need(type(approved_sha) is str and SHA.fullmatch(approved_sha),"Döşeme onay izi geçersiz.")
    with path.open("rb") as reader:
        raw=reader.read(MAX_BYTES+1)
    result=parse_dressing(raw,level,level_sha=level_sha)
    sha=hashlib.sha256(raw).hexdigest()
    if approved_sha is not None:
        need(approved_sha==sha,"Döşeme planı onay izi dosyayla eşleşmiyor.")
    return result,raw,sha


def rotate(x,y,turn):
    return ((x,y),(-y,x),(-x,-y),(y,-x))[turn//90]


def dressing_geometry(level,dressing):
    if dressing is None:
        return
    by_id={r.id:r for r in level.rooms}
    for prop in dressing.props:
        room=by_id[prop.room]
        dx,dy=CORNERS[prop.corner]
        x=room.x*ROOM_SIZE+dx*1.215
        y=room.y*ROOM_SIZE+dy*1.215
        rough,metal=FINISH[prop.finish]
        pigment=linear(prop.color)
        alternate=tuple(.46*v+.04 for v in pigment[:3])+(1.,)
        for tag,(a,b,z),size,secondary,bevel,solid in RECIPES[prop.kind]:
            u,v=rotate(a,b,prop.rotation)
            footprint=rotate(size[0],size[1],prop.rotation)
            # All authored orientations remain in the corner quadrants. The
            # 1.30m axial clear cross is never altered by set dressing.
            need(abs(dx*1.215+u)-abs(footprint[0])/2>=.650 and
                 abs(dy*1.215+v)-abs(footprint[1])/2>=.650 and
                 abs(dx*1.215+u)+abs(footprint[0])/2<=1.860 and
                 abs(dy*1.215+v)+abs(footprint[1])/2<=1.860,
                 "Eşya güvenli yürüme alanına taştı.")
            yield DressPiece(f"esya-{room.id}-{prop.corner}-{tag}","esya",(x+u,y+v,z+room.elevation/100.),size,
                prop.finish,alternate if secondary else pigment,rough,metal,bevel,prop.rotation,solid)
    for lamp in dressing.lights:
        room=by_id[lamp.room]
        x,y=room.x*ROOM_SIZE,room.y*ROOM_SIZE
        yield DressPiece("isik-"+lamp.room,"armatur",(x,y,2.52+room.elevation/100.),(.54,.44,.10),"armatür",
                         linear(LIGHTS[lamp.tone]),.51,.03,.027,0,False,lamp)


def dressing_index(dressing, sha):
    return {"sha256":sha,
            "esya":[{"oda":r.room,"kose":r.corner,"tur":r.kind,"yon":r.rotation,"renk":r.color,"yuzey":r.finish} for r in dressing.props],
            "islar":[{"oda":r.room,"ton":r.tone,"guc":r.power,"renk":LIGHTS[r.tone]} for r in dressing.lights]}
