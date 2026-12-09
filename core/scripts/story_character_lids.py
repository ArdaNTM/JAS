"""Portable upper/lower eyelid expression with fitted, shared aperture seams."""
from __future__ import annotations

import math
import struct

from story_character_gaze import require, vec3
from character_blink_craft import PROFILE as BLINK_SEAL, TAG as BLINK_TAG, ROLES as BLINK_ROLES

from character_lid_attachment import PROFILE as LID_ATTACHMENT, TAG as LID_ATTACHMENT_TAG, JOIN, FEATHER
from character_lid_canthus import PROFILE as CANTHUS, TAG as CANTHUS_TAG, RESULT as CANTHUS_RESULT, SUCCESS as CANTHUS_DONE, RETAINED as CANTHUS_HELD

LID_PROFILE="goz-acikligi-1"
LID_TARGETS=("Göz kısma", "Gözü geniş açma")
LID_ROLES={"upper":"lid","lower":"lid","sclera":"eye","lash":"lash"}


def select_lid_cast(ids, cast):
    selection=set(ids)
    if len(selection)!=len(ids) or not selection<={actor["id"] for actor in cast}:
        raise ValueError("Göz açıklığı için öyküdeki farklı karakter kimliklerini seç.")
    return selection


def aperture_motion(u,z,low,high,role,target):
    """Metre-proportional deltas; fixed corners, no float at the lid/sclera seam."""
    shape=max(0.,1.-u*u)**.74
    if target==LID_TARGETS[0]:
        upper,lower=-.0038*shape,.0022*shape
        forward=-.0047*shape**.5
    elif target==LID_TARGETS[1]:
        upper,lower=.0032*shape,-.00165*shape
        forward=0.
    else:
        raise ValueError("Bilinmeyen göz açıklığı.")
    if role=="sclera":
        t=max(0.,min(1.,(z-low)/max(.000001,high-low)))
        return 0.,lower+(upper-lower)*t
    if role=="lash":
        return forward,upper
    edge=high if role=="upper" else low
    span=(.006 if role=="upper" else .0045)*(.16+.84*shape)
    amt=max(0.,1.-abs(z-edge)/span)
    amt=amt*amt*(3.-2.*amt)
    # The squint ribbon must actually cover the front curvature of the iris.
    # Preserve a wider occlusion cushion, tapered into the old skin at the
    # edge of the ribbon, instead of matching the steeper motion falloff.
    cover=min(1.,amt*3.2)
    return forward*cover,(upper if role=="upper" else lower)*amt


def has_lid_expression(doc):
    return any({"aura_lid_expression",BLINK_TAG,LID_ATTACHMENT_TAG,CANTHUS_TAG,CANTHUS_RESULT}.intersection(n.get("extras",{})) for n in doc.get("nodes",[])) or any(
        name in LID_TARGETS for mesh in doc.get("meshes",[]) for name in mesh.get("extras",{}).get("targetNames",[]))



def morph_points(doc,data,index,count):
    """Blender emits sparse zero-base stock eyelid deltas at fixed corners."""
    accessors=doc["accessors"]
    require(type(index) is int and 0<=index<len(accessors),"Göz hedef dizisi geçersiz.")
    entry=accessors[index]
    if "sparse" not in entry:
        return vec3(doc,data,index,count)
    require(set(entry)<={"componentType","count","max","min","sparse","type"} and
            entry.get("type")=="VEC3" and entry.get("componentType")==5126 and
            type(count) is int and entry.get("count")==count and 1<=count<=1200,
            "Yoğun olmayan göz hedefi yalnız sınırlı sıfır tabanlı VEC3 olabilir.")
    sparse=entry["sparse"]
    n=sparse.get("count")
    require(set(sparse)=={"count","indices","values"} and type(n) is int and 1<=n<=count,
            "Yoğun olmayan göz hedefi sayısı geçersiz.")
    pointers=sparse["indices"];vectors=sparse["values"]
    kind=pointers.get("componentType")
    require(kind in (5121,5123) and set(pointers)<={"bufferView","byteOffset","componentType"}
            and set(vectors)<={"bufferView","byteOffset"},"Göz hedefi sıralı küçük yerel diziler içermeli.")
    def area(field,size,alignment):
        views=doc["bufferViews"];key=field.get("bufferView")
        require(type(key) is int and 0<=key<len(views),"Göz hedef ağı adresi geçersiz.")
        view=views[key]
        start,offset,length=view.get("byteOffset",0),field.get("byteOffset",0),view.get("byteLength")
        require(view.get("buffer")==0 and "byteStride" not in view and
                all(type(v) is int and v>=0 for v in (start,offset,length)) and
                (start+offset)%alignment==0 and offset+size<=length and start+length<=len(data),
                "Göz hedef ağı paket sınırları dışında.")
        return memoryview(data)[start+offset:start+offset+size]
    size=1 if kind==5121 else 2
    indices=struct.iter_unpack("<B" if size==1 else "<H",area(pointers,n*size,size))
    values=struct.iter_unpack("<fff",area(vectors,n*12,4))
    points=[(0.,0.,0.)]*count
    previous=-1
    for (i,),value in zip(indices,values,strict=True):
        require(previous<i<count,"Göz hedef dizini sıralı ve benzersiz olmalı.")
        points[i]=value
        previous=i
    return points


def seam(doc,data,node):
    primitive=doc["meshes"][node["mesh"]]["primitives"][0]
    base=primitive["attributes"]["POSITION"]
    count=doc["accessors"][base]["count"]
    initial=list(vec3(doc,data,base,count))
    motion=list(morph_points(doc,data,primitive["targets"][0]["POSITION"],count))
    role=node["extras"]["aura_lid_role"]
    require(all(math.isfinite(v) for p in initial for v in p) and
            all(math.isfinite(dx) and abs(dx)<.000003 and abs(dy)<.023 and
                -.000003<=dz<.011 for dx,dy,dz in motion),
            "Kırpma kapağı özgün göz genişliğini veya güvenli hareket aralığını aştı.")
    by_column={}
    for (x,y,z),(_,dy,dz) in zip(initial,motion,strict=True):
        by_column.setdefault(round(x,6),[]).append((y,z,dy,dz))
    use_min=role in {"upper","lash"}
    return {col:min(values,key=lambda v:(v[0] if use_min else -v[0],-v[1]))
            for col,values in by_column.items()}


def inspect_blink_seal(doc,data,nodes,rig,relevant):
    tagged=[node for node in nodes if BLINK_TAG in node.get("extras",{})]
    if not tagged:return
    tags={(node.get("extras",{}).get("aura_face_side"),node.get("extras",{}).get("aura_lid_role")):
          node for node in tagged}
    require(rig.get("aura_face_craft")=="ten-mimik-1" and len(tagged)==len(tags)==6 and
            all(node in relevant and node["extras"].get(BLINK_TAG)==BLINK_SEAL for node in tagged) and
            set(tags)=={(side,role) for side in "LR" for role in BLINK_ROLES},
            "Kırpma çizgisi yalnız çifte onaylı sağ/sol kapak ve kirpiğe bağlı olmalı.")
    for side in "LR":
        upper,lower,lash=(seam(doc,data,tags[(side,role)]) for role in BLINK_ROLES)
        require(len(upper)==len(lower)==25 and len(lash)==21 and upper.keys()==lower.keys()
                and lash.keys()<=upper.keys(),"İki kapak ve kirpik aynı göz kesitine yerleşmeli.")
        active=0
        for col in sorted(upper)[2:-2]:
            uh,ud,uy,uz=upper[col]
            lh,ld,ly,lz=lower[col]
            bh,bd,by,bz=lash[col]
            gap=uh-lh
            require(gap>.002 and uy<0.<ly and uz>0 and lz>0 and bz>0,
                    "Gerçek kırpma ağları iki yandan kapanmalı.")
            ey,fy=uh+uy,lh+ly
            require(-.0010<ey-fy<.00003 and abs(ud+uz-(ld+lz))<.00008,
                    "Üst ve alt kapak göz önünde aynı fiziksel çizgide birleşmeli.")
            require(abs(bh+by-ey)<.00034 and .0<bd+bz-(ud+uz)<.00065,
                    "Kirpik çizgisi hareketlenen üst kapaktan kopmamalı.")
            active+=1
        require(active==21,"Kırpma çizgisinde tam kapak kapsaması yok.")


def inspect_lid_attachment(doc,data,nodes,rig,relevant):
    from story_smile_attachment import FrontTriangles, indices

    tagged=[node for node in nodes if LID_ATTACHMENT_TAG in node.get("extras",{})]
    if not tagged:return
    scoped=[node for node in relevant if node["extras"].get("aura_lid_role") in {"upper","lower"}]
    require(rig.get("aura_face_craft")=="ten-mimik-1" and tagged==scoped and len(tagged)==4
            and all(node["extras"].get(LID_ATTACHMENT_TAG)==LID_ATTACHMENT for node in tagged),
            "Dört ten birleşimi yalnız çifte onaylı üst ve alt kapaklara bağlı olmalı.")
    faces=[node for node in nodes if node.get("extras",{}).get("aura_portrait_part")=="face"
           and node.get("extras",{}).get("aura_face_craft")=="ten-mimik-1"]
    require(len(faces)==1 and faces[0].get("skin")==0,"Göz kapağının gerçek onaylı ten yüzeyi eksik.")
    meshes=doc["meshes"]
    surface=meshes[faces[0]["mesh"]]["primitives"][0]
    source=surface["attributes"]["POSITION"]
    count=doc["accessors"][source]["count"]
    require(type(count) is int and 700<=count<=1200,"Göz kapağı ten ağı bütçe dışında.")
    points=list(vec3(doc,data,source,count))
    require(all(math.isfinite(v) and abs(v)<=5. for p in points for v in p),"Göz kapağı için sonlu ten ölçüsü gerekli.")
    height=(max(p[1] for p in points)-min(p[1] for p in points))/.149
    require(.8<height<2.4,"Göz kapağının yerel boyutu geçersiz.")
    head=FrontTriangles(points,indices(doc,data,surface.get("indices"),count))
    for node in tagged:
        upper=node["extras"]["aura_lid_role"]=="upper"
        primitive=meshes[node["mesh"]]["primitives"][0]
        acc=primitive["attributes"]["POSITION"]
        count=doc["accessors"][acc]["count"]
        require(type(count) is int and 500<=count<=850,"Göz kapağı ten birleşimi nokta bütçesi dışında.")
        rows={}
        for x,y,z in vec3(doc,data,acc,count):
            require(all(math.isfinite(v) and abs(v)<=5. for v in (x,y,z)),"Göz kapağı noktası sonlu olmalı.")
            column=rows.setdefault(x,{})
            column[y]=max(z,column.get(y,-math.inf))
        require(len(rows)==25 and all(len(row)==10 for row in rows.values()),
                "Ten birleşimi aynı 25 özgün kapak sütununu korumalı.")
        errors=[]
        for x,row in rows.items():
            joint,feather=sorted(row,reverse=upper)[:2]
            errors.append(abs((head.at(x,joint)-row[joint])/height-JOIN))
            errors.append(abs((head.at(x,feather)-row[feather])/height-FEATHER))
        require(max(errors)<.000040,
                f"Gözü çevreleyen gerçek kapak dış sınırı tenin içine yumuşak geçmiyor: {max(errors):.8f}.")


def inspect_lid_canthus(nodes,rig,relevant):
    authored=[node for node in nodes if {CANTHUS_TAG,CANTHUS_RESULT}.intersection(node.get("extras",{}))]
    if not authored:return
    eligible=[node for node in relevant if node["extras"].get("aura_lid_role")=="lower"]
    require(rig.get("aura_face_craft")=="ten-mimik-1" and authored==eligible and len(authored)==2
            and {node["extras"].get("aura_face_side") for node in authored}=={"L","R"},
            "İç alt kapak yalnız iki çifte onaylı özgün yüzeye bağlanmalı.")
    for node in authored:
        mark=node["extras"]
        require(mark.get(LID_ATTACHMENT_TAG)==LID_ATTACHMENT and mark.get(BLINK_TAG)==BLINK_SEAL and
                ((mark.get(CANTHUS_RESULT)==CANTHUS_DONE and mark.get(CANTHUS_TAG)==CANTHUS) or
                 (mark.get(CANTHUS_RESULT)==CANTHUS_HELD and CANTHUS_TAG not in mark)),
                "İç alt kapağın gerçek geometri durumu doğrulanamadı.")


def inspect_lids(doc,binary,nodes,rig,declared):
    relevant=[n for n in nodes if n.get("extras",{}).get("aura_lid_expression")==LID_PROFILE and "mesh" in n]
    sides={(n["extras"].get("aura_face_side"),n["extras"].get("aura_lid_role"),n["extras"].get("aura_portrait_part"))
           for n in relevant}
    require(declared==rig.get("aura_lid_expression")==LID_PROFILE and len(relevant)==8 and
            sides=={(side,role,part) for side in "LR" for role,part in LID_ROLES.items()},
            "İki gözde üst/alt göz kapağı, kirpik ve göz akı ayrı ayrı gerekli.")
    mesh_ids={n.get("mesh") for n in relevant}
    require(len(mesh_ids)==8 and mesh_ids=={i for i,mesh in enumerate(doc["meshes"])
            if set(LID_TARGETS).intersection(mesh.get("extras",{}).get("targetNames",[]))},
            "Göz açıklığı yalnız sekiz seçili yüzeyde olabilir.")
    for animation in doc.get("animations",[]):
        for channel in animation["channels"]:
            target=channel["target"]
            if target.get("path")=="weights":
                key=target.get("node")
                require(type(key) is int and 0<=key<len(nodes) and nodes[key].get("mesh") not in mesh_ids,
                        "Göz açıklığı onaysız klip ağırlıklarıyla sürülemez.")
    for node in relevant:
        index=node.get("mesh")
        require(node.get("skin")==0 and type(index) is int and 0<=index<len(doc["meshes"]) and
                node.get("weights",[0,0,0])==[0,0,0],"Göz açıklığı ağı başa bağlı ve nötr olmalı.")
        mesh=doc["meshes"][index];prims=mesh.get("primitives",[])
        require(mesh.get("extras",{}).get("targetNames")==["Göz kapama",*LID_TARGETS] and
                mesh.get("weights")==[0,0,0] and len(prims)==1,"Ayrı kırpma ve açıklık hedefleri gerekli.")
        prim=prims[0];base=prim["attributes"]["POSITION"];accessors=doc["accessors"]
        require(type(base) is int and 0<=base<len(accessors),"Göz temel ağı geçersiz.")
        count=accessors[base]["count"];targets=prim.get("targets",[])
        require(len(targets)==3,"Üç ayrı düzenlenebilir göz hedefi gerekli.")
        role=node["extras"]["aura_lid_role"]
        for i in (1,2):
            ys=[]
            for x,y,z in morph_points(doc,binary,targets[i].get("POSITION"),count):
                require(all(math.isfinite(v) for v in (x,y,z)) and abs(x)<.000003 and
                        abs(y)<.010 and (-.000003<=z<.0095 if i==1 else abs(z)<.000003),
                        "Göz açıklığı yer değiştirmesi sınır dışında.")
                ys.append(y)
            rise=role=="lower" if i==1 else role in ("upper","lash")
            if role=="sclera":
                require(min(ys)<-.0017 and max(ys)>.0017,"Göz akı iki yönde açılmalı ve kısılmalı.")
            elif rise:
                require(max(ys)>.0017 and min(ys)>-.000003,"Göz kapağı gereken yöne açılmıyor.")
            else:
                require(min(ys)<-.0017 and max(ys)<.000003,"Göz kapağı gereken yöne kısılmıyor.")
    inspect_blink_seal(doc,binary,nodes,rig,relevant)
    inspect_lid_attachment(doc,binary,nodes,rig,relevant)
    inspect_lid_canthus(nodes,rig,relevant)
    return True
