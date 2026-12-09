"""Portable independently sampled pupil/iris occlusion contract."""
import math
import struct

from character_pupil_craft import PROFILE,TAG,SLICES,IRIS_TAG,IRIS_PROFILE as RING_PROFILE
from story_character_gaze import require,vec3
from story_smile_attachment import FrontTriangles
from story_character_lids import morph_points

PART="aura_portrait_part"
SIDE="aura_face_side"
IRIS_PROFILE="radial-pigment-1"
MIN_CLEARANCE=.000035
MAX_CLEARANCE=.00080


def triangle_indices(doc,binary,index,count):
    access=doc["accessors"]
    require(type(index) is int and 0<=index<len(access),"Göz üçgenlerinin yerel dizisi eksik.")
    spec=access[index]
    kind={5123:(2,"H"),5125:(4,"I")}.get(spec.get("componentType"))
    length,key=spec.get("count"),spec.get("bufferView")
    require(kind is not None and type(length) is int and 180<=length<=11520 and length%3==0 and
            spec.get("type")=="SCALAR" and not spec.get("normalized") and "sparse" not in spec and
            type(key) is int and 0<=key<len(doc["bufferViews"]),"Gerçek göz üçgenleri sınırlı işaretsiz dizi olmalı.")
    size,code=kind
    view=doc["bufferViews"][key]
    start,offset,total=view.get("byteOffset",0),spec.get("byteOffset",0),view.get("byteLength")
    require(view.get("buffer")==0 and "byteStride" not in view and
            all(type(v) is int and v>=0 for v in (start,offset,total)) and
            (start+offset)%size==0 and offset+size*length<=total and start+total<=len(binary),
            "Göz üçgenlerinin yerel adresi paket sınırları dışında.")
    values=list(struct.iter_unpack("<"+code*3,memoryview(binary)[start+offset:start+offset+size*length]))
    require(all(max(tri)<count and len(set(tri))==3 for tri in values),"Gerçek göz üçgeninde geçersiz nokta.")
    return values


def geometry(doc,binary,node,max_points):
    meshes,accessors=doc["meshes"],doc["accessors"]
    index=node.get("mesh")
    require(type(index) is int and 0<=index<len(meshes) and node.get("skin")==0,
            "Göz yüzeyi özgün baş iskeletine bağlı olmalı.")
    content=meshes[index]
    prim=content.get("primitives",[])
    require(len(prim)==1,"Göz yüzeyi tek düzenlenebilir yerel ağ olmalı.")
    entry=prim[0]
    ref=entry.get("attributes",{}).get("POSITION")
    require(type(ref) is int and 0<=ref<len(accessors),"Gerçek göz konum dizisi eksik.")
    count=accessors[ref].get("count")
    require(type(count) is int and 100<=count<=max_points,"Gerçek göz konum sayısı beklenenden farklı.")
    points=list(vec3(doc,binary,ref,count))
    require(all(math.isfinite(v) and abs(v)<=5. for q in points for v in q),"Göz konumları sonlu ve yerel olmalı.")
    return points,triangle_indices(doc,binary,entry.get("indices"),count),entry,content


def perimeter(points,expected=SLICES,max_radius=.007):
    # The independently bound front and rear rings share projected x/y;
    # use the foremost actual coordinate at each key, not point order.
    lookup={}
    for x,y,z in points:
        key=(x,y)
        lookup[key]=max(z,lookup.get(key,-math.inf))
    min_x=min(p[0] for p in lookup)
    max_x=max(p[0] for p in lookup)
    min_y=min(p[1] for p in lookup)
    max_y=max(p[1] for p in lookup)
    radius_x=(max_x-min_x)/2
    radius_y=(max_y-min_y)/2
    require(.001<radius_x<max_radius and .001<radius_y<max_radius,
            "Göz bebeğinin gerçek eliptik silueti ölçü dışı.")
    cx,cy=min_x+radius_x,min_y+radius_y
    on_ring=[(x,y,z) for (x,y),z in lookup.items()
             if math.hypot((x-cx)/radius_x,(y-cy)/radius_y)>.995]
    require(len(on_ring)==expected,"Taşınabilir göz bebeği özgün çevre halkasını kaybetti.")
    return on_ring



def posed_vertices(points,targets,weights):
    require(len(targets)==len(weights) and all(0.<=w<=1. for w in weights),
            "Yerel optik poz bilinmeyen hareket ağırlığı içeriyor.")
    active=[(d,w) for d,w in zip(targets,weights,strict=True) if w]
    if not active:return points
    return [tuple(adjusted+sum(samples[i][coord]*weight for samples,weight in active)
                  for coord,adjusted in enumerate(point)) for i,point in enumerate(points)]


def local_motion(doc,binary,entry,points,names):
    targets=entry.get("targets",[])
    require(len(targets)==len(names) and names in (["Göz kapama"],["Göz kapama","Bakış sol","Bakış sağ"]),
            "Taşınabilir optik hareketler yalnız başın yerel kırpma ve bakış hedefleri olmalı.")
    records=[tuple(morph_points(doc,binary,target.get("POSITION"),len(points))) for target in targets]
    require(all(math.isfinite(value) and abs(value)<.024 for record in records for point in record for value in point),
            "Gözün gerçek poz eğrileri sonlu veya yerel değil.")
    return records


def verify_optical_phases(doc,binary,edge,iris,pupil,targets):
    """Check moving, original tagged GLB vertices against both posed shells.

    Radial coordinates are intentionally chosen once in the authored base
    shape. An elliptical fit after posing would measure different vertices
    and could mistake newly clipped side-gaze for a fresh optic outline.
    """
    named={layer:tuple(data[0]) for layer,data in (("iris",iris),("pupil",pupil))}
    contours={layer:set(perimeter(values,96,max_radius=.012) if layer=="iris" else perimeter(values))
              for layer,values in named.items()}
    landmarks={layer:tuple(i for i,point in enumerate(values) if point in contours[layer])
               for layer,values in named.items()}
    for layer,expected in (("iris",96),("pupil",24)):
        require(len(landmarks[layer])==expected,"Gerçek optik temas halkası benzersiz olmalı.")
    motion=[local_motion(doc,binary,entry,points,targets) for points,_,entry,_ in (edge,iris,pupil)]
    phases=((0.,),(.43,)) if len(targets)==1 else (
        (0.,0.,0.),(0.,.72,0.),(0.,0.,.72),(.43,.53,0.),(.43,0.,.53),
    )
    for phase in phases:
        moved=[posed_vertices(data[0],change,phase) for data,change in zip((edge,iris,pupil),motion,strict=True)]
        parents=[FrontTriangles(moved[0],edge[1]),FrontTriangles(moved[1],iris[1])]
        for layer,parent,points in zip(("iris","pupil"),parents,moved[1:],strict=True):
            checks=[]
            for i in landmarks[layer]:
                x,y,z=points[i]
                checks.append(z-parent.at(x,y))
            require(all(MIN_CLEARANCE<gap<MAX_CLEARANCE for gap in checks),
                    "Taşınabilir optik katman kırpma veya bakış sırasında arkasındaki gerçek yüzeyi kesti.")

def inspect_pupil_craft(doc,binary,nodes,rig,iris_nodes):
    tagged=[node for node in nodes if TAG in node.get("extras",{})]
    ring_tagged=[node for node in nodes if IRIS_TAG in node.get("extras",{})]
    if not (tagged or ring_tagged):return False
    require(rig.get("aura_face_craft")=="ten-mimik-1" and rig.get("aura_iris_detail")==IRIS_PROFILE and
            len(iris_nodes)==2 and len(tagged)==2 and
            {node["extras"].get(SIDE) for node in tagged}=={"L","R"},
            "İrise oturan göz bebeği için iki çifte onaylı özgün optik yüzey gerekli.")
    peers={node["extras"].get(SIDE):node for node in iris_nodes}
    adjacent=[node for node in nodes if node.get("extras",{}).get(PART)=="iris-edge"]
    edges={node["extras"].get(SIDE):node for node in adjacent}
    require(ring_tagged==iris_nodes and all(node["extras"].get(IRIS_TAG)==RING_PROFILE for node in ring_tagged)
            and len(adjacent)==2 and set(edges)=={"L","R"},
            "Her gerçek pigment kabuğu yalnız aynı taraftaki özgün iris çevresine bağlanabilir.")
    require(set(peers)=={"L","R"},"Sağ ve sol iris ayrıştırılamadı.")
    require(len({node.get("mesh") for node in [*iris_nodes,*tagged,*adjacent]})==6,
            "İris, çevre ve göz bebeği ayrı altı düzenlenebilir optik yüzey olmalı.")
    for pupil in tagged:
        meta=pupil["extras"]
        require(meta.get(PART)=="pupil" and meta.get(TAG)==PROFILE,
                "Yalnız gerçek göz bebeği mevcut irise bağlanabilir.")
        iris=peers[meta[SIDE]]
        require(iris["extras"].get(PART)=="iris" and
                iris["extras"].get("aura_iris_detail")==IRIS_PROFILE,
                "Göz bebeği aynı taraftaki ayrıntılı irisin dışına bağlanamaz.")
        iris_geometry=geometry(doc,binary,iris,1850)
        edge_geometry=geometry(doc,binary,edges[meta[SIDE]],180)
        pupil_geometry=geometry(doc,binary,pupil,180)
        edge_points,edge_tri,_,edge_mesh=edge_geometry
        points,tri,entry,pupil_mesh=pupil_geometry
        opted=iris_geometry[3].get("extras",{}).get("targetNames")
        require(len(edge_points)==122 and len(edge_tri)==240 and
                edge_mesh.get("extras",{}).get("targetNames")==opted,
                "İris çevresi özgün iskelet, kırpma ve bakış hedeflerini korumalı.")
        require(len(points)==122 and len(tri)==240 and
                pupil_mesh.get("extras",{}).get("targetNames")==opted,
                "Özgün göz bebeği kırpma ve bakış hedefleri veya kapalı kabuk eksik.")
        materials=doc["materials"]
        material=entry.get("material")
        require(type(material) is int and 0<=material<len(materials),"Göz bebeğinin yerel malzemesi eksik.")
        pbr=materials[material].get("pbrMetallicRoughness",{})
        color=pbr.get("baseColorFactor",[])
        rough=pbr.get("roughnessFactor")
        require(len(color)==4 and color[3]==1. and max(color[:3])<.020 and
                type(rough) in (float,int) and abs(rough-.24)<.001 and pbr.get("metallicFactor")==0.,
                "Göz bebeği renk veya PBR malzemesini kaybetti.")
        verify_optical_phases(doc,binary,edge_geometry,iris_geometry,pupil_geometry,opted)
    return True
