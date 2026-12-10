"""Make a detached, data-only review for one exact approved Derin.

This is not a game importer or a production capability. No engine, shell,
script, source-project resource or provider is run here. The optional prepared
directory contains a first-party minimal project stub, the exact approved GLB,
and a canonical review document; the separate stock Godot reviewer is manual.
"""
from __future__ import annotations

import argparse
from dataclasses import dataclass
import json
from pathlib import Path
import struct
import tempfile

from build_story_game_assets_blender import parse_story, STORY_PLAN_BYTES
from story_actor_recipe_preflight import (
    ACTOR, ROLE, blender_blocks, browser_receipt, check_entries, digest, directory,
    encode, equal_hash, linked_scene, need, open_regular,
)
from story_cast_project import REVIEW_SOURCE_BYTES, _new_output, split
from story_godot_export import StoryExportError, decode, glb_contents
from story_project_receipt import MAX_RECEIPT, SCENE, verify_project_receipt

PROFILE="derin-ayrik-godot-inceleme-1"
STORY_SHA="8df5778b81de6b298b631b116277932e372ca2249e53ea01970f125d52e94d50"
RECEIPT_SHA="0c880dcef01e354553488ff33af48e031e71d29b6c9788d7b478be18e622bd28"
ASSETS={
    "karakter.blend":(54_247_824,"a319cbd2eed03ec3fde930f2ac643efa64cfde6ce12615c540915142211a0c74"),
    "karakter.glb":(30_608_212,"de34edb5b08198d08a13a3bc7e70078030cfc56618f779e4837524105bf23ccc"),
    "karakter.png":(823_763,"f573e335f23b0555af4f40c5e92e8ad3b7e100ad3104c25505f65d2107c3dbe4"),
}
RECEIPT_LEAF="aura-karakter-yerel-inceleme.json"
OVERLAY_LEAF="aura-tek-karakter-onizleme.json"
PROJECT=b'config_version=5\n\n[application]\nconfig/name="AURA: Tek karakterin ayri incelemesi"\n\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n'
POLICY_SHA=digest(encode({"profil":PROFILE,"karakter":ACTOR,"oyku":STORY_SHA,"teslim":RECEIPT_SHA,
                         "varliklar":ASSETS,"motor_projesi":digest(PROJECT),"uretim":False}))
PLAN_LIMIT=12_288


@dataclass(frozen=True)
class Review:
    data: dict
    glb: bytes


def fixed_file(path:Path,limit:int,known:str):
    stamp,_,raw=open_regular(path,limit,True)
    need(equal_hash(known,stamp["sha256"]),f"{path.name}: kesin yerel dosya izi eşleşmiyor.")
    return stamp,raw


def choose_art(path:Path,approved:str):
    root=directory(path)
    check_entries(root,{*ASSETS,RECEIPT_LEAF,"oyku.json"})
    need(equal_hash(RECEIPT_SHA,approved),
         "Bu yalıtılmış görünüm yalnız ayrıca incelenmiş kesin Derin teslimini açar.")
    _,receipt=fixed_file(root/RECEIPT_LEAF,8192,approved)
    _,story=fixed_file(root/"oyku.json",STORY_PLAN_BYTES,STORY_SHA)
    source=parse_story(story)
    need(len(source["characters"])==1 and source["characters"][0]["id"]==ACTOR,
         "Sanat teslimi seçilen tek Derin kaynağı değil.")
    checked={}
    retained=None
    evidence=None
    for name in ("karakter.blend","karakter.glb"):
        size,approved_asset=ASSETS[name]
        stamp,raw=fixed_file(root/name,size,approved_asset)
        need(stamp["bayt"]==size,"Onaylı sanat dosyasının kesin boyutu değişti.")
        checked[name]=stamp
        if name.endswith(".blend"):
            blender_blocks(raw)
        else:
            doc=glb_contents(raw)
            bin_start=28+struct.unpack_from("<I",raw,12)[0]
            evidence=linked_scene(doc,memoryview(raw)[bin_start:])
            need(not doc.get("animations"),"Bu inceleme animasyon klibi taşımaz.")
            skin=next((m for m in doc["materials"] if m.get("name")==ROLE+".body"),None)
            need(skin is not None and skin.get("alphaMode","OPAQUE")=="OPAQUE",
                 "Kesin onaylı opak ana ten malzemesi korunmadı.")
            retained=raw
    png=root/"karakter.png"
    projected=browser_receipt({"karakter":ACTOR,"oyku_sha256":STORY_SHA,"ciktilar":checked},png,ASSETS[png.name][1])
    need(projected["dosyalar"]["goruntu"]["bayt"]==ASSETS[png.name][0] and
         encode(decode(receipt))==encode(projected),"Tarayıcıdaki tek karakter bildirimi gerçek dosyalara ait değil.")
    check_entries(root,{*ASSETS,RECEIPT_LEAF,"oyku.json"})
    return source,retained,evidence


def named(rows:object,identity:str,key:str):
    need(type(rows) is list and all(type(row) is dict for row in rows),"Seçili proje tablosu geçersiz.")
    matches=[row for row in rows if row.get(key)==identity]
    need(len(matches)==1,"Proje kaynağında veya teslimde seçilen özgün öğe tek değil.")
    return matches[0]


def validate_target(project_file:Path,studio:Path,approved:str,scene:str,source:dict):
    need(type(scene) is str and SCENE.fullmatch(scene),"Var olan tam Godot mekân dilimini seç.")
    studio=directory(studio)
    receipt=verify_project_receipt(studio,approved)
    _,project=fixed_file(project_file,REVIEW_SOURCE_BYTES,receipt["proje_sha256"])
    review=split(project)
    need(equal_hash(receipt["dizin_sha256"],digest(review.index_raw)),
         "Proje kadro dizini mevcut Godot teslimiyle eşleşmiyor.")
    selected=source["characters"][0]
    room=selected["location"]
    owners=[batch for batch in review.batches if any(row["id"]==ACTOR for row in batch.document["characters"])]
    need(len(owners)==1,"Proje kadrosunda tam bir özgün Derin kaydı gerekli.")
    owner=owners[0]
    projected=owner.document
    expected_person=named(projected["characters"],ACTOR,"id")
    expected_location=named(projected["locations"],room,"id")
    need(encode(expected_person)==encode(selected)
         and encode(expected_location)==encode(source["locations"][0])
         and projected["title"]==source["title"] and projected["premise"]==source["premise"],
         "Sanat öyküsünün özgün karakteri ve mekânı bu proje kapsamına ait değil.")
    metadata_entry=receipt["dosyalar"]["aura-story.json"]
    stamp,meta_raw=fixed_file(studio/"aura-story.json",MAX_RECEIPT,metadata_entry["sha256"])
    need(stamp==metadata_entry,"Godot bildirim boyutu değişti.")
    meta=decode(meta_raw)
    actor_row=named(meta["characters"],ACTOR,"id")
    slot=named(meta["locations"],scene,"scene_id")
    need(actor_row.get("location")==room and actor_row.get("name")==selected["name"]
         and slot.get("id")==room and slot.get("project_package")==owner.ordinal
         and scene==f"p{owner.ordinal:04d}-{room}" and type(slot.get("cast")) is list
         and slot["cast"].count(ACTOR)==1,
         "Seçilen mekân diliminde bu tek karakterin inceleme yeri yok.")
    files=receipt["dosyalar"]
    return {"proje_sha256":receipt["proje_sha256"],"teslim_sha256":approved,
            "sahne_kimligi":scene,"mekan_kimligi":room,"proje_paketi":owner.ordinal,
            "var_olan_karakter":files[f"karakterler/{ACTOR}.tscn"],
            "var_olan_sahne":files[f"mekanlar/{scene}.tscn"]}


def build(story_art,review_pin,project,studio,studio_pin,actor,scene):
    need(actor==ACTOR,"Bu pilot yalnız onaylı tek Derin karakterini inceler.")
    root,checked=directory(story_art),directory(studio)
    need(root!=checked and root not in checked.parents and checked not in root.parents,
         "Sanat paketi ve orijinal proje ayrı olmalı.")
    project=project.absolute()
    need(root not in project.parents,"Proje kaynak dosyası ayrı seçilmeli.")
    source,glb,evidence=choose_art(root,review_pin)
    initialized=validate_target(project,checked,studio_pin,scene,source)
    doc={"surum":1,"profil":PROFILE,"politika_sha256":POLICY_SHA,"karakter":ACTOR,
         "oyku_sha256":STORY_SHA,"sanat_teslim_sha256":review_pin,"hedef_baglami":initialized,
         "glb":{"dosya":"karakter.glb","bayt":ASSETS["karakter.glb"][0],"sha256":ASSETS["karakter.glb"][1]},
         "inceleme":{"kemik_sayisi":evidence["kemik_sayisi"],"ag_sayisi":evidence["ag_sayisi"],
                     "mimikler":evidence["mimikler"],"animasyon_klipleri":[]},
         "orijinal_proje_degistirilir":False,"uretim_yetkisi":False}
    return Review(doc,glb)


def approve(candidate:Review,plan:Path,stamp:str):
    _,raw=fixed_file(plan,PLAN_LIMIT,stamp)
    need(raw==encode(candidate.data),
         "Öykü, politika, sanat teslimi, hedef dilim veya proje izleri değişti; eski onay kullanılamaz.")


def verify_prepared(candidate:Review,folder:Path):
    root=directory(folder)
    check_entries(root,{OVERLAY_LEAF,"karakter.glb","project.godot"})
    expected=encode(candidate.data)
    _,stored=fixed_file(root/OVERLAY_LEAF,PLAN_LIMIT,digest(expected))
    _,project=fixed_file(root/"project.godot",1024,digest(PROJECT))
    required=(candidate.data["glb"]["bayt"],candidate.data["glb"]["sha256"])
    selected,_=fixed_file(root/"karakter.glb",required[0],required[1])
    need(stored==expected and project==PROJECT and selected["bayt"]==required[0],
         "Ayrık önizleme projesi onaylı dosyalarla eşleşmiyor.")


def prepare(candidate:Review,target:Path,forbidden):
    allowed_size,allowed_sha=ASSETS["karakter.glb"]
    need(len(candidate.glb)==allowed_size and equal_hash(allowed_sha,digest(candidate.glb))
         and candidate.data.get("profil")==PROFILE and candidate.data.get("politika_sha256")==POLICY_SHA
         and candidate.data.get("uretim_yetkisi") is False,
         "Ayrık paket yalnız kesin doğrulanmış tek karakter verisi içerebilir.")
    target=target.absolute()
    parent=directory(target.parent)
    initial=parent.stat()
    identity=(initial.st_dev,initial.st_ino)
    for guard in forbidden:
        path=guard.absolute()
        need(path not in target.parents and target!=path and target not in path.parents,
             "Önizleme kaynak, proje veya teslim üstüne yazılamaz.")
    need(not target.exists() and not target.is_symlink(),
         "Önizleme yeni bir klasöre yazılmalı; üzerine yazılmaz.")
    with tempfile.TemporaryDirectory(prefix=".aura-ayrik-inceleme-",dir=parent) as work:
        staging=Path(work)/"inceleme"
        staging.mkdir(mode=0o700)
        for label,raw in ((OVERLAY_LEAF,encode(candidate.data)),("karakter.glb",candidate.glb),("project.godot",PROJECT)):
            with (staging/label).open("xb") as stream:
                stream.write(raw)
        verify_prepared(candidate,staging)
        observed=directory(parent).stat()
        need((observed.st_dev,observed.st_ino)==identity,"Önizleme çıktı klasörü değişti.")
        _new_output(staging,target)


def main():
    parser=argparse.ArgumentParser(description="Tek onaylı Derin modelini ayrı ve etkisiz Godot incelemesine hazırla.")
    modes=parser.add_subparsers(dest="action",required=True)
    for mode in ("goster","dogrula","hazirla"):
        opts=modes.add_parser(mode)
        for flag in ("sanat","proje","godot-teslimi"):
            opts.add_argument("--"+flag,type=Path,required=True)
        for flag in ("sanat-onayi","teslim-onayi","karakter","sahne"):
            opts.add_argument("--"+flag,required=True)
        if mode!="goster":
            opts.add_argument("--plan",type=Path,required=True)
            opts.add_argument("--onay",required=True)
        if mode=="hazirla":opts.add_argument("--cikti",type=Path,required=True)
        if mode=="dogrula":opts.add_argument("--ayrik",type=Path)
    args=parser.parse_args()
    try:
        # A supplied noncurrent receipt is refused before expensive checks.
        if args.action!="goster":fixed_file(args.plan,PLAN_LIMIT,args.onay)
        candidate=build(args.sanat,args.sanat_onayi,args.proje,args.godot_teslimi,args.teslim_onayi,args.karakter,args.sahne)
        if args.action!="goster":approve(candidate,args.plan,args.onay)
        if args.action=="dogrula" and args.ayrik is not None:
            verify_prepared(candidate,args.ayrik)
        if args.action=="hazirla":
            prepare(candidate,args.cikti,(args.sanat,args.godot_teslimi,args.proje,args.plan))
        print(encode(candidate.data).decode(),end="")
    except (OSError,ValueError,TypeError,KeyError,IndexError,RecursionError,struct.error,StoryExportError) as error:
        parser.exit(1,f"Yalıtılmış tek karakter incelemesi tamamlanmadı: {error}\n")


if __name__=="__main__":
    main()
