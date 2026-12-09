"""Reproduce the exact existing Derin browser receipt and native asset proof.

Requires privately held artist inputs and installed Blender/Godot. It downloads
nothing, never runs the recovered recipe, and never enables a stock addon.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

CORE=Path(__file__).resolve().parents[1]
SCRIPT=CORE/"scripts/story_actor_recipe_preflight.py"
sys.path.insert(0,str(SCRIPT.parent))
from story_actor_recipe_preflight import PINS,OUTPUTS,open_regular # noqa: E402


def sha(path):
    with path.open("rb") as stream:return hashlib.file_digest(stream,"sha256").hexdigest()


def run(argv,folder,label,*,ok=True,contains=None,env=None):
    task=subprocess.run(argv,capture_output=True,encoding="utf-8",timeout=120,env=env)
    merged=task.stdout+task.stderr
    (folder/(label+".log")).write_text(merged,encoding="utf-8")
    assert (task.returncode==0)==ok and "SCRIPT ERROR:" not in merged,merged[-2000:]
    if contains:assert contains in merged,merged[-2000:]
    if not ok:assert not task.stdout.strip(),task.stdout
    return task.stdout.encode()


def make_stage(artist,stage):
    stage.mkdir(exist_ok=False)
    for group,files in PINS.items():
        local=stage/group
        local.mkdir()
        original=(artist/"archives") if group=="arsivler" else artist
        for filename,pin in files.items():
            source=original/filename
            checked,_,_=open_regular(source,pin.limit)
            assert checked["sha256"]==pin.sha
            shutil.copyfile(source,local/filename)


def native(args):
    owner=args.artist
    delivery=owner/"review-ready-fitted"
    out=args.cikti
    out.mkdir(exist_ok=False)
    scripts=out/"sabit-kaynak"
    make_stage(owner,scripts)
    output=out/"ayrik-kaynak"
    output.mkdir()
    for name in OUTPUTS:shutil.copyfile(delivery/name,output/name)
    story=delivery/"oyku.json"
    png=delivery/"karakter.png"
    reference=delivery/"aura-karakter-yerel-inceleme.json"
    artifacts=[output/name for name in OUTPUTS]
    untouched={p:sha(p) for p in (png,story,reference,*artifacts,*(delivery/n for n in OUTPUTS))}
    py=[sys.executable,"-B",str(SCRIPT)]
    # Validation must succeed even with zero Blender/Godot executables on PATH.
    environment={**os.environ,"PATH":""}
    common=["--oyku",str(story),"--karakter","derin-kurgu",
            "--kaynak",str(scripts),"--cikti-klasoru",str(output)]
    declaration=out/"on-inceleme.json"
    declaration.write_bytes(run([*py,"goster",*common],out,"01-goster",env=environment))
    proof=json.loads(declaration.read_bytes())
    assert len(proof["sahne"]["mimikler"])==7 and proof["sahne"]["kemik_sayisi"]==53
    flags=["--belge",str(declaration),"--onay",sha(declaration)]
    run([*py,"dogrula",*common,*flags],out,"02-dogrula",contains="üretim başlatılmadı",env=environment)
    bridge=run([*py,"tarayici-belgesi",*common,*flags,"--goruntu",str(png),"--goruntu-onayi",sha(png)],
               out,"03-tarayici-belgesi",env=environment)
    assert bridge==reference.read_bytes(),"Browser reviewed file must be reproduced byte for byte."
    (out/"tarayici-belgesi-ayni.json").write_bytes(bridge)
    # The unmodified original render still carries private ancillary metadata;
    # neither approving it explicitly nor a matching SHA can bypass PNG schema.
    original=owner/"work-v2/karakter.png"
    run([*py,"tarayici-belgesi",*common,*flags,"--goruntu",str(original),"--goruntu-onayi",sha(original)],
        out,"ret-orijinal-ust-veri",ok=False,contains="özel üst veri",env=environment)
    run([*py,"tarayici-belgesi",*common,*flags,"--goruntu",str(png),"--goruntu-onayi","0"*64],
        out,"ret-goruntu-izi",ok=False,contains="ayrı inceleme iziyle eşleşmiyor",env=environment)
    flags_wrong=[*flags[:3],"f"*64]
    run([*py,"dogrula",*common,*flags_wrong],out,"ret-onay",ok=False,contains="kesin dosya baytları",env=environment)
    changed=out/"degisen-oyku.json"
    changed.write_bytes(story.read_bytes()+b" ")
    current=[common[0],str(changed),*common[2:]]
    run([*py,"dogrula",*current,*flags],out,"ret-oyku-yeniden-yazildi",
        ok=False,contains="incelenen belgeyle eşleşmiyor",env=environment)
    unlisted=scripts/"tarif/baska-belge.txt"
    unlisted.write_text("Bu dosya onay kapsamına girmiyor.",encoding="utf-8")
    run([*py,"dogrula",*common,*flags],out,"ret-ek-kaynak",ok=False,contains="izin listesi dışında",env=environment)
    unlisted.unlink()
    asset=scripts/"arsivler/face.zip"
    original_asset=asset.read_bytes()
    asset.write_bytes(original_asset[:-1]+bytes([original_asset[-1]^1]))
    run([*py,"dogrula",*common,*flags],out,"ret-degisen-arsiv",ok=False,contains="sabit kaynak izi farklı",env=environment)
    asset.write_bytes(original_asset)
    report=out/"blender-yerel-kanit.json"
    runtime=out/"bos-profil"
    runtime.mkdir()
    keys=("HOME","XDG_DATA_HOME","XDG_CONFIG_HOME","XDG_CACHE_HOME","BLENDER_USER_CONFIG",
          "BLENDER_USER_EXTENSIONS","BLENDER_USER_RESOURCES","APPDATA","LOCALAPPDATA")
    locations={key:str(runtime/key) for key in keys}
    for path in locations.values():Path(path).mkdir()
    env={**os.environ,**locations}
    run([args.blender,"-b","-t","2","--factory-startup","--offline-mode","--disable-autoexec",
         "--python-exit-code","5","--python",str(CORE/"tests/probe_story_actor_recipe_blender.py"),"--",
         *(str(p) for p in artifacts),str(report)],out,"04-blender",contains="AURA_ONE_RECIPE_OFFLINE_BLENDER_OK",env=env)
    workspace=out/"godot"
    workspace.mkdir()
    (workspace/"project.godot").write_text('config_version=5\n[application]\nconfig/name="AURA: Bağımsız tek karakter denetimi"\n',
                                           encoding="utf-8")
    run([args.godot,"--headless","--path",str(workspace),"--script",str(CORE/"tests/probe_story_actor_recipe_godot.gd"),
         "--",str(output/"karakter.glb"),str(workspace)],out,"05-godot",contains="AURA_ONE_RECIPE_OFFLINE_GODOT_OK",env=env)
    blender_proof=json.loads(report.read_bytes())
    godot_proof=json.loads((workspace/"godot-yerel-kanit.json").read_bytes())
    assert blender_proof["tasınabilir"]["kemikler"]==godot_proof["kemikler"]==proof["sahne"]["kemikler"]
    assert sorted(godot_proof["mimik"])==proof["sahne"]["mimikler"]
    assert {p:sha(p) for p in untouched}==untouched
    assert (workspace/"karakter.tscn").stat().st_size>100_000
    print("AURA_ONE_RECIPE_NATIVE_BROWSER_PARITY_OK:",sha(declaration),sha(reference),
          godot_proof["ag_sayisi"],len(godot_proof["kemikler"]),len(godot_proof["mimik"]))


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--artist",type=Path,required=True)
    cli.add_argument("--cikti",type=Path,required=True)
    cli.add_argument("--blender",default="blender")
    cli.add_argument("--godot",default="godot")
    result=cli.parse_args()
    for field in ("artist","cikti"):setattr(result,field,getattr(result,field).absolute())
    native(result)
