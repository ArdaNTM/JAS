"""One private A/B receipt over reviewed local Blender and Godot packages.

The same fictional actor must be present in two previously approved exports.
This script does not use a model or network, cannot write into either input,
and never opens project code from those source folders. PNGs are opt-in local
Blender views; Godot checks the true portable scene, not rendered pixels.
"""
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

from verify_story_portrait_studio import CORE, snapshot as prior_snapshot

TESTS = Path(__file__).resolve().parent
SCRIPTS = CORE / "scripts"
MAX_BYTES = 96 * 1024**2
RENDER_NAMES = tuple(f"{stage}-{side}.png" for stage in ("once","sonra") for side in ("l","r"))
PNG_SIGNATURE=bytes.fromhex("89504e470d0a1a0a")


def digest(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def package_receipt(path:Path) -> str:
    manifest=path/"manifest.json"
    if not stat.S_ISREG(manifest.lstat().st_mode) or not 1<=manifest.stat().st_size<=64_000:
        raise ValueError("Kaynak manifesti bağlı olmayan sınırlı bir yerel dosya olmalı.")
    return digest(manifest.read_bytes())


def execute(args:list[str], logfile:Path, environment:dict, flag:str, timeout:int=150)->str:
    with logfile.open("xb") as target:
        result=subprocess.run(args,stdin=subprocess.DEVNULL,stderr=subprocess.STDOUT,stdout=target,
                              timeout=timeout,check=False,env=environment)
    if logfile.stat().st_size>MAX_BYTES:
        raise ValueError(f"{logfile.name}: doğrulama kaydı boyut sınırı dışında.")
    text=logfile.read_text(encoding="utf-8",errors="replace")
    if result.returncode or "SCRIPT ERROR:" in text or flag not in text:
        raise RuntimeError(f"{logfile.name}: doğrulanmış beklenen aşama tamamlanmadı (kod {result.returncode}).")
    return text


def distinct_images(folder:Path)->dict[str,str]:
    results={}
    for name in RENDER_NAMES:
        path=folder/name
        if not stat.S_ISREG(path.lstat().st_mode) or not 2000<path.stat().st_size<4*1024**2:
            raise ValueError("Karşılaştırma görüntüsü normal PNG sınırlarına uymuyor.")
        raw=path.read_bytes()
        if raw[:8]!=PNG_SIGNATURE or raw[16:24]!=bytes.fromhex("000001e0000001e0"):
            raise ValueError("Karşılaştırma çıktısı 480 piksel yerel Cycles görüntüsü olmalı.")
        results[name]=digest(raw)
    if len(set(results.values()))!=len(RENDER_NAMES):
        raise ValueError("Aynı görüntü iki farklı yan ve sürüm olarak sayılmaz.")
    return results


def prove(before:Path,after:Path,work:Path,blender:str,godot:str,*,render:bool=False):
    if (before.resolve()==after.resolve() or before.is_symlink() or after.is_symlink() or
        any(work.resolve().is_relative_to(root.resolve()) for root in (before,after))):
        raise ValueError("İki ayrı sınırlı girdi ve dışında yeni bir çalışma dizini kullan.")
    originals=tuple(prior_snapshot(path) for path in (before,after))
    manifests=[package_receipt(path) for path in (before,after)]
    work.mkdir(parents=False)
    home=work/"yerel-ortam"
    home.mkdir()
    env={**os.environ,"XDG_DATA_HOME":str(home),"XDG_CONFIG_HOME":str(home),
         "PYTHONIOENCODING":"utf-8"}
    artist=[blender,"-b","-t","2","--factory-startup","--disable-autoexec","--python-exit-code","1",
            "--python",str(TESTS/"verify_story_ear_craft_blender.py"),"--",str(before),str(after),"ipek"]
    frames=work/"ozel-blender-kareleri"
    if render:
        frames.mkdir()
        artist.append(str(frames))
    art_output=execute(artist,work/"01-blender.log",env,"AURA_EAR_ART_OK",240)
    line=next(row for row in art_output.splitlines() if row.startswith("AURA_EAR_ART_OK"))
    raw_metrics=line.split(" ipek ",1)[1]
    result,tuck=raw_metrics.split(" scalp vertices tucked ",1)
    playback=[]
    for i,source in enumerate((before,after)):
        stage=work/f"uretilen-{i}"
        execute([sys.executable,"-B",str(SCRIPTS/"story_godot_export.py"),"--paket",str(source),
                 "--godot",godot,"--cikti",str(stage)],work/f"02-aktar-{i}.log",env,"Düzenlenebilir Godot projesi doğrulandı")
        on_disk=prior_snapshot(stage,project=True)
        project=work/f"bagimsiz-proje-{i}"
        stage.rename(project)
        action=[godot,"--headless","--path",str(project),"--script",str(TESTS/"verify_story_ear_craft_godot.gd")]
        if i==0:action.extend(("--","--arsiv"))
        execute(action,work/f"03-incele-{i}.log",env,"AURA_EAR_GODOT_OK")
        if prior_snapshot(project,project=True)!=on_disk:
            raise AssertionError("Yakın inceleme düzenlenebilir başka projeyi yazdı.")
        playback.append(len(on_disk))
    if originals!=tuple(prior_snapshot(path) for path in (before,after)):
        raise AssertionError("Onaylı kaynak Blender veya GLB girdisi değişti.")
    return {
        "surum":1,"karakter":"ipek","bld_girdi_izleri":manifests,
        "iki_yerel_kabuk":json.loads(result),"geri_cekilen_sac_noktasi":int(tuck),
        "bagimsiz_godot_dosyalari":playback,
        "ozel_blender_kareleri":distinct_images(frames) if render else {},
        "sinir":"Godot başsız gerçek sahne doğrulaması; fiziksel Windows/görüntülü kullanıcı kabulü değil.",
    }


def main() -> None:
    cli=argparse.ArgumentParser(description="İpek’in onaylı yerel kulak işçiliğini gerçek Blender/Godot ile denetle.")
    cli.add_argument("--once",type=Path,required=True)
    cli.add_argument("--sonra",type=Path,required=True)
    cli.add_argument("--cikti",type=Path,required=True)
    cli.add_argument("--ozel-kareler",action="store_true",help="Yalnız yerel 480 piksel Blender karşılaştırması hazırla.")
    cli.add_argument("--blender",default="blender")
    cli.add_argument("--godot",default="godot")
    options=cli.parse_args()
    blender,godot=shutil.which(options.blender),shutil.which(options.godot)
    if not blender or not godot:
        cli.exit(2,"Mevcut yerel Blender ve Godot araçları gerekli; kurulum yapılmadı.\n")
    try:
        evidence=prove(options.once.absolute(),options.sonra.absolute(),options.cikti.absolute(),blender,godot,
                       render=options.ozel_kareler)
    except (OSError,ValueError,TypeError,KeyError,AssertionError,RuntimeError,subprocess.SubprocessError) as error:
        cli.exit(2,f"{error}\n")
    print(json.dumps(evidence,ensure_ascii=False))


if __name__=="__main__":
    main()
