"""Actual single Derin GLB and reviewed two-room Godot fixture, without installing tools."""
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
SCRIPTS=CORE/"scripts"
sys.path.insert(0,str(SCRIPTS))
from story_actor_godot_preview import ASSETS,OVERLAY_LEAF,RECEIPT_LEAF,RECEIPT_SHA,STORY_SHA,encode
from story_cast_project import split
from story_project_receipt import RECEIPT_NAME, verify_project_receipt


def sha(path):
    with path.open("rb") as stream:return hashlib.file_digest(stream,"sha256").hexdigest()


def run(argv,out,tag,*,token=None,expect=0,local=True):
    env={**os.environ,"PATH":""} if local else os.environ.copy()
    if not local:
        profile=out/"profil"
        profile.mkdir(exist_ok=True)
        for key in ("HOME","XDG_DATA_HOME","XDG_CACHE_HOME","XDG_CONFIG_HOME","BLENDER_USER_RESOURCES","APPDATA","LOCALAPPDATA"):
            child=profile/key
            child.mkdir(exist_ok=True)
            env[key]=str(child)
    job=subprocess.run(argv,stdin=subprocess.DEVNULL,encoding="utf-8",capture_output=True,timeout=240,env=env)
    (out/(tag+".log")).write_text(job.stdout+job.stderr,encoding="utf-8")
    assert job.returncode==expect and "SCRIPT ERROR:" not in job.stderr+job.stdout,(job.stdout+job.stderr)[-3000:]
    if token:assert token in job.stdout+job.stderr,(job.stdout+job.stderr)[-2000:]
    if expect:assert not job.stdout.strip()
    return job.stdout.encode()


def inventory(path):
    return {f.relative_to(path).as_posix():sha(f) for f in path.rglob("*")
            if f.is_file() and ".godot" not in f.relative_to(path).parts}


def generate_project(art,out,command,blender,godot):
    document=json.loads((art/"oyku.json").read_bytes())
    original=tuple(document["characters"])
    assert len(original)==1
    document["characters"].append({"id":"gece-ardic","name":"Gece Ardıç","role":"Çatı ışık görevlisi",
        "location":"cati","prop":"elFeneri","height":1.71,"shoulders":.226,"arms":.329,"palette":"kil",
        "goal":"Hangardaki titreşimle çatıdaki ışık aralığını karşılaştırır."})
    document["locations"].append({"id":"cati","label":"Çatı gözlem noktası","kind":"roof",
        "hook":"Çatıdaki ışık süreleri değişiyor."})
    project=out/"kaynak-proje.json"
    project.write_bytes(encode({"surum":1,**document}))
    plans=out/"planlar"
    run([*command("story_cast_project.py"),"paketle","--plan",str(project),"--onay",sha(project),"--cikti",str(plans)],
        out,"01-proje-plan",local=True,token="2 karakter")
    review=split(project.read_bytes())
    assert len(review.batches)==1
    packet=review.batches[0]
    native=out/"orijinal-blender"
    run([*command("story_narrative_review.py"),"uret","--plan",str(plans/packet.name),"--onay",packet.digest,
         "--blender",blender,"--cikti",str(native)],out,"02-proje-blender",local=False,token="Onaylı 3B öykü paketi hazır")
    studio=out/"orijinal-godot"
    run([*command("story_project_godot.py"),"--plan",str(project),"--onay",sha(project),
         "--dizin",str(plans),"--paket",f"1:{sha(native/'manifest.json')}={native}","--cikti",str(studio),"--godot",godot],
        out,"03-proje-godot",local=False,token="Düzenlenebilir Godot projesi doğrulandı")
    return project,studio


def verify(args):
    source=args.sanat.absolute();out=args.cikti.absolute()
    out.mkdir(exist_ok=False)
    art=out/"sabit-sanat"
    art.mkdir()
    for leaf in (*ASSETS,RECEIPT_LEAF,"oyku.json"):shutil.copyfile(source/leaf,art/leaf)
    assert sha(art/"oyku.json")==STORY_SHA and sha(art/RECEIPT_LEAF)==RECEIPT_SHA
    source_files={leaf:sha(source/leaf) for leaf in (*ASSETS,RECEIPT_LEAF,"oyku.json")}
    blender=shutil.which("blender")
    godot=shutil.which("godot")
    assert blender and godot
    def command(name):
        return [sys.executable,"-B",str(SCRIPTS/name)]
    project,studio=generate_project(art,out,command,blender,godot)
    legacy=inventory(studio)
    assert {"karakterler/derin-kurgu.tscn","karakterler/gece-ardic.tscn","mekanlar/p0001-hangar.tscn","mekanlar/p0001-cati.tscn"}<=legacy.keys()
    studio_sha=sha(studio/RECEIPT_NAME)
    tool=command("story_actor_godot_preview.py")
    fields=["--sanat",str(art),"--sanat-onayi",RECEIPT_SHA,"--proje",str(project),"--godot-teslimi",str(studio),
            "--teslim-onayi",studio_sha]
    fields+=["--karakter","derin-kurgu","--sahne","p0001-hangar"]
    plan=out/"onayli-ayrik-inceleme.json"
    plan.write_bytes(run([*tool,"goster",*fields],out,"04-goster"))
    view=json.loads(plan.read_bytes())
    assert view["hedef_baglami"]["sahne_kimligi"]=="p0001-hangar"
    assert view["hedef_baglami"]["var_olan_karakter"]["sha256"]==legacy["karakterler/derin-kurgu.tscn"]
    assert view["inceleme"]["kemik_sayisi"]==53 and not view["inceleme"]["animasyon_klipleri"]
    approvals=["--plan",str(plan),"--onay",sha(plan)]
    assert run([*tool,"dogrula",*fields,*approvals],out,"05-dogrula")==plan.read_bytes()
    target=out/"ayrik-onizleme"
    create=[*approvals,"--cikti",str(target)]
    run([*tool,"hazirla",*fields,*create[:-1],str(studio)],out,"ret-original-root",expect=1,token="üstüne yazılamaz")
    run([*tool,"hazirla",*fields[:-3],"gece-ardic",*fields[-2:],*create],
        out,"ret-yanlis-rol",expect=1,token="onaylı tek Derin")
    run([*tool,"hazirla",*fields[:-1],"p0001-cati",*create],
        out,"ret-yanlis-dilim",expect=1,token="inceleme yeri yok")
    stale=out/"eski-plan.json"
    stale_value={**view,"politika_sha256":"0"*64}
    stale.write_bytes(encode(stale_value))
    run([*tool,"hazirla",*fields,"--plan",str(stale),"--onay",sha(stale),"--cikti",str(target)],
        out,"ret-eski-politika",expect=1,token="eski onay kullanılamaz")
    extra=art/"fazladan-malzeme.txt"
    extra.write_text("Bu dosya onaylı sanat kapsamının dışındadır.")
    run([*tool,"hazirla",*fields,*create],out,"ret-fazladan-dosya",expect=1,token="izin listesi")
    extra.unlink()
    model=art/"karakter.glb"
    original=model.read_bytes()
    # Valid GLB with a different material bit-pattern still must not enter this profile.
    foreign=original.replace(b'"metallicFactor":0',b'"metallicFactor":1',1)
    assert len(foreign)==len(original) and foreign!=original
    model.write_bytes(foreign)
    run([*tool,"hazirla",*fields,*create],out,"ret-degisen-glb",expect=1,token="kesin yerel dosya izi")
    model.write_bytes(original)
    room=studio/"mekanlar/p0001-hangar.tscn"
    old_room=room.read_bytes()
    try:
        room.write_bytes(old_room+b"\n")
        run([*tool,"hazirla",*fields,*create],out,"ret-degisen-proje-dilimi",expect=1,token="artık eşleşmiyor")
    finally: room.write_bytes(old_room)
    assert not target.exists() and inventory(studio)==legacy
    assert run([*tool,"hazirla",*fields,*create],out,"06-hazirla")==plan.read_bytes()
    assert {file.name for file in target.iterdir()}=={"project.godot","karakter.glb",OVERLAY_LEAF}
    assert sha(target/"karakter.glb")==ASSETS["karakter.glb"][1]
    run([*tool,"hazirla",*fields,*create],out,"ret-mevcut-onizleme",expect=1,token="üzerine yazılmaz")
    assert run([*tool,"dogrula",*fields,*approvals,"--ayrik",str(target)],out,"06-ayrik-dogrula")==plan.read_bytes()
    stub=target/"project.godot"
    original_stub=stub.read_bytes()
    try:
        stub.write_bytes(original_stub+b"; Deneme degisikligi\n")
        run([*tool,"dogrula",*fields,*approvals,"--ayrik",str(target)],
            out,"ret-degisen-ayrik-proje",expect=1,token="kesin yerel dosya izi")
    finally: stub.write_bytes(original_stub)
    twin=out/"ayrik-tekrar"
    run([*tool,"hazirla",*fields,*create[:-1],str(twin)],out,"06-tekrar")
    assert inventory(twin)==inventory(target), "Aynı salt görsel onay aynı ayrık dosyaları üretmeli."
    # Manual stock-engine probe only in the new detached scene. This runner
    # never opens the original project nor any script carried by an asset file.
    run([godot,"--headless","--path",str(target),"--script",str(CORE/"tests/probe_story_actor_recipe_godot.gd"),
         "--",str(target/"karakter.glb"),str(target)],out,"07-godot-ayrik",local=False,
        token="AURA_ONE_RECIPE_OFFLINE_GODOT_OK: 9 ag, 53 kemik, 7 mimik")
    proof=json.loads((target/"godot-yerel-kanit.json").read_bytes())
    assert sorted(proof["mimik"])==view["inceleme"]["mimikler"]
    assert (target/"karakter.tscn").stat().st_size>100_000
    assert source_files=={leaf:sha(source/leaf) for leaf in source_files}
    assert inventory(studio)==legacy and verify_project_receipt(studio,studio_sha)["karakter_sayisi"]==2
    print("AURA_ONE_ACTOR_GODOT_PREVIEW_OK:",sha(plan),sha(target/"karakter.glb"),
          len(proof["kemikler"]),len(proof["mimik"]),len(legacy),"unchanged original files")


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--sanat",required=True,type=Path)
    cli.add_argument("--cikti",required=True,type=Path)
    verify(cli.parse_args())
