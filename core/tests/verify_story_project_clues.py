"""Approved local V3 story connectors; actual packed scenes and exact source."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from verify_story_project_chain import build_workspace, inventory, make_chain
from verify_story_project_roundtrip import CORE, SCRIPTS, _local, _sha
from story_cast_project import encode
from story_project_receipt import RECEIPT_NAME


def clue_plan(workspace: Path, reverse=False) -> dict:
    route=make_chain(workspace)
    route["surum"]=3
    if reverse:
        route["oyuncu"]={"paket":3,"kimlik":"kisi-22","tasima":True}
        route["baglantilar"]=[{"kimlik":f"ters-yon-{i}",
            "cikis":{**part["varis"],"ad":f"Geri yol {i} çıkışı"},
            "varis":{**part["cikis"],"ad":f"Geri yol {i} varışı"}}
            for i,part in enumerate(reversed(route["baglantilar"]),1)]
    refs=[route["baglantilar"][0]["cikis"],*(e["varis"] for e in route["baglantilar"])]
    stations=[("İlk ölçüm","İşaretli üç çizgiyi bakım defterine yaz."),
              ("İkinci ölçüm","İkinci atölyedeki çizimleri, avludan gelen ölçüyle karşılaştır."),
              ("Son kayıt","Gün doğmadan gözlemdeki son üç çizgiyi güvenli yere not et.")]
    residents=("kisi-25",None,"kisi-4") if reverse else ("kisi-4","kisi-13",None)
    route["ipuclari"]=[{"paket":part["paket"],"mekan":part["mekan"],"ad":title,
                       "metin":clue,"x_cm":0,"derinlik_cm":145,"karakter":resident}
                      for part,(title,clue),resident in zip(refs,stations,residents,strict=True)]
    return route


def verify(workspace: Path, output: Path, godot: str, selected: Path|None=None) -> None:
    initial=inventory(workspace)
    source_sha=_sha(workspace/RECEIPT_NAME)
    command=[sys.executable,"-B",str(SCRIPTS/"story_project_connector.py"),"uret",
             "--calisma",str(workspace),"--teslim-onayi",source_sha,"--godot",godot]
    paths={}
    staged={}
    for variant,reverse in (("asıl",False),("dönüş",True)):
        authored=clue_plan(workspace,reverse)
        raw=encode(authored)
        source=output/(variant+".json")
        if selected is not None and not reverse:
            source=selected
            raw=source.read_bytes()
            assert json.loads(raw)["calisma_sha256"]==source_sha
        else:
            source.write_bytes(raw)
        exported=output/variant
        paths[variant]=exported
        _local([*command,"--plan",str(source),"--onay",_sha(source),"--cikti",str(exported)],output,100)
        assert (exported/"gecit-onayli.json").read_bytes()==raw
        staged[variant]=inventory(exported)
        for key,digest in staged[variant].items():
            if key.startswith(("karakterler/","mekanlar/")):assert initial[key]==digest
        _local([godot,"--headless","--path",str(exported),"--script","res://verify.gd"],output,75)
    wrong=output/"yanlış-iz"
    bad=subprocess.run([*command,"--plan",str(source),"--onay","0"*64,"--cikti",str(wrong)],
                       capture_output=True,encoding="utf-8",timeout=30)
    assert bad.returncode==1 and "onay izi dosyayla eşleşmiyor" in bad.stderr and not wrong.exists()
    with tempfile.TemporaryDirectory(prefix="yalniz-deneme-profili-",dir=output) as temp:
        env={**os.environ,"HOME":temp,"XDG_DATA_HOME":temp+"/data","XDG_CONFIG_HOME":temp+"/config",
             "XDG_CACHE_HOME":temp+"/cache","APPDATA":temp+"/appdata","LOCALAPPDATA":temp+"/localappdata"}
        for mode in ("save","resume"):
            result=subprocess.run([godot,"--headless","--path",str(paths["asıl"]),"--script",
                str(CORE/"tests/verify_story_project_clue_checkpoint_godot.gd"),"--",mode],
                stdout=subprocess.PIPE,stderr=subprocess.STDOUT,env=env,encoding="utf-8",timeout=75)
            (output/(mode+".log")).write_text(result.stdout,encoding="utf-8")
            assert (result.returncode==0 and "SCRIPT ERROR:" not in result.stdout
                    and f"AURA_PROJECT_STORY_RESUME_OK: {mode}" in result.stdout),result.stdout
        assert not any(file.suffix in (".save",".part") for file in Path(temp).rglob("*") if file.is_file())
        altered=output/"deneme-değişen"
        shutil.copytree(paths["asıl"],altered,ignore=shutil.ignore_patterns(".godot"))
        item=altered/"gecit-inceleme.json"
        dataset=json.loads(item.read_bytes())
        dataset["ipuclari"][-1]["metin"]="Onaylanmadan değiştirilmiş açık metin."
        item.write_bytes(encode(dataset))
        denied=subprocess.run([godot,"--headless","--path",str(altered),"--script","res://verify.gd"],
                              capture_output=True,encoding="utf-8",timeout=45,env=env)
        assert denied.returncode==3 and "Somut onaylı oda" in denied.stderr,denied.stdout+denied.stderr
    assert inventory(workspace)==initial
    assert {variant:inventory(folder) for variant,folder in paths.items()}==staged
    print("AURA_PROJECT_STORY_ACCEPTANCE_OK:",source_sha,
          len(initial),"unchanged workspace files with two actors and directions, blocked clue bypass, "
          "exact approval and midpoint-resume replay.")


def main() -> None:
    cli=argparse.ArgumentParser()
    cli.add_argument("--cikti",type=Path,required=True)
    cli.add_argument("--calisma",type=Path)
    cli.add_argument("--plan",type=Path,help="Aynı örneğin tarayıcıdan seçilen kesin baytları.")
    cli.add_argument("--godot",default="godot")
    args=cli.parse_args()
    args.cikti.mkdir(mode=0o700,exist_ok=False)
    if args.calisma is None:
        fresh=args.cikti/"test-oykusu"
        fresh.mkdir(mode=0o700)
        build_workspace(fresh)
        args.calisma=fresh/"studio"
    verify(args.calisma.absolute(),args.cikti.absolute(),args.godot,args.plan)


if __name__=="__main__":
    main()
