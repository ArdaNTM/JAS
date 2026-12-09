"""One private repeatable run of approved source geometry, fixed views and native playback."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

from verify_story_portrait_review_sheets import VIEWS, verify_native, silhouettes
from verify_story_portrait_studio import snapshot
from story_portrait_review_sheets_png import HEIGHT, WIDTH, read_rgb

TESTS=Path(__file__).resolve().parent
SCRIPTS=TESTS.parent/"scripts"
PNG_FILES=tuple(row[1] for row in VIEWS)


def launch(args,logfile,environment,expect,timeout=140):
    with logfile.open("xb") as writer:
        result=subprocess.run(args,stdin=subprocess.DEVNULL,stderr=subprocess.STDOUT,stdout=writer,
                              env=environment,timeout=timeout,check=False)
    if logfile.stat().st_size>24*1024*1024:
        raise ValueError(f"{logfile.name}: beklenenden büyük doğrulama kaydı.")
    raw=logfile.read_text(encoding="utf-8",errors="replace")
    if result.returncode or expect not in raw or "SCRIPT ERROR:" in raw:
        raise RuntimeError(f"{logfile.name}: beklenen doğrulama bitmedi (kod {result.returncode}).")
    return raw


def mask(rgb):
    return frozenset(y*WIDTH+x for y,span in silhouettes(rgb).items() for x in span)


def agreement(first,second):
    union=len(first|second)
    if not union:
        raise ValueError("Boş görüntü biçim karşılaştırması sayılamaz.")
    return len(first&second)/union


def images(first,second,repeated):
    proofs=[]
    for name in PNG_FILES:
        blobs=[(folder/name).read_bytes() for folder in (first,second,repeated)]
        if len(set(hashlib.sha256(raw).digest() for raw in blobs[:2]))!=2:
            raise ValueError("Uydurulan saç yüzeyi önceki gerçek görüntüden ayırt edilemedi.")
        photos=[read_rgb(raw,WIDTH,HEIGHT) for raw in blobs]
        values=[mask(photo) for photo in photos]
        before_delta=agreement(values[0],values[1])
        replication=agreement(values[1],values[2])
        if before_delta<.94 or replication<.998:
            raise AssertionError(f"{name}: özgün sınır veya yinelenebilir kamera sonucu kaybı.")
        differences=sum((abs(a-b)>=14) for a,b in zip(b"".join(photos[0]),b"".join(photos[1]),strict=True))
        proofs.append({"kare":name,"eskiyle_siluet":round(before_delta,5),"tekrar_silueti":round(replication,5),
                       "renk_bileseni_farki":differences})
    if not any(row["renk_bileseni_farki"]>WIDTH*4 for row in proofs):
        raise AssertionError("Dosya izi değişti ama ölçülebilir gerçek portre farkı yok.")
    return proofs


def review(before,after,story,target,folder,blender,godot):
    if (before.resolve()==after.resolve() or before.is_symlink() or after.is_symlink() or
        any(folder.resolve().is_relative_to(root.resolve()) for root in (before,after))):
        raise ValueError("İki farklı yerel onay kaynağı ve dışında yeni bir çalışma dizini gerekli.")
    sources=tuple(snapshot(root) for root in (before,after))
    story_sha=hashlib.sha256(story.read_bytes()).hexdigest()
    folder.mkdir()
    temp=folder/"ortam"
    temp.mkdir()
    env={**os.environ,"XDG_DATA_HOME":str(temp),"XDG_CONFIG_HOME":str(temp),"XDG_CACHE_HOME":str(temp),
         "PYTHONIOENCODING":"utf-8"}
    geometry=launch([blender,"-b","-t","2","--factory-startup","--disable-autoexec","--python-exit-code","1",
                     "--python",str(TESTS/"verify_story_hair_attachment_blender.py"),"--",
                     str(before),str(after),target],folder/"01-geometri.log",env,"AURA_HAIR_ATTACHMENT_SOLID_OK")
    physical=json.loads(next(row.split(" ",1)[1] for row in geometry.splitlines()
         if row.startswith("AURA_HAIR_ATTACHMENT_SOLID_OK ")))
    rendered=[]
    for source,name in [(before,"eski-portre"),(after,"yeni-portre"),(after,"tekrar-yeni")]:
        exact=folder/name
        # The real production contact sheet command always writes into an
        # isolated directory and verifies the exact held source package.
        verify_native(source,story,target,exact,blender)
        rendered.append(exact/"yeniden-acilan")
    shape=images(*rendered)
    output=folder/"uretilen"
    launch([sys.executable,"-B",str(SCRIPTS/"story_godot_export.py"),"--paket",str(after),"--godot",godot,
            "--cikti",str(output)],folder/"02-godot-aktar.log",env,"Düzenlenebilir Godot projesi doğrulandı")
    observed=snapshot(output,project=True)
    relocated=folder/"bagimsiz"
    output.rename(relocated)
    check=[godot,"--headless","--path",str(relocated),"--script",str(TESTS/"verify_story_hair_attachment_godot.gd")]
    if target=="su":check.extend(("--","--su"))
    launch(check,folder/"03-godot-incele.log",env,"AURA_HAIR_ATTACHMENT_GODOT_OK")
    if sources!=tuple(snapshot(root) for root in (before,after)) or snapshot(relocated,project=True)!=observed:
        raise AssertionError("Asıl girdi veya düzenlenebilir yerel teslim inceleme sırasında değişti.")
    if hashlib.sha256(story.read_bytes()).hexdigest()!=story_sha:
        raise AssertionError("Onaylı öykü inceleme sırasında değişti.")
    return {"profil":"sac-yuzey-yerlesimi-1","karakter":target,"oyku_sha256":story_sha,
            "yerel_geometri":physical,"siluetler":shape,"bagimsiz_godot_dosyalari":len(observed),
            "sinir":"Sabit ışıkla gerçek Blender CPU; Godot yerel ağ ve pose denetimi; fiziksel Windows testi değil."}


def main():
    cli=argparse.ArgumentParser(description="Onaylı önce/sonra saç yapısını gerçek Blender ve Godot ile doğrula.")
    cli.add_argument("--once",type=Path,required=True)
    cli.add_argument("--sonra",type=Path,required=True)
    cli.add_argument("--oyku",type=Path,required=True)
    cli.add_argument("--karakter",choices=("ipek","su"),default="ipek")
    cli.add_argument("--cikti",type=Path,required=True)
    cli.add_argument("--blender",default="blender")
    cli.add_argument("--godot",default="godot")
    options=cli.parse_args()
    blender,godot=shutil.which(options.blender),shutil.which(options.godot)
    if not blender or not godot:
        cli.exit(2,"Mevcut yerel Blender ve Godot gerekli; kurulum yapılmadı.\n")
    try:
        result=review(options.once.absolute(),options.sonra.absolute(),options.oyku.absolute(),options.karakter,
                      options.cikti.absolute(),blender,godot)
    except (OSError,ValueError,TypeError,KeyError,AssertionError,RuntimeError,subprocess.SubprocessError) as error:
        cli.exit(2,f"{error}\n")
    print("AURA_HAIR_ATTACHMENT_AB_OK",json.dumps(result,ensure_ascii=False))


if __name__=="__main__":
    main()
