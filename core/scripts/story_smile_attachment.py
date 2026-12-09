"""Portable proof for the bounded editable lip-to-face smile deformation."""
import math
import struct

from character_smile_attachment import PROFILE,TAG
from story_character_gaze import require,vec3
from story_character_lids import morph_points

PARTS={"lip-upper","lip-lower","lip-seam"}


def indices(doc,data,ref,count):
    acc=doc["accessors"]
    require(type(ref) is int and 0<=ref<len(acc),"Yüz üçgen dizisi eksik.")
    entry=acc[ref]
    size,fmt={5123:(2,"H"),5125:(4,"I")}.get(entry.get("componentType"),(0,""))
    length,key=entry.get("count"),entry.get("bufferView")
    require(size and entry.get("type")=="SCALAR" and type(length) is int and 1200<=length<=8000
            and length%3==0 and "sparse" not in entry and not entry.get("normalized")
            and type(key) is int and 0<=key<len(doc["bufferViews"]),
            "Yüz üçgenleri sınırlı, işaretsiz bir yerel dizi olmalı.")
    view=doc["bufferViews"][key]
    start,offset,total=view.get("byteOffset",0),entry.get("byteOffset",0),view.get("byteLength")
    require(view.get("buffer")==0 and "byteStride" not in view and
            all(type(v) is int and v>=0 for v in (start,offset,total)) and (start+offset)%size==0 and
            offset+length*size<=total and start+total<=len(data),
            "Yüz üçgenleri GLB paket sınırları dışında.")
    values=struct.iter_unpack("<"+fmt*3,memoryview(data)[start+offset:start+offset+length*size])
    triples=list(values)
    require(all(max(tri)<count and len(set(tri))==3 for tri in triples),"Yüz üçgeninde geçersiz nokta.")
    return triples


class FrontTriangles:
    """Bounded 2D triangle intersections with the final exported face surface."""
    STEP=.012

    def __init__(self,vertices,triangles):
        self.bands={}
        for i,j,k in triangles:
            a,b,c=(vertices[i],vertices[j],vertices[k])
            low=min(a[1],b[1],c[1])
            high=max(a[1],b[1],c[1])
            if max(a[2],b[2],c[2])<.014 or high-low<1e-8:continue
            u=b[0]-a[0],b[1]-a[1],b[2]-a[2]
            v=c[0]-a[0],c[1]-a[1],c[2]-a[2]
            denom=u[0]*v[1]-u[1]*v[0]
            if abs(denom)<1e-12:continue
            first=math.floor(low/self.STEP)
            last=math.floor(high/self.STEP)
            require(last-first<=30,"Yüz yerel ifade ölçüsü çok geniş.")
            for band in range(first,last+1):
                self.bands.setdefault(band,[]).append((a,u,v,1./denom))

    def at(self,x,y):
        zs=[]
        for a,u,v,denom in self.bands.get(math.floor(y/self.STEP),[]):
            px=x-a[0];py=y-a[1]
            p=(px*v[1]-py*v[0])*denom
            q=(py*u[0]-px*u[1])*denom
            if p>=-0.00005 and q>=-0.00005 and p+q<=1.00005:
                zs.append(a[2]+p*u[2]+q*v[2])
        require(bool(zs),"Taşınabilir gülümsemede gerçek yüz temas noktası eksik.")
        return max(zs)


def positions(doc,data,primitive,count):
    pts=list(vec3(doc,data,primitive["attributes"]["POSITION"],count))
    deltas=list(morph_points(doc,data,primitive["targets"][0]["POSITION"],count))
    require(all(math.isfinite(v) and abs(v)<=5. for p in (*pts,*deltas) for v in p),
            "Gülümseme yüzeyi sonlu ve yerel olmalı.")
    moved=[tuple(p+q for p,q in zip(base,delta,strict=True)) for base,delta in zip(pts,deltas,strict=True)]
    return pts,moved


def inspect_smile_attachment(doc,data,nodes,rig,face,face_count):
    markers=[node for node in nodes if TAG in node.get("extras",{})]
    if not markers:return
    tags={node.get("extras",{}).get("aura_portrait_part"):node for node in markers}
    require(rig.get("aura_face_craft")=="ten-mimik-1" and len(markers)==len(tags)==3 and set(tags)==PARTS
            and all(node["extras"].get(TAG)==PROFILE and node.get("skin")==0 for node in markers),
            "Gülümseme teması yalnız onaylı üst/alt dudak ve iç yüzeyle taşınmalı.")
    src,posed=positions(doc,data,face,face_count)
    topology=indices(doc,data,face.get("indices"),face_count)
    neutral=FrontTriangles(src,topology)
    expression=FrontTriangles(posed,topology)
    meshes=doc["meshes"]
    for part,node in tags.items():
        key=node.get("mesh")
        require(type(key) is int and 0<=key<len(meshes),"Teması korunan dudak ağı eksik.")
        mesh=meshes[key]
        require(mesh.get("extras",{}).get("targetNames",[])[:1]==["Gülümseme"] and
                len(mesh.get("primitives",[]))==1,"Temas mevcut ayrı gülümseme hedefine ait olmalı.")
        prim=mesh["primitives"][0]
        row=prim["attributes"]["POSITION"]
        require(type(row) is int and 0<=row<len(doc["accessors"]),"Dudak yerel nokta adresi geçersiz.")
        count=doc["accessors"][row]["count"]
        require(type(count) is int and 140<=count<=2000,"Dudak temas örneği bütçe dışında.")
        before,after=positions(doc,data,prim,count)
        depths=[]
        for i in range(0,count,max(1,count//40)):
            x,y,z=before[i];u,v,w=after[i]
            require(abs(u-x)<.004 and -.000005<=v-y<.016 and abs(w-z)<.022,
                    "Gülümseme önceki dudak hareket ölçeği dışına çıktı.")
            old_gap=z-neutral.at(x,y)
            new_gap=w-expression.at(u,v)
            depths.append(abs(new_gap-old_gap))
        require(len(depths)>=38 and max(depths)<.00033,
                f"{part}: GLB gülümsemesi gerçek baş derisine göre kaynak açıklığını korumadı.")
