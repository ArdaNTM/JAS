"""Reopen all four native source packages and independently measure front-surface interference."""
import argparse
from collections import Counter
import json
from pathlib import Path
import struct
import sys

from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE=Path(__file__).parent
sys.path[:0]=[str(HERE),str(HERE.parent/"scripts")]
from character_pupil_craft import PROFILE,TAG,IRIS_PROFILE,IRIS_TAG
from story_dialogue_glb import chunks
from story_pupil_craft import inspect_pupil_craft,perimeter
from story_character_gaze import vec3
from verify_story_blink_craft_blender import bits,capture,optical_count
from verify_story_lid_attachment_pose_blender import apply_in_place,baked_points,geometry
from verify_story_lip_craft_blender import checked_file,digest,manifest,open_blend,require

FEATURED={"kisi-11","kisi-25"}
SELECTED={"kisi-1","kisi-11","kisi-25"}
REGIONS={"face","brow","lip-upper","lip-lower","lip-seam","neck"}


def geometry_snapshot(package,entry,approved):
    blend=open_blend(checked_file(package,entry,"blend")[0])
    face,eyes=bits(blend.scene)
    optics={}
    for key,obj in eyes.items():
        require((obj.get(TAG, "")==PROFILE)==(approved and key[1]=="pupil") and
                (obj.get(IRIS_TAG, "")==IRIS_PROFILE)==(approved and key[1]=="iris"),
                "Sadece çift onaylı irisin gerçek pigment ve göz bebeği yüzeyleri fit işareti taşıyabilir.")
        optics[key]=capture(obj)
    return optics,digest(blend.scene,REGIONS)


def compare_sources(old,new,scope):
    require(old[1]==new[1] and old[0].keys()==new[0].keys(),"Yüz, kaş, dudak veya boyun değişti.")
    moves=0
    for part,before in old[0].items():
        after=new[0][part]
        if part[1] not in {"pupil","iris"} or not scope:
            require(before==after,f"Korunan {part} ağı, kapak veya pigment değişti.")
            continue
        for key in ("faces","groups","weights","colors","materials"):
            require(before[key]==after[key],f"Göz bebeği {key} verisi değişti.")
        front,rear_end=(72,120) if part[1]=="pupil" else (1440,1728)
        initial={"Temel":before["base"],**before["deltas"]}
        updated={"Temel":after["base"],**after["deltas"]}
        require(initial.keys()==updated.keys(),"Göz bebeği eski mimik kanallarını kaybetti.")
        for title,points in initial.items():
            for i,(a,b) in enumerate(zip(points,updated[title],strict=True)):
                require(a[0]==b[0] and a[2]==b[2],"Göz bebeği iristeki özgün eliptik çapı değiştirdi.")
                if front<=i<rear_end or i==rear_end+1:
                    require(a==b,"Göz bebeği kabuğunun korunması gereken arka yüzü değişti.")
                elif title=="Temel" and abs(a[1]-b[1])>1.e-7:
                    moves+=1
    require((moves>=125)==scope,"Onay kapsamı veya gerçek düzenlenebilir göz bebeği değişikliği eksik.")
    return moves


def triangle_tree(obj,points):
    obj.data.calc_loop_triangles()
    return BVHTree.FromPolygons(points,[tuple(t.vertices) for t in obj.data.loop_triangles],all_triangles=True)


def hit_depth(index,x,z):
    hit,*_=index.ray_cast(Vector((x,-.55,z)),Vector((0.,1.,0.)),1.)
    require(hit is not None,"Örnek açısı gözün gerçek üçgen yüzeyine değmedi.")
    return hit.y


def radial_ranges(behind_tree,ahead_tree,rim,radii):
    total=len(rim)
    cx=sum(p.x for p in rim)/total
    cz=sum(p.z for p in rim)/total
    rx=(max(p.x for p in rim)-min(p.x for p in rim))/2
    rz=(max(p.z for p in rim)-min(p.z for p in rim))/2
    require(.001 < rx < .007 and .001 < rz < .012,"Gerçek elliptik göz bebeği yarıçapı ölçü dışı.")
    worst=10.
    owned=Counter()
    for radius in radii:
        for i in range(96):
            j,k=divmod(i,96//total)
            corner=rim[j].lerp(rim[(j+1)%total],k/(96//total))
            x,z=cx+(corner.x-cx)*radius,cz+(corner.z-cz)*radius
            distance=(hit_depth(behind_tree,x,z)-hit_depth(ahead_tree,x,z))*1000
            worst=min(worst,distance)
            owned["front" if distance>0. else "hidden"]+=1
    return worst,owned


def pose_audit(package,entry,scope):
    blend=open_blend(checked_file(package,entry,"blend")[0])
    _,eyes=bits(blend.scene)
    report=Counter()
    posed={}
    for state,weights in {
        "önden":{},
        "sol": {"Bakış sol":.72},
        "sağ": {"Bakış sağ":.72},
        "yarı": {"Bakış sol":.53,"Göz kapama":.43},
        "öteki_yarı": {"Bakış sağ":.53,"Göz kapama":.43},
    }.items():
        for key,obj in eyes.items():
            if key[1] in {"iris","iris-edge","pupil"}:apply_in_place(obj,weights)
        blend.view_layer.update()
        graph=blend.evaluated_depsgraph_get()
        posed[state]={}
        for side in "LR":
            iris=eyes[side,"iris"]
            pupil=eyes[side,"pupil"]
            edge=eyes[side,"iris-edge"]
            ip=baked_points(iris,graph)
            pp=baked_points(pupil,graph)
            ep=baked_points(edge,graph)
            geometry(pupil,pp)
            geometry(iris,ip)
            iris_tree=triangle_tree(iris,ip)
            pairs={
                "pupil":radial_ranges(iris_tree,triangle_tree(pupil,pp),pp[48:72],
                                      (.12,.28,.44,.60,.74,.85,.94,.98)),
                "iris":radial_ranges(triangle_tree(edge,ep),iris_tree,ip[1344:1440],
                                     (.30,.45,.56,.63,.74,.85,.94,.98)),
            }
            posed[state][side]={}
            for layer,(minimum,counts) in pairs.items():
                report.update({layer+"_"+kind:value for kind,value in counts.items()})
                posed[state][side][layer]={"min_mm":round(minimum,5),**counts}
                if scope:
                    require(counts["hidden"]==0 and minimum>.025,
                            f"{side}/{state}/{layer}: gerçek optik katman kesiliyor ({minimum:.4f} mm).")
    for side in "LR":
        for gaze in (-.72,0.,.72):
            require(optical_count(blend.scene,side,1.,gaze)["optic"]==0,
                    "Yeni göz bebeği tam kapalı gerçek gözden dışarı çıktı.")
    return report,posed


def validate_portable(package,entry,expected,mutations=False):
    _,raw=checked_file(package,entry,"glb")
    doc,binary=chunks(raw)
    nodes=doc["nodes"]
    rig=next(node["extras"] for node in nodes if node.get("extras",{}).get("aura_story_id")==entry["id"])
    iris=[node for node in nodes if node.get("extras",{}).get("aura_portrait_part")=="iris" and
          node["extras"].get("aura_iris_detail")=="radial-pigment-1"]
    require(inspect_pupil_craft(doc,binary,nodes,rig,iris)==expected,"Taşınabilir bağımsız göz bebeği onayı değişti.")
    if not mutations:return
    lhs=next(node for node in nodes if node.get("extras",{}).get(TAG)==PROFILE)
    old_source=lhs["mesh"]
    for field,value in [("mesh",iris[0]["mesh"]),("skin",None)]:
        saved=lhs[field]
        lhs[field]=value
        try:
            inspect_pupil_craft(doc,binary,nodes,rig,iris)
        except ValueError:
            pass
        else:
            raise AssertionError(f"Taklit optik ağ {field} kabul edildi.")
        finally:
            lhs[field]=saved
    require(lhs["mesh"]==old_source,"Test optik dosyayı değiştirdi.")

    # Forge a locally plausible delta on a real fitted circumference point.
    # It remains finite, under the generic bounds, and has the right tags;
    # only the actual animated loss of ordered layers should reject this.
    mesh=doc["meshes"][old_source]
    prim=mesh["primitives"][0]
    accessor=prim["targets"][1]["POSITION"]
    target=doc["accessors"][accessor]
    require("sparse" not in target,"Hareket bozma deneyi gerçek yoğun bakış dizisini bekler.")
    view=doc["bufferViews"][target["bufferView"]]
    pts=list(vec3(doc,binary,prim["attributes"]["POSITION"],target["count"]))
    corner=pts.index(perimeter(pts)[0])
    offset=view.get("byteOffset",0)+target.get("byteOffset",0)+12*corner+8
    tampered=bytearray(binary)
    front=struct.unpack_from("<f",tampered,offset)[0]
    struct.pack_into("<f",tampered,offset,front-.002)
    try:
        inspect_pupil_craft(doc,bytes(tampered),nodes,rig,iris)
    except ValueError as error:
        require("kesti" in str(error),"Gerçek taşınabilir temas koruması açısal bozmayı yakalamadı.")
    else:
        raise AssertionError("Sonlu fakat optikleri birbirine sokan bakış hedefi kabul edildi.")



def run(packages):
    books=[manifest(path) for path in packages]
    require(len(books[0])==25 and all(book.keys()==books[0].keys() for book in books),"Aynı 25 özgün oyuncu gerekli.")
    summary=Counter()
    for role in sorted(books[0]):
        edits=role in SELECTED
        for before,after,scope in [(0,1,True),(2,3,edits)]:
            old=geometry_snapshot(packages[before],books[before][role],False)
            new=geometry_snapshot(packages[after],books[after][role],scope)
            changed=compare_sources(old,new,scope)
            validate_portable(packages[after],books[after][role],scope,mutations=role in FEATURED and scope)
            if before==0:summary["edited_points"]+=changed
            else:summary["edited" if scope else "held"]+=1
    print("AURA_PUPIL_SCOPE",dict(summary),flush=True)
    for role in FEATURED:
        more,poses=(pose_audit(packages[0],books[0][role],False))
        less,new_poses=(pose_audit(packages[1],books[1][role],True))
        require(all(more[layer+"_hidden"]>=250 and less[layer+"_hidden"]==0 for layer in ("pupil","iris")),
                "Gerçek stroma-pupil ve dış halka kesişmeleri düzelmedi.")
        print("AURA_PUPIL_DEPTH",role,json.dumps({"old":poses,"new":new_poses,"old_counts":more,"new_counts":less}),flush=True)


if __name__=="__main__":
    cli=argparse.ArgumentParser()
    cli.add_argument("packages",nargs=4,type=Path,help="before-full after-full before-selected after-selected")
    run(cli.parse_args(sys.argv[sys.argv.index("--")+1:]).packages)
