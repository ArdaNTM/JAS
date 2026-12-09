"""Exact old and revised local V7 diamond authoring and native branch acceptance."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

from verify_story_project_roundtrip import CORE, SCRIPTS, _sha
from verify_story_project_chain import inventory
from verify_story_revision_clue_correction import connector, receipt
from verify_story_role_scene_witness import run
from story_cast_project import encode


def before_plan(delivery):
    start, one, two, last=(1,"atolye"),(2,"atolye"),(2,"giris"),(1,"giris")

    def mark(where,name,x):
        return {"paket":where[0],"mekan":where[1],"ad":name,"x_cm":x,"derinlik_cm":190}

    links=[
        {"kimlik":"ilk-dal","cikis":mark(start,"Eski birinci çıkış",165),"varis":mark(one,"Eski birinci giriş",-165)},
        {"kimlik":"ikinci-dal","cikis":mark(start,"Eski ikinci çıkış",-165),"varis":mark(two,"Eski ikinci giriş",165)},
        {"kimlik":"ilk-donus","cikis":mark(one,"Eski birinci dönüş",165),"varis":mark(last,"Eski birinci birleşim",-165)},
        {"kimlik":"ikinci-donus","cikis":mark(two,"Eski ikinci dönüş",-165),"varis":mark(last,"Eski ikinci birleşim",165)},
    ]
    clues=[]
    for i,where in enumerate((start,one,two,last),1):
        clue={"ad":f"Eski lambanın {i}. izi","metin":f"Eski defterin {i}. işaretini yorumla.",
              "x_cm":0,"derinlik_cm":145,"karakter":None,"tur":"defter"}
        choice={"soru":f"Eski kaydın {i}. seçimi nedir?","secenekler":["Eski kırmızı","Eski mavi"],
                "sonuclar":["Eski kırmızı gözlem kaydı.","Eski mavi gözlem kaydı."],
                "hatirla":None if i==1 else {"paket":1,"mekan":"atolye",
                    "yanitlar":["Önceki kırmızı ayrımı hatırla.","Önceki mavi ayrımı hatırla."]}}
        clues.append({"paket":where[0],"mekan":where[1],"gozlemler":[clue],"karar":choice})
    return {"surum":7,"calisma_sha256":delivery,"oyuncu":{"paket":1,"kimlik":"rol-1","tasima":True},
            "baglantilar":links,"ipuclari":clues,
            "yol":{"secimler":["ilk-dal","ikinci-dal"],"donusler":["ilk-donus","ikinci-donus"]}}


def drive(godot,game,destination,tag,*arguments,env=None,required,script="res://verify.gd"):
    proc=subprocess.run([godot,"--headless","--path",str(game),"--script",script,*arguments],
                        stdout=subprocess.PIPE,stderr=subprocess.STDOUT,encoding="utf-8",env=env,timeout=85)
    log=proc.stdout
    (destination/(tag+".log")).write_text(log,encoding="utf-8")
    assert proc.returncode==0 and required in log and "SCRIPT ERROR:" not in log, log


def both(args,game,stamp,join):
    for branch in (0,1):
        door="p0002-atolye" if branch==0 else "p0002-giris"
        opts=["--","branch-two"] if branch else []
        drive(args.godot,game,args.cikti,f"{stamp}-dal-{branch}",*opts,
              required=f"AURA_STORY_DIAMOND_OK: {branch} · {door} -> {join}")


def prep(args):
    root=args.cikti
    root.mkdir(mode=0o700,exist_ok=False)
    snap=(inventory(args.onceki),inventory(args.sonraki))
    actual=before_plan(receipt(args.onceki))
    route=root/"onceki-ayrim.json"
    route.write_bytes(encode(actual))
    old_game=root/"onceki-oyun"
    run(connector(args.onceki,route,old_game,args.godot),root,"onceki-uret")
    both(args,old_game,"onceki","p0001-giris")
    assert (old_game/"gecit-onayli.json").read_bytes()==route.read_bytes()
    audit=root/"ayrim-etkisi.json"
    cmd=[sys.executable,"-B",str(SCRIPTS/"story_role_route_audit.py")]
    for stem,extension,flag,digest in [
        ("kaynak","txt","oyku","oyku-onayi"),("roller","json","rol-plani","rol-onayi"),
        ("kadro","json","onceki-plan","onceki-kaynak-onayi"),
        ("duzenlenen-kadro","json","sonraki-plan","sonraki-kaynak-onayi"),
    ]:
        path=args.tarayici/f"{stem}-390.{extension}"
        assert path.read_bytes()==path.with_name(path.name.replace("-390","-1280")).read_bytes()
        cmd.extend(["--"+flag,str(path),"--"+digest,_sha(path)])
    run([*cmd,"--onceki-studyo",str(args.onceki),"--onceki-teslim-onayi",receipt(args.onceki),
         "--sonraki-studyo",str(args.sonraki),"--sonraki-teslim-onayi",receipt(args.sonraki),
         "--rota",str(route),"--rota-onayi",_sha(route),"--cikti",str(audit)],root,"ayrim-rapor")
    doc=json.loads(audit.read_bytes())
    assert doc["rota_surumu"]==7 and [edge["kimlik"] for edge in doc["gecitler"]]==[
        "ilk-dal","ikinci-dal","ilk-donus","ikinci-donus"]
    assert doc["oyuncu"]["varista_yinelenir"] and len(doc["karar_dayanaklari"])==3
    assert snap==(inventory(args.onceki),inventory(args.sonraki))
    print("AURA_V7_DAL_AUDIT_OK:",_sha(audit),_sha(route),flush=True)


def check_saves(args,old,new):
    # Both projects deliberately use the same local game profile. Workspace
    # plus route digests, not separate temp HOME defaults, control authority.
    with TemporaryDirectory(prefix="yalniz-ayrim-profili-",dir=args.cikti) as temp:
        env={**os.environ,"HOME":temp,"XDG_DATA_HOME":temp+"/data","XDG_CONFIG_HOME":temp+"/config",
             "XDG_CACHE_HOME":temp+"/cache","APPDATA":temp+"/appdata","LOCALAPPDATA":temp+"/localappdata"}

        def files():
            return set(Path(temp).rglob("aura-paket-gecidi-*.save"))

        def call(game,tag,*flags,required):
            drive(args.godot,game,args.cikti,tag,"--",*flags,env=env,required=required)

        call(old,"onceki-ilk-dal-kaydet","diamond-save-branch",required="AURA_DIAMOND_SAVED_BRANCH: 0")
        old_path,=files()
        untouched=old_path.read_bytes()
        scope=str(CORE/"tests/verify_story_revision_diamond_scope_godot.gd")
        drive(args.godot,new,args.cikti,"yeni-bastan-ortak-ipucu","--","empty",env=env,script=scope,
              required="AURA_DIAMOND_FOREIGN_OK: empty")
        assert files()=={old_path} and old_path.read_bytes()==untouched
        for branch in (0,1):
            flags=["branch-two"] if branch else []
            call(new,f"yeni-kaydet-{branch}",*flags,"diamond-save-branch",required=f"AURA_DIAMOND_SAVED_BRANCH: {branch}")
            new_path,=files()-{old_path}
            valid=new_path.read_bytes()
            assert new_path.parent==old_path.parent and new_path!=old_path and valid!=untouched
            assert valid.endswith(f":{branch+1}:{branch}\n".encode())
            new_path.write_bytes(untouched)
            drive(args.godot,new,args.cikti,f"yanlis-eski-izin-{branch}","--","misfiled",env=env,script=scope,
                  required="AURA_DIAMOND_FOREIGN_OK: misfiled")
            assert old_path.read_bytes()==new_path.read_bytes()==untouched
            new_path.write_bytes(valid)
            call(new,f"guncel-dal-kaydi-{branch}",*flags,"diamond-resume-branch",required=f"AURA_DIAMOND_SAVED_JOIN: {branch}")
            call(new,f"guncel-birlesim-kaydi-{branch}",*flags,"diamond-resume-join",required=f"AURA_DIAMOND_RESUMED_JOIN: {branch}")
            assert new_path.read_bytes().endswith(f":3:{branch}1\n".encode())
            new_path.unlink()
        assert files()=={old_path} and old_path.read_bytes()==untouched


def finish(args):
    root=args.cikti
    root.mkdir(mode=0o700,exist_ok=False)
    snap=(inventory(args.onceki),inventory(args.sonraki))
    old_path=args.etki/"onceki-ayrim.json"
    old=json.loads(old_path.read_bytes())
    source=args.yeni/"duzeltilmis-ayrim-390.json"
    note_path=args.notlar/"ayrim-duzeltme-notu-390.json"
    partial=args.yeni/"yarim-ayrim-390.json"
    for path in (source,note_path,partial):
        assert path.read_bytes()==path.with_name(path.name.replace("-390","-1280")).read_bytes()
    note=json.loads(note_path.read_bytes())
    scratch=json.loads(partial.read_bytes())
    assert scratch["not_sha256"]==_sha(note_path)
    assert next(item for item in scratch["taslak_duraklar"] if item["dilim"]=="1:atolye")["secim_taslagi"]["iki_sonuc"]==""
    plan=json.loads(source.read_bytes())
    assert note["onceki_rota_sha256"]==_sha(old_path) and note["rapor_sha256"]==_sha(args.etki/"ayrim-etkisi.json")
    assert note["onceki_gecitler"]==old["baglantilar"] and note["onceki_duraklar"]==old["ipuclari"]
    assert plan["surum"]==7 and plan["calisma_sha256"]==receipt(args.sonraki)
    assert [item["ad"] for item in plan["ipuclari"][0]["gozlemler"]]==["Yeni ortak kayıt"]
    assert plan["ipuclari"][0]["karar"]["secenekler"]==["Tıkırtının izi","Mavi işaretin izi"]
    assert [[item["paket"],item["mekan"]] for item in plan["ipuclari"]]==[
        [1,"giris"],[2,"atolye"],[2,"giris"],[1,"atolye"]]
    for i,(studio,asset,approval) in enumerate([(args.sonraki,note_path,None),(args.sonraki,partial,None),(args.sonraki,old_path,None),
        (args.onceki,source,None),(args.sonraki,source,_sha(old_path))]):
        target=root/f"reddedildi-{i}"
        run(connector(studio,asset,target,args.godot,approval=approval),root,target.name,exit_code=1)
        assert not target.exists()
    revised=root/"duzeltilen-oyun"
    run(connector(args.sonraki,source,revised,args.godot),root,"duzeltilen-uret")
    both(args,revised,"duzeltilen","p0001-atolye")
    assert (revised/"gecit-onayli.json").read_bytes()==source.read_bytes()
    for path,value in inventory(revised).items():
        if path.startswith(("mekanlar/","karakterler/")):assert snap[1][path]==value
    check_saves(args,args.etki/"onceki-oyun",revised)
    assert snap==(inventory(args.onceki),inventory(args.sonraki))
    print("AURA_DAL_CORRECTION_OK:",_sha(source),len(snap[0]),len(snap[1]),flush=True)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("islem",choices=("hazirla","dogrula"))
    for name in ("onceki","sonraki","cikti"):
        parser.add_argument("--"+name,type=Path,required=True)
    for name in ("tarayici","notlar","yeni","etki"):
        parser.add_argument("--"+name,type=Path)
    parser.add_argument("--godot",default="godot")
    args=parser.parse_args()
    required=("tarayici",) if args.islem=="hazirla" else ("notlar","yeni","etki")
    if any(getattr(args,name) is None for name in required):parser.error("Gerekli yerel kanıt klasörleri eksik.")
    (prep if args.islem=="hazirla" else finish)(args)


if __name__=="__main__":
    main()
