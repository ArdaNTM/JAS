"""Owner-reviewed geometry for the fixed, protected entry rear-wall span."""
from __future__ import annotations

from dataclasses import dataclass
import hashlib
import json
import math
import re
import struct
from collections import Counter

from story_cast_project import regular

FIELDS=("surum","oyku_sha256","mekan","baslangic_x_cm","genislik_cm","yukseklik_cm","goz_sayisi","profil","bitis")
SOURCE="peron-kaplama-onayli.json"
META="local_station_trim"
STAMP="aura_station_trim_approval"
ROLE="aura_station_trim_part"
FINISHES={
    "cini": ((.035,.25,.24),(.08,.40,.32),(.47,.24,.065),(.027,.073,.071),.28,.13),
    "mese": ((.23,.084,.023),(.38,.17,.052),(.16,.055,.017),(.11,.047,.015),.57,.0),
    "bazalt": ((.075,.081,.090),(.15,.16,.17),(.23,.22,.21),(.037,.045,.054),.78,.0),
}


def require(ok,message):
    if not ok: raise ValueError(message)


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def unique(rows):
    result={}
    for key,value in rows:
        require(key not in result,"Kaplama alanı yineleniyor.")
        result[key]=value
    return result


def check(plan,locations,source_sha):
    require(type(plan) is dict and set(plan)==set(FIELDS),"Kaplama planı alanları geçersiz.")
    require(type(plan["surum"]) is int and plan["surum"]==1 and type(source_sha) is str
            and re.fullmatch(r"[a-f0-9]{64}",source_sha) and plan["oyku_sha256"]==source_sha,
            "Kaplama onaylı öykü paketine ait değil.")
    room=plan["mekan"]
    require(type(room) is str and sum(r["id"]==room and r["kind"]=="entry" for r in locations)==1,
            "Kaplama için bu paketten bir giriş mekânı seç.")
    x,w,h,n=(plan[k] for k in FIELDS[3:7])
    require(all(type(v) is int for v in (x,w,h,n)) and -431<=x<=-53 and 135<=w<=715
            and x+w<=286 and 78<=h<=137 and 2<=n<=10 and 58*n<=w<=148*n,
            "Ölçüler güvenli duvar alanına veya göz genişliğine sığmıyor.")
    require(plan["profil"] in ("oyma","yivli") and type(plan["bitis"]) is str and plan["bitis"] in FINISHES,
            "Kaplama kesiti veya yüzeyi tanınmıyor.")
    return plan


def read_trim(file,locations,source_sha,approval=None):
    raw=regular(file,2048)
    actual=sha(raw)
    require(approval is None or actual==approval,"Kaplama onay izi dosyayla eşleşmiyor.")
    try:
        plan=json.loads(raw.decode("utf-8"), object_pairs_hook=unique)
    except (UnicodeError, RecursionError) as error:
        raise ValueError("Kaplama UTF-8 planı okunamadı.") from error
    return check(plan,locations,source_sha),raw,actual


@dataclass(frozen=True)
class Part:
    id: str
    label: str
    finish: int
    xyz: tuple
    vertices: tuple
    faces: tuple


def outline(w,h,chamfer):
    x,z=w/2,h/2
    c=chamfer
    return ((-x+c,-z),(x-c,-z),(x,-z+c),(x,z-c),(x-c,z),(-x+c,z),(-x,z-c),(-x,-z+c))


def solid(part,label,finish,xyz,sections):
    vertices=tuple((x,depth,z) for depth,w,h,c in sections for x,z in outline(w,h,c))
    faces=[tuple(range(8)),tuple(range(len(vertices)-1,len(vertices)-9,-1))]
    for j in range(len(sections)-1):
        for i in range(8):
            a=8*j+i; b=8*j+(i+1)%8
            faces.append((a,a+8,b+8,b))
    return Part(part,label,finish,xyz,vertices,tuple(face[::-1] for face in faces))


def rim(part,label,xyz,w,h,carved):
    # A closed annular solid, with no central face: the separate back panel
    # sits behind the inner bevel and is not coplanar with the front lip.
    dims=((.014,0),(.068,.008),(.076,.021),(.075,.064 if carved else .040),
          (.054,.083 if carved else .060),(.013,.083 if carved else .060))
    vertices=tuple((x,-d,z) for d,i in dims for x,z in outline(w-2*i,h-2*i,.044-i*.25))
    faces=[]
    for j in range(len(dims)):
        for i in range(8):
            a,b=j*8+i,j*8+(i+1)%8
            k=((j+1)%len(dims))*8
            faces.append((a,b,k+(i+1)%8,k+i))
    return Part(part,label,1,xyz,vertices,tuple(faces))


def parts(plan):
    x,w,h=(plan[k]/100 for k in FIELDS[3:6])
    start=.13
    wall=2.795
    n=plan["goz_sayisi"]
    carved=plan["profil"]=="oyma"
    result=[]
    for role,caption,z,height,finish in (
        ("etek","Kaidelik",start+.055,.11,0),("tabla","Sürekli üst silme",start+h-.048,.096,2),
        ("damla","Üst silme gölge oluğu",start+h-.12,.032,3)):
        result.append(solid(role,caption,finish,(x+w/2,wall,z),
                            ((0,w,height,.011),(-.040,w,height,.011),(-.060,w-.028,height-.018,.008))))
    for j in range(n):
        k=f"goz-{j+1}"
        bay=w/n
        cx=x+(j+.50)*bay
        z=start+h*.48
        bw=bay-.037
        bh=h-.28
        result.append(solid(k+"-oturak","Girinti tabanı",3,(cx,wall,z),
                            ((0,bw,bh,.034),(-.017,bw,bh,.034))))
        result.append(rim(k+"-cerceve","İçeri dönen çerçeve", (cx,wall,z),bw,bh,carved))
        if carved:
            result.append(solid(k+"-merkez","Oyma çokgen",0,(cx,wall,z),
                                ((-.016,bw*.54,bh*.61,.115),(-.035,bw*.50,bh*.54,.105),
                                 (-.045,bw*.45,bh*.48,.097))))
            for i,sign in enumerate((-1,1)):
                result.append(solid(f"{k}-kakma-{i+1}","Metal kakma",2,(cx+sign*bw*.30,wall,z),
                                    ((-.018,.031,bh*.51,.01),(-.041,.029,bh*.48,.009))))
        else:
            for i in range(5):
                result.append(solid(f"{k}-yiv-{i+1}","Kabartma yiv",2 if i==2 else 0,
                                    (cx+(i-2)*bw*.145,wall,z),((-.016,.031,bh*.66,.011),
                                     (-.054,.031,bh*.66,.011),(-.068,.022,bh*.60,.008))))
    return result


def carries(nodes):
    return any(STAMP in x.get("extras",{}) or ROLE in x.get("extras",{}) for x in nodes)


def positions(doc,bin_data,idx):
    a=doc["accessors"][idx]; v=doc["bufferViews"][a["bufferView"]]
    require(a["componentType"]==5126 and a["type"]=="VEC3" and 8<=a["count"]<=600
            and not a.get("sparse") and v.get("buffer",0)==0,
            "Kaplama konum verisi geçersiz.")
    stride=v.get("byteStride",12)
    start=v.get("byteOffset",0)+a.get("byteOffset",0)
    require(type(stride) is int and 12<=stride<=252 and start>=v.get("byteOffset",0)
            and start+(a["count"]-1)*stride+12<=min(len(bin_data),v.get("byteOffset",0)+v["byteLength"]),
            "Kaplama veri sınırı geçersiz.")
    values=tuple(struct.unpack_from("<fff",bin_data,start+j*stride) for j in range(a["count"]))
    require(all(math.isfinite(x) for vertex in values for x in vertex),"Kaplama konumu sonlu olmalı.")
    return values


def triangles(doc, bin_data, idx, point_count):
    accessor=doc["accessors"][idx]
    view=doc["bufferViews"][accessor["bufferView"]]
    bits={5121:"B",5123:"H",5125:"I"}
    count=accessor["count"]
    require(accessor["componentType"] in bits and accessor["type"]=="SCALAR"
            and type(count) is int and 0<count<=600 and count%3==0 and "sparse" not in accessor
            and view.get("buffer",0)==0 and "byteStride" not in view,"Kaplama üçgen sayacı geçersiz.")
    fmt=bits[accessor["componentType"]]
    start=view.get("byteOffset",0)+accessor.get("byteOffset",0)
    require(start>=view.get("byteOffset",0) and start+count*struct.calcsize(fmt)<=
            min(len(bin_data),view.get("byteOffset",0)+view["byteLength"]),"Kaplama üçgen verisini aşıyor.")
    flat=struct.unpack_from("<"+fmt*count,bin_data,start)
    require(all(i<point_count for i in flat),"Kaplama üçgeni olmayan bir noktaya bağlı.")
    return zip(flat[::3],flat[1::3],flat[2::3])


def check_faces(part,vertices,source_triangles):
    ideal=tuple(xyz(v) for v in part.vertices)
    mapping=[next((i for i,target in enumerate(ideal) if near(pos,target)),-1) for pos in vertices]
    require(set(mapping)==set(range(len(ideal))),"Kaplama gerçek ağ konumları onaylı derinlik ve kesitle eşleşmiyor.")
    expected=[set(face) for face in part.faces]
    found=[[] for _ in expected]
    for a,b,c in source_triangles:
        tri=frozenset((mapping[a],mapping[b],mapping[c]))
        matches=[i for i,face in enumerate(expected) if tri<=face]
        require(len(tri)==3 and len(matches)==1,"Kaplama üçgeni gerçek girintiyi veya ağ sınırını kesiyor.")
        original=part.faces[matches[0]]
        order=tuple(original.index(mapping[i]) for i in (a,b,c))
        require((order[1]-order[0])%len(original)<(order[2]-order[0])%len(original),
                "Kaplama yüzünün dışa bakan yönü ters.")
        current=found[matches[0]]
        require(tri not in current,"Kaplama üst üste yinelenen üçgen taşıyor.")
        current.append(tri)
    for outline,rows in zip(part.faces,found):
        require(len(rows)==len(outline)-2,"Kaplama derinlik yüzü veya iç çerçevesi eksik.")
        boundary={frozenset((a,b)) for a,b in zip(outline,outline[1:]+outline[:1])}
        edges=Counter(frozenset((a,b)) for triangle in rows for a in triangle for b in triangle if a<b)
        require(all(edges[e]==1 for e in boundary) and all(f==2 for e,f in edges.items() if e not in boundary),
                "Kaplama yüzünde yarık veya üst üste bindirilmiş üçgen var.")


def xyz(v):
    return (v[0],v[2],-v[1])


def near(a,b):
    return isinstance(a,(list,tuple)) and len(a)==len(b) and all(type(x) in (int,float) and abs(x-y)<0.00006 for x,y in zip(a,b))


def verify_geometry(doc,bin_data,plan,stamp):
    nodes=doc["nodes"]
    room=next(i for i,node in enumerate(nodes) if node.get("extras",{}).get("aura_location_id")==plan["mekan"])
    checked={}
    specs={part.id:part for part in parts(plan)}
    for index,node in enumerate(nodes):
        extras=node.get("extras",{})
        if STAMP not in extras and ROLE not in extras: continue
        key=extras.get(ROLE)
        require(type(key) is str and key in specs and key not in checked and extras.get(STAMP)==stamp,
                "Fazladan veya izsiz kaplama parçası.")
        expected=specs[key]
        require(not {"skin","children","camera","matrix","rotation","scale"}.intersection(node)
                and index in nodes[room].get("children",[]) and
                sum(index in parent.get("children",[]) for parent in nodes)==1
                and near(node.get("translation"),xyz(expected.xyz)),
                "Kaplama parçası onaylı arka duvar düzleminde değil.")
        prim=doc["meshes"][node["mesh"]]["primitives"]
        require(len(prim)==1 and prim[0].get("mode",4)==4,"Kaplama ayrı, tek yüzeyli bir ağ olmalı.")
        prim=prim[0]
        real=positions(doc,bin_data,prim["attributes"]["POSITION"])
        check_faces(expected,real,triangles(doc,bin_data,prim["indices"],len(real)))
        pbr=doc["materials"][prim["material"]]["pbrMetallicRoughness"]
        finish=FINISHES[plan["bitis"]]
        require("baseColorTexture" not in pbr and "metallicRoughnessTexture" not in pbr
                and near(pbr.get("baseColorFactor"),(*finish[expected.finish],1))
                and near((pbr.get("roughnessFactor",1),pbr.get("metallicFactor",1)),finish[4:]),
                "Kaplama fiziksel yüzey değerleri değişmiş.")
        checked[key]=expected.finish
    require(checked.keys()==specs.keys(),"Onaylı kaplama parçası eksik.")
    return {"sha256":stamp,"parca_sayisi":len(checked),
            "parcalar":{key:{"konum":xyz(part.xyz),"renk":FINISHES[plan["bitis"]][part.finish],
                   "pbr":FINISHES[plan["bitis"]][4:]} for key,part in specs.items()}}
