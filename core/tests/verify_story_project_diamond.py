"""Reproduce the exact approved four-scene, two-path native story route."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from verify_story_project_chain import build_workspace, inventory
from verify_story_project_roundtrip import SCRIPTS, _local, _sha
from story_cast_project import encode
from story_project_receipt import RECEIPT_NAME


def story_diamond(workspace: Path) -> dict:
    start, east, west, join=(1,"oda-1"),(2,"oda-4"),(2,"oda-5"),(3,"oda-7")
    def point(room,title,x):
        return {"paket":room[0],"mekan":room[1],"ad":title,"x_cm":x,"derinlik_cm":190}
    def edge(key,a,b):
        return {"kimlik":key,"cikis":a,"varis":b}
    links=[
        edge("ilk-dal",point(start,"Doğu çıkışı",165),point(east,"Doğu varışı",-165)),
        edge("ikinci-dal",point(start,"Batı çıkışı",-165),point(west,"Batı varışı",165)),
        edge("ilk-birlesim",point(east,"Doğu dönüşü",165),point(join,"Doğu birleşimi",-165)),
        edge("ikinci-birlesim",point(west,"Batı dönüşü",-165),point(join,"Batı birleşimi",165)),
    ]
    clues=[]
    for i,(room,title,style) in enumerate(((start,"İlk defter","defter"),(east,"Doğu numunesi","numune"),
                                          (west,"Batı merceği","mercek"),(join,"Ortak kayıt defteri","defter"))):
        clues.append({"paket":room[0],"mekan":room[1],"gozlemler":[{"ad":title,
            "metin":title+" çalışma kaydını doğrular.","x_cm":0,"derinlik_cm":145,"karakter":None,"tur":style}],
            "karar":{"soru":title+" hangi yolu destekliyor?","secenekler":["İlk seçenek","İkinci seçenek"],
                "sonuclar":[title+" ilk seçimi destekledi.",title+" ikinci seçimi destekledi."],
                "hatirla":None if i==0 else {"paket":1,"mekan":"oda-1",
                    "yanitlar":["Doğu seçimini hatırladın.","Batı seçimini hatırladın."]}}})
    return {"surum":7,"calisma_sha256":_sha(workspace/RECEIPT_NAME),
            "oyuncu":{"paket":1,"kimlik":"kisi-1","tasima":True},"baglantilar":links,"ipuclari":clues,
            "yol":{"secimler":["ilk-dal","ikinci-dal"],"donusler":["ilk-birlesim","ikinci-birlesim"]}}


def verify(workspace: Path, output: Path, godot: str, selected: Path|None=None) -> None:
    initial=inventory(workspace)
    source_sha=_sha(workspace/RECEIPT_NAME)
    exported=output/"oyun"
    source=selected or output/"ayrım.json"
    if selected is None:source.write_bytes(encode(story_diamond(workspace)))
    _local([sys.executable,"-B",str(SCRIPTS/"story_project_connector.py"),"uret","--calisma",str(workspace),
            "--teslim-onayi",source_sha,"--godot",godot,"--plan",str(source),"--onay",_sha(source),
            "--cikti",str(exported)],output,100)
    assert (exported/"gecit-onayli.json").read_bytes()==source.read_bytes()
    staged=inventory(exported)
    for key,digest in staged.items():
        if key.startswith(("karakterler/","mekanlar/")):assert initial[key]==digest
    with tempfile.TemporaryDirectory(prefix="yalniz-deneme-profili-",dir=output) as temp:
        env={**os.environ,"HOME":temp,"XDG_DATA_HOME":temp+"/data","XDG_CONFIG_HOME":temp+"/config",
             "XDG_CACHE_HOME":temp+"/cache","APPDATA":temp+"/appdata","LOCALAPPDATA":temp+"/localappdata"}

        def run(folder,args,tag,code,proof):
            result=subprocess.run([godot,"--headless","--path",str(folder),"--script","res://verify.gd",*args],
                                  env=env,capture_output=True,encoding="utf-8",timeout=75)
            prose=result.stdout+result.stderr
            (output/(tag+".log")).write_text(prose,encoding="utf-8")
            assert result.returncode==code and proof in prose and "SCRIPT ERROR:" not in prose,prose

        run(exported,[],"ilk-dal",0,"AURA_STORY_DIAMOND_OK: 0 · p0002-oda-4 -> p0003-oda-7")
        run(exported,["--","branch-two"],"ikinci-dal",0,"AURA_STORY_DIAMOND_OK: 1 · p0002-oda-5 -> p0003-oda-7")
        assert not any(file.suffix==".save" for file in Path(temp).rglob("*") if file.is_file())
        for name,edit in (
            ("ayrım",lambda data:data["yol"]["secimler"].reverse()),
            ("varış",lambda data:data["baglantilar"][3]["varis"]["origin"].__setitem__(0,0.0)),
            ("iz",lambda data:data["ipuclari"][3]["karar"]["hatirla"].update(onceki=1)),
        ):
            altered=output/("ret-"+name)
            shutil.copytree(exported,altered,ignore=shutil.ignore_patterns(".godot"))
            item=altered/"gecit-inceleme.json"
            dataset=json.loads(item.read_bytes())
            edit(dataset)
            item.write_bytes(encode(dataset))
            run(altered,[],"ret-"+name,3,"Somut onaylı oda")
    assert inventory(workspace)==initial and inventory(exported)==staged
    print("AURA_DIAMOND_ACCEPTANCE_OK:",_sha(source),source_sha,
          len(initial),"unchanged workspace files,",len(staged),"unchanged portable files.")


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
