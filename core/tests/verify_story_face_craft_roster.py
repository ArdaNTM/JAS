"""Use the exact two real Browser V3 receipts through Blender and Godot."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import tempfile

CORE=Path(__file__).resolve().parents[1]
SCRIPTS=CORE/"scripts"
sys.path.insert(0,str(SCRIPTS))
from story_godot_export import read_package
from story_portrait_plan import MAX_BYTES as PORTRAIT_BYTES, parse_portraits
from story_portrait_options import MAX_BYTES as OPTIONS_BYTES, read_portrait_options

EXPECTED=("kisi-1","kisi-11","kisi-25")
APPROVED_OPTIONS="portre-yuz-secimleri-onayli.json"
APPROVED_PORTRAIT="portre-yuz-kaynagi-onayli.json"


def sha(raw:bytes)->str:
    return hashlib.sha256(raw).hexdigest()


def read(path:Path,max_bytes:int)->bytes:
    if not stat.S_ISREG(path.lstat().st_mode):
        raise ValueError(f"{path.name}: normal yerel dosya gerekli.")
    with path.open("rb") as stream:
        raw=stream.read(max_bytes+1)
    if not 0<len(raw)<=max_bytes:
        raise ValueError(f"{path.name}: dosya boyutu doğrulama sınırı dışında.")
    return raw


def paired(evidence:Path,label:str,limit:int)->bytes:
    mobile=read(evidence/f"{label}-390.json",limit)
    large=read(evidence/f"{label}-1280.json",limit)
    if mobile!=large:
        raise ValueError("Dar ve geniş ekrandaki onay kayıtları aynı değil.")
    return mobile


def command(args:list[str],capture:Path,guard:str,*,negative:bool=False):
    with tempfile.TemporaryDirectory(prefix="yerel-deneme-",dir=capture.parent) as temp:
        env={**os.environ,"XDG_DATA_HOME":temp+"/data","XDG_CONFIG_HOME":temp+"/config",
             "XDG_CACHE_HOME":temp+"/cache","PYTHONIOENCODING":"utf-8"}
        for key in ("XDG_DATA_HOME","XDG_CONFIG_HOME","XDG_CACHE_HOME"):
            Path(env[key]).mkdir()
        with capture.open("xb") as log:
            result=subprocess.run(args,timeout=420,stdout=log,stderr=subprocess.STDOUT,
                                  stdin=subprocess.DEVNULL,env=env)
    raw=read(capture,10_000_000)
    if bool(result.returncode)!=negative or guard.encode() not in raw or b"SCRIPT ERROR:" in raw:
        raise RuntimeError(f"{capture.name}: yerel denetim beklenmeyen sonuç verdi ({result.returncode}).")


def portable_snapshot(project:Path)->dict[str,str]:
    observed={}
    for path in project.rglob("*"):
        if not path.is_file() or ".godot" in path.relative_to(project).parts:continue
        if path.is_symlink() or len(observed)>=80:
            raise ValueError("Bağımsız proje dosyaları yerel ve sınırlı olmalı.")
        observed[path.relative_to(project).as_posix()]=sha(read(path,24_000_000))
    return observed


def verify(evidence:Path,target:Path,blender:str,godot:str,*,full:bool=False)->dict:
    if target.exists() or target.is_symlink() or target.resolve().is_relative_to(evidence.resolve()):
        raise ValueError("Yerel deneme çıktısı seçilen kaynak dizininden ayrı ve yeni olmalı.")
    story=paired(evidence,"story",32_768)
    portrait=paired(evidence,"portrait",PORTRAIT_BYTES)
    options=paired(evidence,"all-options" if full else "options",OPTIONS_BYTES)
    chosen=json.loads(story)["characters"]
    assert len(chosen)==25
    plan=parse_portraits(portrait,chosen)
    assert [r["karakter"] for r in plan["portreler"]]==[r["id"] for r in chosen]
    selected=tuple(r["id"] for r in chosen) if full else EXPECTED
    assert tuple(json.loads(options)["yuz_isciligi"])==selected
    target.mkdir()
    story_file,portrait_file,options_file=[target/f"{name}.json" for name in ("oyku","portre","secenek")]
    for path,raw in ((story_file,story),(portrait_file,portrait),(options_file,options)):
        path.write_bytes(raw)
    parsed,_=read_portrait_options(options_file,plan,story_sha=sha(story),portrait_sha=sha(portrait),approved_sha=sha(options))
    assert tuple(parsed["yuz_isciligi"])==selected and tuple(parsed["yatay_bakis"])==("kisi-25",)
    calls=[sys.executable,"-B",str(SCRIPTS/"story_narrative_review.py")]
    common=["--plan",str(story_file),"--portre-plani",str(portrait_file),"--portre-secenekleri",str(options_file)]
    command([*calls,"goster",*common],target/"01-incele.log",sha(options))
    package=target/"blender"
    render=[*calls,"uret",*common,"--onay",sha(story),"--portre-onayi",sha(portrait),"--blender",blender]
    wrong=target/"reddedilen"
    command([*render,"--portre-secenek-onayi","0"*64,"--cikti",str(wrong)],
            target/"02-yanlis-iz.log","onay izi dosyayla eşleşmiyor",negative=True)
    if wrong.exists():
        raise AssertionError("Yanlış onay Blender paketi oluşturmamalı.")
    command([*render,"--portre-secenek-onayi",sha(options),"--cikti",str(package)],
            target/"03-blender.log","Onaylı 3B öykü paketi hazır.")
    source_manifest=read(package/"manifest.json",64_000)
    model=json.loads(source_manifest)
    cooked={row["id"]:row for row in model["characters"]}
    if list(cooked)!=[row["id"] for row in chosen]:
        raise AssertionError("Üretilen gerçek pakette karakter kaybı veya sıra değişikliği var.")
    stamp={"surum":3,"secenek_sha256":sha(options),"portre_sha256":sha(portrait),"yuz_isciligi":list(selected)}
    if model.get("local_face_craft_review")!=stamp:
        raise AssertionError("Üretim bildirimi seçilen üç kişiyi tam ve sıralı kaydetmedi.")
    if read(package/APPROVED_OPTIONS,OPTIONS_BYTES)!=options or read(package/APPROVED_PORTRAIT,PORTRAIT_BYTES)!=portrait:
        raise AssertionError("Tam onaylı ham kaynaklar paket içinde korunmadı.")
    result,_=read_package(package)
    actual={row["id"]:row for row in result["characters"]}
    for item in plan["portreler"]:
        role=item["karakter"]
        if cooked[role]["local_portrait_plan"]!={"sha256":sha(portrait),"plan":item}:
            raise AssertionError(f"{role}: 25 kişilik portre tarifinden ayrıldı.")
        if bool(actual[role].get("face_craft"))!=(role in selected) or bool(actual[role].get("eye_gaze"))!=(role=="kisi-25"):
            raise AssertionError(f"{role}: seçilen gerçek yüz veya bakış ayrıntısı bağımsız GLB ile eşleşmedi.")
    godot_project=target/"godot"
    command([sys.executable,"-B",str(SCRIPTS/"story_godot_export.py"),
             "--paket",str(package),"--cikti",str(godot_project),"--godot",godot],
            target/"04-godot-aktar.log","Düzenlenebilir Godot projesi doğrulandı")
    before=portable_snapshot(godot_project)
    if (godot_project/"incoming").exists():
        raise AssertionError("Doğrulama bağımsız, kaynak GLB olmayan sahneleri açmalı.")
    moved=target/"bagimsiz"
    godot_project.rename(moved)
    examine=[godot,"--headless","--path",str(moved),"--script",str(CORE/"tests/verify_story_face_craft_roster.gd")]
    if full:examine.extend(("--","--tum-roller"))
    command(examine,target/"05-godot-kadro.log","AURA_FACE_CRAFT_ROSTER_OK:")
    if portable_snapshot(moved)!=before or read(package/"manifest.json",64_000)!=source_manifest:
        raise AssertionError("Portre denetimi onaylı kaynaklara yazmış.")
    fitted=[identity for identity,role in actual.items() if role.get("hair_attachment",{}).get("durum")=="uygulandi"]
    held=[identity for identity,role in actual.items() if role.get("hair_attachment",{}).get("durum")=="kaynak-korundu"]
    if fitted or held:
        assert set(fitted).isdisjoint(held) and set(fitted+held)==set(selected)
    return {"karakterler":len(actual),"yuz_isciligi":list(selected),"orijinal_kalan":len(actual)-len(selected),
            "sac_uygulandi":fitted,"sac_bicimi_korundu":held,
            "secenek_sha256":sha(options),"portre_sha256":sha(portrait),"blender_bildirimi_sha256":sha(source_manifest),
            "godot_dosyalari":len(before),"sinir":"Başsız yerel Godot; fiziksel piksel/kullanıcı kabulü değil."}


def main():
    parser=argparse.ArgumentParser(description="Tarayıcıdaki üç ayrı onaylı yüzü gerçek yerel Blender/Godot ile denetle.")
    parser.add_argument("--tarayici",type=Path,required=True)
    parser.add_argument("--cikti",type=Path,required=True)
    parser.add_argument("--blender",default="blender")
    parser.add_argument("--godot",default="godot")
    parser.add_argument("--tum-roller",action="store_true",help="Tarayıcıda açıkça seçilen 25 kişilik ek kanıtı kullan.")
    args=parser.parse_args()
    blender,godot=shutil.which(args.blender),shutil.which(args.godot)
    if not blender or not godot:
        parser.exit(2,"Önce mevcut yerel Blender/Godot çalıştırıcılarını seç.\n")
    try:
        result=verify(args.tarayici.absolute(),args.cikti.absolute(),blender,godot,full=args.tum_roller)
    except (ValueError,TypeError,KeyError,OSError,RuntimeError,AssertionError,subprocess.SubprocessError) as error:
        parser.exit(2,f"{error}\n")
    print("AURA_FACE_CRAFT_BATCH_NATIVE_OK:",json.dumps(result,ensure_ascii=False))


if __name__=="__main__":
    main()
