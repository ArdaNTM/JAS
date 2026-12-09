"""Exact browser/native room-lighting acceptance; no simulated raster or hardware."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

from verify_story_project_chain import inventory
from verify_story_project_roundtrip import CORE, SCRIPTS, _sha
from verify_story_role_scene_witness import run, vary
from story_cast_project import encode
from story_route_lighting import EDITABLE_DIR, META_NAME, PLAN_NAME, SOURCE_DIR, validate_light_glb
from story_project_receipt import RECEIPT_NAME


def checkpoint_scope(delivery,route):
    return hashlib.sha256(f"aura-paket-gecidi-v2:{delivery}:{route}".encode()).hexdigest()

def accepted(args,installed,original,out,delivery,route_stamp,light_stamp):
    plain_scope=checkpoint_scope(delivery,route_stamp)
    lit_scope=checkpoint_scope(delivery,hashlib.sha256(f"{route_stamp}:isik:{light_stamp}".encode()).hexdigest())
    assert lit_scope!=plain_scope
    verify_lighting=str(CORE/"tests/verify_story_route_lighting_godot.gd")
    for choice in (0,1):
        opts=["--","branch-two"] if choice else []
        report=run([args.godot,"--headless","--path",str(installed),"--script",verify_lighting,*opts],
                   out,f"gercek-dal-{choice}",proof=f"AURA_ROUTE_LIGHT_SCOPE_OK: {choice} · {lit_scope}",timeout=85)
        assert report.count("AURA_MEKAN_ISIGI_DEGISTI:")==2
    with TemporaryDirectory(prefix="yalniz-isik-kaydi-",dir=out) as home:
        env={**os.environ,"HOME":home,"XDG_DATA_HOME":home+"/data","XDG_CONFIG_HOME":home+"/config",
             "XDG_CACHE_HOME":home+"/cache","APPDATA":home+"/appdata","LOCALAPPDATA":home+"/localappdata"}

        def call(project,script,label,proof,*options):
            result=subprocess.run([args.godot,"--headless","--path",str(project),"--script",script,*options],
                                  env=env,capture_output=True,encoding="utf-8",timeout=75)
            log=result.stdout+result.stderr
            (out/(label+".log")).write_text(log,encoding="utf-8")
            assert result.returncode==0 and proof in log and "SCRIPT ERROR:" not in log, log

        call(original,"res://verify.gd","eski-varis","AURA_DIAMOND_SAVED_BRANCH: 0","--","diamond-save-branch")
        older,=Path(home).rglob(f"aura-paket-gecidi-{plain_scope}.save")
        stored=older.read_bytes()
        new=older.with_name(f"aura-paket-gecidi-{lit_scope}.save")
        call(installed,verify_lighting,"eski-izin-yeni-isikta-yok","AURA_ROUTE_LIGHT_SCOPE_OK: 0 · "+lit_scope)
        assert not new.exists() and older.read_bytes()==stored
        new.write_bytes(stored)
        call(installed,"res://verify.gd","kopyalanan-eski-izin-reddi","AURA_DIAMOND_CHECKPOINT_REJECTED","--","diamond-invalid")
        assert not new.exists() and older.read_bytes()==stored
        call(installed,"res://verify.gd","ayri-isikli-varis","AURA_DIAMOND_SAVED_BRANCH: 1","--","branch-two","diamond-save-branch")
        assert new.exists() and lit_scope.encode() in new.read_bytes()
        assert older.read_bytes()==stored

def check_render(args,workspace,portable,out,lamp):
    info=json.loads((workspace/"aura-proje-aktarim-kaynagi.json").read_bytes())
    proof=json.loads((workspace/RECEIPT_NAME).read_bytes())
    stage=json.loads((workspace/"aura-story.json").read_bytes())
    root=args.render_assets.absolute()
    imported={row["sira"]:row for row in info["paketler"]}
    packet_dir=root/f'meshes-{lamp["paket"]}'
    original_manifest=packet_dir/"manifest.json"
    record=proof["dosyalar"]["aura-proje-aktarim-kaynagi.json"]
    assert _sha(workspace/"aura-proje-aktarim-kaynagi.json")==record["sha256"]
    assert (workspace/"aura-proje-aktarim-kaynagi.json").stat().st_size==record["bayt"]
    assert _sha(original_manifest)==imported[lamp["paket"]]["paket_sha256"]
    location=next(room for room in json.loads(original_manifest.read_bytes())["locations"] if room["id"]==lamp["mekan"])
    native=next(place for place in stage["locations"] if place["id"]==lamp["mekan"] and
                place["project_package"]==lamp["paket"])
    assert location["files"]["glb"]["sha256"]==native["sha256"]
    model=packet_dir/location["files"]["blend"]["file"]
    assert _sha(model)==location["files"]["blend"]["sha256"]
    rig=portable/SOURCE_DIR/(lamp["kimlik"]+".blend")
    cmd=[args.blender,"-b","--factory-startup","--disable-autoexec",str(model),"-t","2","--python-exit-code","1",
         "--python",str(CORE/"tests/verify_story_route_lighting_blender.py"),"--",str(portable/META_NAME),"1",
         str(rig),_sha(rig),str(out),_sha(model)]
    run(cmd,out,"ayni-asil-mekanda-iki-render",proof="AURA_REAL_ROOM_LIGHTING_RENDERED:",timeout=150)
    images=[out/f"asil-mekan-isik-{state}.png" for state in ("once","sonra")]
    for item in images:assert item.read_bytes()[:8]==b"\x89PNG\r\n\x1a\n" and item.stat().st_size>10000
    assert _sha(images[0])!=_sha(images[1]) and _sha(model)==location["files"]["blend"]["sha256"]

def late_observation_pair(args,checked,raw,stock,out,delivery):
    import copy

    # An independently reviewed changed game fixture. The original clicked
    # room props stay in order; opening a physical ledger need not turn on the
    # scene light until the next separate observation is actually read.
    updated=copy.deepcopy(checked)
    existing=updated["ipuclari"][0]["gozlemler"]
    assert len(existing)==1 and existing[0]["tur"]=="defter"
    existing[0]["x_cm"]=-54
    existing.append({"ad":"İkinci ayrı ölçüm","metin":"İkinci işaret ışığın okunacağını doğrular.",
                     "x_cm":49,"derinlik_cm":145,"karakter":None,"tur":"numune"})
    route=out/"ikinci-gozlem-rota.json"
    route.write_bytes(encode(updated))
    late=copy.deepcopy(raw)
    late["rota_sha256"]=_sha(route)
    late["mekanlar"][0]["gozlem"]=2
    lights=out/"ikinci-gozlem-isigi.json"
    lights.write_bytes(encode(late))
    ledger=out/"ilk-gozlem-dekoru.json"
    ledger.write_bytes(encode({"surum":1,"calisma_sha256":delivery,"rota_sha256":_sha(route),
         "defterler":[{"paket":1,"mekan":"oda-1","gozlem":1,"kapak_derece":52,"kaplama":"ceviz"}]}))
    planned=vary(vary(stock,"--plan",str(route)),"--onay",_sha(route))
    target=out/"iki-ayri-etkilesim"
    run([*planned,"--sahne-isigi",str(lights),"--isik-onayi",_sha(lights),"--defter-dekoru",str(ledger),
         "--dekor-onayi",_sha(ledger),"--cikti",str(target),"--blender",args.blender],
        out,"ayri-defter-ve-isik-uret",proof="Ayrı geçit incelemesi doğrulandı",timeout=170)
    verify_lighting=str(CORE/"tests/verify_story_route_lighting_godot.gd")
    report=run([args.godot,"--headless","--path",str(target),"--script",verify_lighting],
        out,"ayri-defter-ve-isik-oyna",proof="AURA_ROUTE_LIGHT_SCOPE_OK:",timeout=85)
    assert report.index("AURA_GOZLEM_MENTESE_OK:")<report.index("AURA_MEKAN_ISIGI_DEGISTI: İkinci ayrı ölçüm")
    assert report.count("AURA_MEKAN_ISIGI_DEGISTI:")==2
    assert (target/"gozlem-dekoru-onayli.json").read_bytes()==ledger.read_bytes()
    assert (target/PLAN_NAME).read_bytes()==lights.read_bytes()


def verify(args):
    workspace=args.calisma.absolute()
    out=args.cikti.absolute()
    out.mkdir(mode=0o700,exist_ok=False)
    initial=inventory(workspace)
    delivery=_sha(workspace/RECEIPT_NAME)
    route=args.rota.absolute()
    checked=json.loads(route.read_bytes())
    route_sha=_sha(route)
    assert checked["surum"]==7 and checked["calisma_sha256"]==delivery
    source=args.isik.absolute()
    if args.ikinci_isik:assert source.read_bytes()==args.ikinci_isik.read_bytes()
    light_sha=_sha(source)
    raw=json.loads(source.read_bytes())
    cli=[sys.executable,"-B",str(SCRIPTS/"story_project_connector.py")]
    common=["--calisma",str(workspace),"--teslim-onayi",delivery,"--plan",str(route)]
    run([*cli,"goster",*common,"--sahne-isigi",str(source)],out,"goster",
        proof="Sahne ışığı onay izi: "+light_sha)
    stock=[*cli,"uret",*common,"--onay",route_sha,"--godot",args.godot]
    decorated=[*stock,"--sahne-isigi",str(source),"--isik-onayi",light_sha,"--blender",args.blender]
    wrong=out/"yanlis-mekan.json"
    wrong.write_bytes(encode({**raw,"mekanlar":[{**raw["mekanlar"][0],"paket":3}]}))
    missing=[*stock,"--sahne-isigi",str(source),"--blender",args.blender]
    samples=[
        (vary(decorated,"--isik-onayi","0"*64),"Sahne ışığı onay izi dosyayla eşleşmiyor"),
        (vary(decorated,"--onay","0"*64),"Bağlantı planı onay izi"),
        (vary(vary(decorated,"--sahne-isigi",str(wrong)),"--isik-onayi",_sha(wrong)),"gerçek ve yinelenmeyen mekân gözlemine"),
        (missing,"Sahne ışığı için ayrı onay izi gerekli"),
    ]
    for n,(command,why) in enumerate(samples,1):
        bad=out/f"reddedildi-{n}"
        run([*command,"--cikti",str(bad)],out,bad.name,exit_code=1,proof=why)
        assert not bad.exists()
    installed=out/"isilli-oyun"
    original=out/"asil-oyun"
    run([*stock,"--cikti",str(original)],out,"asil-uret",proof="Ayrı geçit incelemesi doğrulandı")
    assert not (original/PLAN_NAME).exists() and not (original/EDITABLE_DIR).exists()
    run([*decorated,"--cikti",str(installed)],out,"uret",proof="Ayrı geçit incelemesi doğrulandı",timeout=165)
    assert (installed/PLAN_NAME).read_bytes()==source.read_bytes()
    assert (installed/"gecit-onayli.json").read_bytes()==(original/"gecit-onayli.json").read_bytes()==route.read_bytes()
    derived=json.loads((installed/META_NAME).read_bytes())
    assert derived["onay_sha256"]==light_sha and derived["rota_sha256"]==route_sha
    assert not (installed/SOURCE_DIR/"uretim-taslagi.json").exists()
    for i,scene in enumerate(derived["mekanlar"],1):
        token=scene["kimlik"]
        assert {k:scene[k] for k in ("paket","mekan","gozlem","isiklar")}==raw["mekanlar"][i-1]
        editable=installed/SOURCE_DIR/(token+".blend")
        assert _sha(editable)==scene["blend_sha256"]
        for phase in ("once","sonra"):
            glb=installed/SOURCE_DIR/(token+"-"+phase+".glb")
            art=installed/EDITABLE_DIR/(token+"-"+phase+".tscn")
            assert _sha(glb)==scene["dosyalar"][phase]["glb_sha256"]
            assert _sha(art)==scene["dosyalar"][phase]["tscn_sha256"]
            validate_light_glb(glb.read_bytes(),scene["isiklar"],phase)
        run([args.blender,"-b","--factory-startup","--disable-autoexec",str(editable),"-t","2",
             "--python-exit-code","1","--python",str(CORE/"tests/verify_story_route_lighting_blender.py"),
             "--",str(installed/META_NAME),str(i)],out,token+"-kaynak-kareleri",proof="AURA_EDITABLE_LIGHTING_OK")
    if args.render_assets:check_render(args,workspace,installed,out,derived["mekanlar"][0])
    accepted(args,installed,original,out,delivery,route_sha,light_sha)
    if args.ikinci_gozlem:late_observation_pair(args,checked,raw,stock,out,delivery)
    for i,name in enumerate((PLAN_NAME,META_NAME,SOURCE_DIR+"/isik-01-once.glb",EDITABLE_DIR+"/isik-01-sonra.tscn"),1):
        amended=out/f"degisen-dosya-{i}"
        shutil.copytree(installed,amended,ignore=shutil.ignore_patterns(".godot"))
        work=amended/name
        work.write_bytes(work.read_bytes()+b" ")
        run([args.godot,"--headless","--path",str(amended),"--script","res://verify.gd"],out,amended.name,
            exit_code=3,proof="Somut onaylı oda")
    assert inventory(workspace)==initial and _sha(route)==route_sha and _sha(source)==light_sha
    print("AURA_ROUTE_LIGHTING_ACCEPTANCE_OK:",light_sha,len(initial),
          "unchanged source files, exact Blender color and power, real light in both accepted branches",flush=True)


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--calisma",type=Path,required=True)
    cli.add_argument("--cikti",type=Path,required=True)
    cli.add_argument("--rota",type=Path,required=True)
    cli.add_argument("--isik",type=Path,required=True)
    cli.add_argument("--ikinci-isik",type=Path)
    cli.add_argument("--render-assets",type=Path)
    cli.add_argument("--ikinci-gozlem",action="store_true")
    cli.add_argument("--godot",default="godot")
    cli.add_argument("--blender",default="blender")
    verify(cli.parse_args())

if __name__=="__main__":
    main()
