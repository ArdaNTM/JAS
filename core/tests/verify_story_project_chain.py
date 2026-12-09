"""Reproduce the 30-person three-batch native passage acceptance, offline."""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import json
import os
import shutil
import subprocess
import sys
import tempfile

from test_story_cast_project import encode, project
from verify_story_project_roundtrip import SCRIPTS, _local, _sha
from story_cast_project import split
from story_project_receipt import RECEIPT_NAME


def build_workspace(folder: Path) -> None:
    raw=project(30,room_count=9)
    for i,actor in enumerate(raw["characters"]):
        actor["location"]="oda-"+str(1+3*(i//10)+(i%3))
    source=folder/"story.json"
    source.write_bytes(encode(raw))
    plans=folder/"plans"
    python=[sys.executable,"-B"]
    _local([*python,str(SCRIPTS/"story_cast_project.py"),"paketle","--plan",str(source),
            "--onay",_sha(source),"--cikti",str(plans)],folder,20)
    index=split(source.read_bytes()).index
    assert [r["karakter_sayisi"] for r in index["paketler"]]==[10,10,10]

    def bake(row):
        out=folder/("meshes-"+str(row["sira"]))
        _local([*python,str(SCRIPTS/"story_narrative_review.py"),"uret","--plan",str(plans/row["dosya"]),
                "--onay",row["sha256"],"--cikti",str(out)],folder,240)
        for identity in (actor["id"] for actor in json.loads((plans/row["dosya"]).read_bytes())["characters"]):
            assert (out/f"karakter-{identity}.blend").stat().st_size>10000
            with (out/f"karakter-{identity}.glb").open("rb") as stream:
                assert stream.read(4)==b"glTF"
        return f'{row["sira"]}:{_sha(out/"manifest.json")}={out}'

    with ThreadPoolExecutor(max_workers=2) as pool:
        receipts=list(pool.map(bake,index["paketler"]))
    cmd=[*python,str(SCRIPTS/"story_project_godot.py"),"--plan",str(source),"--onay",_sha(source),
         "--dizin",str(plans),"--cikti",str(folder/"studio")]
    for item in receipts:
        cmd.extend(["--paket",item])
    _local(cmd,folder,210)


def make_chain(workspace: Path) -> dict:
    receipt=_sha(workspace/RECEIPT_NAME)
    def point(batch,room,label,x,z):
        return {"paket":batch,"mekan":room,"ad":label,"x_cm":x,"derinlik_cm":z}
    return {"surum":2,"calisma_sha256":receipt,"oyuncu":{"paket":1,"kimlik":"kisi-1","tasima":True},
            "baglantilar":[{"kimlik":"ilk-oda-gecidi",
                "cikis":point(1,"oda-1","Avludan çıkış",165,190),
                "varis":point(2,"oda-4","İkinci avluya giriş",-165,188)},
               {"kimlik":"son-oda-gecidi",
                "cikis":point(2,"oda-4","İkinci avludan çıkış",171,191),
                "varis":point(3,"oda-7","Üçüncü avluya giriş",-171,186)}]}


def inventory(root: Path) -> dict:
    return {p.relative_to(root).as_posix():_sha(p) for p in root.rglob("*")
            if p.is_file() and ".godot" not in p.relative_to(root).parts}


def check_chain(folder: Path, source: Path | None=None) -> None:
    workspace=folder/"studio"
    shipped=json.loads((workspace/"aura-story.json").read_bytes())
    original=inventory(workspace)
    assert [row["id"] for row in shipped["characters"]]==[f"kisi-{i}" for i in range(1,31)]
    assert len(shipped["locations"])==9
    selected=make_chain(workspace)
    if source is not None:
        raw=source.read_bytes()
        browser=json.loads(raw)
        fields=("paket","mekan","x_cm","derinlik_cm")
        def points(plan):
            return [tuple(edge[side][key] for key in fields)
                    for edge in plan["baglantilar"] for side in ("cikis","varis")]
        assert (browser["surum"]==2 and browser["oyuncu"]==selected["oyuncu"]
                and browser["calisma_sha256"]==selected["calisma_sha256"]
                and points(browser)==points(selected)), "Tarayıcıdan aynı üç seçili dilim ve eşikler bekleniyor."
        request=source  # Native CLI consumes the exact selected bytes, labels and IDs included.
    else:
        raw=encode(selected)
        request=folder/"chain.json"
        if request.exists():
            assert request.read_bytes()==raw
        else:
            request.write_bytes(raw)
    connector=[sys.executable,"-B",str(SCRIPTS/"story_project_connector.py")]
    common=["--calisma",str(workspace),"--teslim-onayi",selected["calisma_sha256"]]
    _local([*connector,"goster",*common,"--plan",str(request)],folder,30)
    bad=folder/"bad"
    refused=subprocess.run([*connector,"uret",*common,"--plan",str(request),"--onay","0"*64,
                            "--cikti",str(bad)],capture_output=True,encoding="utf-8",timeout=30)
    assert refused.returncode==1 and "onay izi dosyayla eşleşmiyor" in refused.stderr and not bad.exists()

    for count,source_plan in ((1,folder/"single.json"),(2,request)):
        if count==1:
            source_plan.write_bytes(encode({**selected,"surum":1,"baglantilar":selected["baglantilar"][:1]}))
        output=folder/f"gecit-{count}"
        _local([*connector,"uret",*common,"--plan",str(source_plan),"--onay",_sha(source_plan),
                "--cikti",str(output)],folder,90)
        assert (output/"gecit-onayli.json").read_bytes()==source_plan.read_bytes()
        assets=inventory(output)
        variants=("p0001-oda-1","p0002-oda-4","p0003-oda-7")[:count+1]
        assert {file for file in assets if file.startswith("mekanlar/")}=={f"mekanlar/{x}.tscn" for x in variants}
        for path,digest in assets.items():
            if path.startswith(("karakterler/","mekanlar/")):
                assert original[path]==digest
        _local(["godot","--headless","--path",str(output),"--script","res://verify.gd"],folder,55)
        assert inventory(output)==assets
        if count==2:
            changed=folder/"gecit-turetilmis-degisim"
            shutil.copytree(output,changed,ignore=shutil.ignore_patterns(".godot"))
            metadata=changed/"gecit-inceleme.json"
            tamper=json.loads(metadata.read_bytes())
            tamper["baglantilar"][1]["varis"]["origin"][0]+=.05
            metadata.write_bytes(encode(tamper))
            with tempfile.TemporaryDirectory(prefix="yerel-red-profili-",dir=folder) as profile:
                env={**os.environ,"HOME":profile,"XDG_DATA_HOME":profile+"/data",
                     "XDG_CACHE_HOME":profile+"/cache","XDG_CONFIG_HOME":profile+"/config",
                     "APPDATA":profile+"/appdata","LOCALAPPDATA":profile+"/localappdata"}
                check=subprocess.run(["godot","--headless","--path",str(changed),"--script","res://verify.gd"],
                                     env=env,capture_output=True,encoding="utf-8",timeout=45)
                assert check.returncode==3 and "Somut onaylı oda" in check.stderr,check.stdout+check.stderr
    assert inventory(workspace)==original
    print("AURA_PROJECT_CHAIN_OK", "30 actors, 3 independent packets, exact authorized 2-step continuity;",
          "V1 replay, tampered derived coordinate refused, workspace files unchanged:",len(original))
    print("AURA_PROJECT_CHAIN_SHA",_sha(request),selected["calisma_sha256"])


if __name__=="__main__":
    cli=argparse.ArgumentParser()
    cli.add_argument("folder",type=Path)
    cli.add_argument("--hazir",action="store_true",help="Mevcut doğrulanmış özgün çalışma klasörünü kullan.")
    cli.add_argument("--plan",type=Path,help="Aynı örneği tarayıcıdan gelen tam kaynak baytlarıyla çalıştır.")
    args=cli.parse_args()
    if not args.hazir:
        args.folder.mkdir(mode=0o700,exist_ok=False)
        build_workspace(args.folder)
    check_chain(args.folder,args.plan)
