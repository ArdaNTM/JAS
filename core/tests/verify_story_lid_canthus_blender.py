"""Reopen the four real Blender+GLB packages and measure the animated inner seam."""
from argparse import ArgumentParser
from collections import Counter
import json
from pathlib import Path
import struct
import sys

sys.path[:0] = [str(Path(__file__).parent),str(Path(__file__).parents[1]/"scripts")]
from character_lid_canthus import PROFILE, TAG
from story_character_gaze import vec3
from story_character_lids import inspect_lids,morph_points
from verify_story_lid_attachment_pose_blender import apply_in_place,baked_points,gap,geometry,surface
from verify_story_lid_attachment_blender import side_parts,PROTECTED,chunks
from verify_story_lip_craft_blender import checked_file,digest,manifest,open_blend,require
from verify_story_oral_craft_blender import ear_topology
from verify_story_blink_craft_blender import capture,optical_count

STEPS=(0.,.20,.43,.63,.82,1.)
TRACKS=("Göz kapama","Göz kısma","Gözü geniş açma")
SELECTED={"kisi-1","kisi-11","kisi-25"}


def store(package, entry, *, edited):
    scene=open_blend(checked_file(package,entry,"blend")[0]).scene
    head,caps=side_parts(scene)
    preserved=(digest(scene,PROTECTED),ear_topology(scene),entry.get("local_hair_attachment"))
    snapshot={}
    for part,obj in caps.items():
        require((obj.get(TAG)==PROFILE)==(edited and part[1]=="lower"),"Yanlış alt kapak kapsamı.")
        snapshot[part]=capture(obj)
    return preserved,snapshot


def compare_sources(before,after,edited):
    require(before[0]==after[0],"Göz akı, iris, yüz, boyun, saç, kaş veya kulak değişti.")
    moves=0
    for part,old in before[1].items():
        new=after[1][part]
        if part[1]!="lower" or not edited:
            require(old==new,"İzin dışındaki veya üst kapaktaki düzen değişti.")
            continue
        for key in ("faces","groups","weights","colors","materials"):
            require(old[key]==new[key],f"Özgün kapak {key} verisi değişti.")
        layers={"Temel":old["base"],**old["deltas"]}
        edited_layers={"Temel":new["base"],**new["deltas"]}
        offsets={}
        for label in layers:
            for i,(a,b) in enumerate(zip(layers[label],edited_layers[label],strict=True)):
                row,col=divmod(i%250,25)
                require(a[0]==b[0] and a[2]==b[2],"Özgün kapak göz açıklığı değişti.")
                offset=b[1]-a[1]
                guarded=row>=7 or col>=10 or (row==0 and label==TRACKS[0])
                require(not guarded or offset==0.,"Dış dikiş veya tam kapanma çizgisi değişti.")
                offsets[label,i]=offset
                if i<250 and abs(offset)>1.e-7:moves+=1
                if i>=250:
                    require(abs(offset-offsets[label,i-250])<2.e-7,"Kapak ten kalınlığı değişti.")
                if label in TRACKS[1:]:
                    require(abs(offset-offsets["Temel",i])<2.e-7,"Kısma veya genişleme hareketi değişti.")
    require((moves>=100)==edited,"Çifte onaylı oyuncunun gerçek düzenlenebilir kontrol noktaları eksik.")
    return moves


def poses(package, entry, *, probe_optics):
    source=open_blend(checked_file(package,entry,"blend")[0])
    head,caps=side_parts(source.scene)
    out={}
    for weight in STEPS:
        for obj in caps.values():apply_in_place(obj,{TRACKS[0]:weight})
        source.view_layer.update()
        graph=source.evaluated_depsgraph_get()
        front=surface(head,baked_points(head,graph))
        out[weight]={}
        for (side,part),obj in caps.items():
            if part!="lower":continue
            coords=baked_points(obj,graph)
            if probe_optics:geometry(obj,coords)
            rows=[[gap(front,p)*1000 for p in coords[start:start+25]] for start in range(0,175,25)]
            starts=[next((i for i in range(1,11) if r[i]<0),11) for r in rows]
            out[weight][side]={
                "rough":sum(abs(a-b) for a,b in zip(starts,starts[1:])),
                "floating":sum(row[0]<-.40 and row[1]>.10 for row in rows),
                "crossings":sum(sum((r[i]>0)!=(r[i+1]>0) for i in range(1,10)) for r in rows),
            }
    for side in "LR" if probe_optics else ():
        for direction in (-.72,0.,.72):
            require(optical_count(source.scene,side,1.,direction)["optic"]==0,
                    "Gerçek tam kırpma göz akını veya irisi yeniden ortaya çıkardı.")
        require(optical_count(source.scene,side,0.,0.)["optic"]>95,"Açık gözün gerçek optik yüzeyi kayboldu.")
    return out


def optical_indices(doc,raw,reference,total):
    # Small irises and glints may have fewer triangles than the
    # separately bounded production face parser's allotted count.
    entry=doc["accessors"][reference]
    n=entry["count"]
    advance,code={5123:(2,"H"),5125:(4,"I")}[entry["componentType"]]
    require(entry["type"]=="SCALAR" and 3<=n<=40000 and n%3==0,
            "Küçük optik GLB ağı geçerli bir üçgen dizisi olmalı.")
    view=doc["bufferViews"][entry["bufferView"]]
    require(view["buffer"]==0 and "sparse" not in entry and "byteStride" not in view,
            "Küçük optik GLB ağı düzenlenebilir yerel dizi olmalı.")
    offset=entry.get("byteOffset",0)
    start=view.get("byteOffset",0)
    stop=start+offset+advance*n
    require(0<=offset and 0<=start and stop <= min(start+view["byteLength"],len(raw)),
            "Küçük optik GLB dizisi paket dışına taşıyor.")
    triples=tuple(struct.iter_unpack("<"+code*3,raw[start+offset:stop]))
    require(all(max(tri)<total and len(set(tri))==3 for tri in triples),
            "Küçük optik GLB ağı hatalı üçgen içeriyor.")
    return triples


def portable(package,entry):
    _,raw=checked_file(package,entry,"glb")
    doc,binary=chunks(raw)
    nodes=doc["nodes"]
    rig=next(node["extras"] for node in nodes
             if node.get("extras",{}).get("aura_lid_expression")=="goz-acikligi-1"
             and node["extras"].get("aura_lid_role") is None)
    require(inspect_lids(doc,binary,nodes,rig,"goz-acikligi-1"),"Bağımsız GLB göz denetimi başarısız.")
    scope={}
    for node in nodes:
        info=node.get("extras",{})
        if info.get("aura_portrait_part") not in {"lid","eye","iris","iris-edge","pupil","lash","eye-glint"}:
            continue
        prim=doc["meshes"][node["mesh"]]["primitives"][0]
        index=prim["attributes"]["POSITION"]
        count=doc["accessors"][index]["count"]
        scope[info["aura_face_side"],info.get("aura_lid_role",info["aura_portrait_part"])]={
            "extras":info,"points":tuple(vec3(doc,binary,index,count)),
            "shapes":tuple(tuple(morph_points(doc,binary,s["POSITION"],count)) for s in prim.get("targets",[])),
            "surface":optical_indices(doc,binary,prim["indices"],count),
            "material":doc["materials"][prim["material"]],
        }
    return scope


def compare_portable(before,after):
    require(before.keys()==after.keys() and len(after)==16,"İki gözdeki 16 özgün optik yüzey eksik.")
    for part,old in before.items():
        new=after[part]
        if part[1]=="lower":
            require(old["material"]==new["material"] and old["points"]!=new["points"] and
                    new["extras"].get(TAG)==PROFILE,"Taşınabilir PBR veya gerçek alt kapak izi yanlış.")
        else:
            require(old==new,"Üst kapak veya optik GLB yüzeyi, PBR veya hareket bilgisi değişti.")


def run(packages):
    books=[manifest(path) for path in packages]
    require(len(books[0])==25 and all(book.keys()==books[0].keys() for book in books),
            "Dört pakette de aynı 25 özgün oyuncu gerekli.")
    report=Counter()
    for role in sorted(books[0]):
        for before,after,edited in [(0,1,True),(2,3,role in SELECTED)]:
            old=store(packages[before],books[before][role],edited=False)
            new=store(packages[after],books[after][role],edited=edited)
            changes=compare_sources(old,new,edited)
            report["key_vertices" if before==0 else "selected" if changes else "held"]+=changes if before==0 else 1
    print("CANTHUS_SCOPE",dict(report),flush=True)
    total=Counter()
    cohort=Counter()
    showcase={"kisi-11","kisi-25"}
    for role in sorted(books[0]):
        featured=role in showcase
        if featured:
            compare_portable(*(portable(packages[k],books[k][role]) for k in (0,1)))
        for k,version in [(0,"before"),(1,"after")]:
            poses_by_eye=poses(packages[k],books[k][role],probe_optics=featured)
            if featured:
                print("CANTHUS_POSES",role,version,json.dumps(poses_by_eye),flush=True)
            for pair in poses_by_eye.values():
                for stats in pair.values():
                    measurement={version+"_"+field:count for field,count in stats.items()}
                    cohort.update(measurement)
                    if featured:total.update(measurement)
    require(total["before_floating"]>=60 and total["after_floating"]<=total["before_floating"]*.12,
            "Gerçek alt kapak iç ucundaki kopuk üçgen örnekleri azalmadı.")
    require(total["after_rough"]<total["before_rough"] and
            cohort["after_rough"]<cohort["before_rough"],
            "Göz kapağının gerçek temas geçişi satırlar arasında daha pürüzlü hâle geldi.")
    require(cohort["after_floating"]<cohort["before_floating"]*.12,
            "Çeşitli onaylı yüzlerde kopuk iç çizgi yeniden görünür oldu.")
    print("CANTHUS_FINAL",dict(total),flush=True)
    print("CANTHUS_COHORT_25",dict(cohort),flush=True)


if __name__=="__main__":
    cli=ArgumentParser()
    cli.add_argument("packages",nargs=4,type=Path,help="before-full after-full before-selected after-selected")
    run(cli.parse_args(sys.argv[sys.argv.index("--")+1:]).packages)
