"""Real Blender and Godot acceptance for a separately approved story decor plan."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

from verify_story_project_diamond import story_diamond
from verify_story_project_chain import inventory
from verify_story_project_roundtrip import CORE, SCRIPTS, _sha
from verify_story_role_scene_witness import run, vary
from story_cast_project import encode
from story_observation_installation import META_NAME, PLAN_NAME, validate_ledger_glb
from story_project_receipt import RECEIPT_NAME


def checkpoint_separation(args,out,legacy,installed,delivery,route_sha,decor_sha):
    import hashlib

    def digest(value):return hashlib.sha256(value.encode()).hexdigest()
    prefix="aura-paket-gecidi-v2:"+delivery+":"
    old_scope=digest(prefix+route_sha)
    new_scope=digest(prefix+digest(route_sha+":"+decor_sha))
    assert old_scope!=new_scope
    def leaf(scope):return "aura-paket-gecidi-"+scope+".save"

    with TemporaryDirectory(prefix="yalniz-dekor-karari-",dir=out) as profile:
        env={**os.environ,"HOME":profile,"XDG_DATA_HOME":profile+"/data","XDG_CONFIG_HOME":profile+"/config",
             "XDG_CACHE_HOME":profile+"/cache","APPDATA":profile+"/appdata","LOCALAPPDATA":profile+"/localappdata"}

        def call(project,script,tag,proof,*options):
            result=subprocess.run([args.godot,"--headless","--path",str(project),"--script",script,*options],
                                  env=env,capture_output=True,encoding="utf-8",timeout=75)
            logs=result.stdout+result.stderr
            (out/(tag+".log")).write_text(logs,encoding="utf-8")
            assert result.returncode==0 and proof in logs and "SCRIPT ERROR:" not in logs,logs

        call(legacy,"res://verify.gd","eski-sade-kayit","AURA_DIAMOND_SAVED_BRANCH: 0","--","diamond-save-branch")
        legacy_file,=Path(profile).rglob(leaf(old_scope))
        exact=legacy_file.read_bytes()
        assert not list(Path(profile).rglob(leaf(new_scope)))
        call(installed,str(CORE/"tests/verify_story_observation_installation_godot.gd"),"yeni-dekor-eski-kaydi-gormez",
             "AURA_PHYSICAL_LEDGER_SCOPE_OK: 0 · "+new_scope)
        copied=legacy_file.with_name(leaf(new_scope))
        copied.write_bytes(exact)
        call(installed,"res://verify.gd","aktarilmis-eski-kayit-yeni-dekorda-reddedildi","AURA_DIAMOND_CHECKPOINT_REJECTED",
             "--","diamond-invalid")
        assert not copied.exists() and legacy_file.read_bytes()==exact
        call(installed,"res://verify.gd","dekorlu-yeni-kayit-ayri","AURA_DIAMOND_SAVED_BRANCH: 0","--","diamond-save-branch")
        assert copied.read_bytes()!=exact and new_scope.encode() in copied.read_bytes()
        assert legacy_file.read_bytes()==exact


def verify(args):
    workspace=args.calisma.absolute()
    out=args.cikti.absolute()
    out.mkdir(mode=0o700,exist_ok=False)
    initial=inventory(workspace)
    delivery=_sha(workspace/RECEIPT_NAME)
    route=args.rota.absolute() if args.rota else out/"ayrim.json"
    if not args.rota:route.write_bytes(encode(story_diamond(workspace)))
    original_route=json.loads(route.read_bytes())
    original_sha=_sha(route)
    assert original_route["surum"]==7 and original_route["calisma_sha256"]==delivery
    decor=args.dekor.absolute() if args.dekor else out/"defter-dekoru.json"
    if not args.dekor:
        decor.write_bytes(encode({"surum":1,"calisma_sha256":delivery,"rota_sha256":original_sha,"defterler":[
            {"paket":1,"mekan":"oda-1","gozlem":1,"kapak_derece":65,"kaplama":"ceviz"},
            {"paket":3,"mekan":"oda-7","gozlem":1,"kapak_derece":48,"kaplama":"petrol"},
        ]}))
    src=json.loads(decor.read_bytes())
    if args.ikinci_dekor:
        assert decor.read_bytes()==args.ikinci_dekor.read_bytes()
    decor_sha=_sha(decor)
    cli=[sys.executable,"-B",str(SCRIPTS/"story_project_connector.py")]
    common=["--calisma",str(workspace),"--teslim-onayi",delivery,"--plan",str(route)]
    run([*cli,"goster",*common,"--defter-dekoru",str(decor)],out,"goster",proof="Defter dekoru onay izi: "+decor_sha)
    approved=[*cli,"uret",*common,"--onay",original_sha,"--defter-dekoru",str(decor),"--dekor-onayi",decor_sha,
              "--godot",args.godot,"--blender",args.blender]
    bad_record={**src,"defterler":[{"paket":2,"mekan":"oda-4","gozlem":1,"kapak_derece":65,"kaplama":"ceviz"}]}
    unbound=out/"yanlis-gozlem.json"
    unbound.write_bytes(encode(bad_record))
    cases=[
        (vary(approved,"--dekor-onayi","0"*64),"Dekor onay izi dosyayla eşleşmiyor"),
        (vary(approved,"--onay","0"*64),"Bağlantı planı onay izi"),
        (vary(vary(approved,"--defter-dekoru",str(unbound)),"--dekor-onayi",_sha(unbound)),"gerçek defter gözlemi"),
    ]
    for i,(command,why) in enumerate(cases,1):
        target=out/f"reddedildi-{i}"
        run([*command,"--cikti",str(target)],out,target.name,exit_code=1,proof=why)
        assert not target.exists()
    installed=out/"dekorlu-oyun"
    run([*approved,"--cikti",str(installed)],out,"uret",proof="Ayrı geçit incelemesi doğrulandı",timeout=170)
    assert (installed/PLAN_NAME).read_bytes()==decor.read_bytes()
    assert (installed/"gecit-onayli.json").read_bytes()==route.read_bytes()
    manifest=json.loads((installed/META_NAME).read_bytes())
    assert manifest["rota_sha256"]==original_sha and manifest["onay_sha256"]==decor_sha
    assert len(manifest["defterler"])==2 and manifest["defterler"][0]["kaplama"]!=manifest["defterler"][1]["kaplama"]
    materials=[]
    for row in manifest["defterler"]:
        token=row["kimlik"]
        materials.append(validate_ledger_glb((installed/f"dekor-kaynaklari/{token}.glb").read_bytes())["materials"])
        for name,cached in ((f"dekor-kaynaklari/{token}.blend","blend"),(f"dekor-kaynaklari/{token}.glb","glb"),
                            (f"dekorlar/{token}.tscn","sahne")):
            assert _sha(installed/name)==row[cached+"_sha256"]
        command=[args.blender,"-b","--factory-startup","--disable-autoexec",str(installed/f"dekor-kaynaklari/{token}.blend"),
                 "-t","2","--python-exit-code","1","--python",str(CORE/"tests/verify_story_observation_installation_blender.py"),
                 "--",str(row["kapak_derece"]),row["kaplama"]]
        run(command,out,token+"-duzenlenebilir-kaynak",proof="AURA_EDITABLE_LEDGER_OK")
        if args.render and token=="defter-01":
            run([*command,str(out)],out,"gercek-onizleme",proof="AURA_EDITABLE_LEDGER_OK")
            assert (out/f'{row["kaplama"]}-{row["kapak_derece"]}-kapali.png').read_bytes()[:8]==b"\x89PNG\r\n\x1a\n"
    assert materials[0]!=materials[1]
    for branch in (0,1):
        suffix=["--","branch-two"] if branch else []
        report=run([args.godot,"--headless","--path",str(installed),"--script",
            str(CORE/"tests/verify_story_observation_installation_godot.gd"),*suffix],
            out,f"oyna-{branch}",proof=f"AURA_PHYSICAL_LEDGER_SCOPE_OK: {branch}",timeout=85)
        assert report.count("AURA_GOZLEM_MENTESE_OK:")==2
    legacy=out/"sade-oyun"
    run([*cli,"uret",*common,"--onay",original_sha,"--cikti",str(legacy),"--godot",args.godot],
        out,"sade-uret",proof="Ayrı geçit incelemesi doğrulandı")
    assert not (legacy/PLAN_NAME).exists() and not (legacy/"dekorlar").exists()
    checkpoint_separation(args,out,legacy,installed,delivery,original_sha,decor_sha)
    for target in ("defter-01.glb", "defter-01.tscn", PLAN_NAME):
        copy=out/("degisen-"+target.replace(".","-"))
        shutil.copytree(installed,copy,ignore=shutil.ignore_patterns(".godot"))
        item=copy/(("dekor-kaynaklari/" if target.endswith(".glb") else "dekorlar/")+target if target!=PLAN_NAME else target)
        item.write_bytes(item.read_bytes()+b" ")
        run([args.godot,"--headless","--path",str(copy),"--script","res://verify.gd"],
            out,copy.name,exit_code=3,proof="Somut onaylı oda")
    assert inventory(workspace)==initial
    assert _sha(route)==original_sha and _sha(decor)==decor_sha
    print("AURA_OBSERVATION_LEDGER_ACCEPTANCE_OK:",decor_sha,len(initial),
          "unchanged native source files, actual Blender hinge, both branches and no inherited visit.",flush=True)


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--calisma",type=Path,required=True)
    cli.add_argument("--cikti",type=Path,required=True)
    cli.add_argument("--rota",type=Path)
    cli.add_argument("--dekor",type=Path)
    cli.add_argument("--ikinci-dekor",type=Path)
    cli.add_argument("--godot",default="godot")
    cli.add_argument("--blender",default="blender")
    cli.add_argument("--render",action="store_true")
    verify(cli.parse_args())

if __name__=="__main__":
    main()
