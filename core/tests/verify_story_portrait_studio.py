"""Prove private portrait review of two local exports with stock Blender and Godot.

The Blender packages are read-only inputs. A standalone Godot export is moved
before review, and hashes of the original and copied assets must not change.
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

CORE = Path(__file__).resolve().parents[1]
SCRIPT = CORE / "scripts"
HERE = Path(__file__).resolve().parent
RENDER_NAMES = ("önce-yuz.png", "önce-profil.png", "sonra-yuz.png", "sonra-profil.png")
MAX_PACKAGE_ASSET = 128 * 1024**2
MAX_FILES = 280
EXPORTED_EXTENSIONS = {".godot", ".tscn", ".gd", ".json", ".import", ".gdignore", ".uid"}
PNG_SIGNATURE = bytes.fromhex("89504e470d0a1a0a")


def digest(path: Path, limit: int = MAX_PACKAGE_ASSET) -> str:
    mode = path.lstat().st_mode
    if not stat.S_ISREG(mode) or not 0 < path.stat().st_size <= limit:
        raise ValueError(f"Sınırların içinde yerel dosya gerekli: {path.name}")
    result = hashlib.sha256()
    remaining = limit
    with path.open("rb") as stream:
        while chunk := stream.read(65536):
            remaining -= len(chunk)
            if remaining < 0:
                raise ValueError("Doğrulanan varlık işlem sırasında boyut sınırını aştı.")
            result.update(chunk)
    return result.hexdigest()


def snapshot(root: Path, *, project: bool = False) -> dict[str, str]:
    if not root.is_dir() or root.is_symlink():
        raise ValueError("Yerel, bağlantısız bir paket klasörü seç.")
    results = {}
    for here, folders, names in os.walk(root, followlinks=False):
        for folder in folders[:]:
            if (Path(here) / folder).is_symlink():
                raise ValueError("Pakette sembolik klasör kullanılamaz.")
            if project and folder == ".godot":
                folders.remove(folder)  # Known engine-generated caches are not authored assets.
            if project and folder == "incoming":
                raise ValueError("Oynatılabilir projede kaynak içe aktarma dizini kalmamalı.")
        for name in sorted(names):
            p = Path(here) / name
            if len(results) >= MAX_FILES:
                raise ValueError("Deneme paketi için dosya sayısı sınırı aşıldı.")
            if project and p.suffix not in EXPORTED_EXTENSIONS:
                raise ValueError(f"Bağımsız projede beklenmeyen dosya: {p.name}")
            results[p.relative_to(root).as_posix()]=digest(p)
    if not results:
        raise ValueError("Boş paket doğrulanamaz.")
    return results


def validate_approved_pair(paths: tuple[Path, Path], snapshots: tuple[dict,dict], actor: str) -> str:
    file_names = {f"karakter-{actor}.{suffix}" for suffix in ("glb","blend")}
    if not all("manifest.json" in snapshot and file_names <= snapshot.keys() for snapshot in snapshots):
        raise ValueError("Seçilen karakterin hem düzenlenebilir Blender hem GLB kaydı iki pakette de gerekli.")
    sources = []
    for package, observed in zip(paths,snapshots,strict=True):
        manifest = package / "manifest.json"
        digest(manifest,64_000)
        row = json.loads(manifest.read_bytes())
        sources.append(row.get("brief_sha256"))
        character = [item for item in row["characters"] if item.get("id")==actor]
        if len(character)!=1:
            raise ValueError("İki pakette de yalnız bir eşleşen karakter bulunmalı.")
        for kind in ("blend","glb"):
            evidence = character[0]["files"][kind]
            target = f"karakter-{actor}.{kind}"
            if evidence.get("file") != target or evidence.get("sha256") != observed[target]:
                raise ValueError(f"Seçilen karakterin {kind} kaydı paket bildirimiyle eşleşmiyor.")
    if not sources[0] or sources[0]!=sources[1] or any(snapshots[0][name]==snapshots[1][name] for name in file_names):
        raise ValueError("Aynı öyküye ait, farklı iki gerçek karakter çıktısı gerekli.")
    return sources[0]


def run(args: list[str], logging: Path, expected: str, env: dict) -> None:
    with logging.open("xb") as captured:
        outcome=subprocess.run(args,stdout=captured,stderr=subprocess.STDOUT,env=env,timeout=420)
    digest(logging,4*1024**2)
    raw=logging.read_bytes()
    if outcome.returncode or expected.encode() not in raw or b"SCRIPT ERROR:" in raw:
        raise RuntimeError(f"Yerel onay başarısız: {logging.name}, kod {outcome.returncode}.")


def capture_study(before:Path,after:Path,work:Path,blender:str,godot:str) -> dict:
    if before.resolve()==after.resolve() or any(work.resolve().is_relative_to(p.resolve()) for p in (before,after)):
        raise ValueError("Önce ve sonra kaynakları ile çalışma dizini ayrı olmalı.")
    snapshots=(snapshot(before),snapshot(after))
    story=validate_approved_pair((before,after),snapshots,"ipek")
    work.mkdir(parents=False)
    images=work/"portre-calisma-kareleri"
    images.mkdir()
    data=work/"engine-cache"
    data.mkdir()
    env={**os.environ,"XDG_DATA_HOME":str(data),"XDG_CONFIG_HOME":str(data),"PYTHONIOENCODING":"utf-8"}
    run([blender,"-b","-t","2","--factory-startup","--disable-autoexec","--python-exit-code","1",
         "--python",str(HERE/"verify_story_nose_profile_blender.py"),"--",str(before),str(after),"ipek",str(images)],
        work/"01-blender.log","AURA_NOSE_NATIVE_OK:",env)
    image_hashes={}
    for name in RENDER_NAMES:
        file=images/name
        image_hashes[name]=digest(file,4*1024**2)
        with file.open("rb") as native:
            png=native.read(24)
        if png[:8]!=PNG_SIGNATURE or png[16:24]!=bytes.fromhex("000001e0000001e0"):
            raise ValueError("Blender çıktısı beklenen boyutta çalışma karesi değil.")
    if len(set(image_hashes.values()))!=len(RENDER_NAMES):
        raise ValueError("Aynı görüntü farklı açı veya farklı yüz ölçüsü sayılmaz.")
    project=work/"uretilen-deneme"
    run([sys.executable,"-B",str(SCRIPT/"story_godot_export.py"),
         "--paket",str(after),"--cikti",str(project),"--godot",godot],
        work/"02-godot-disa-aktar.log","Düzenlenebilir Godot projesi doğrulandı",env)
    copied=snapshot(project,project=True)
    for name in ("portrait_light_study.gd","portrait_studio_controls.gd","review.gd","karakterler/ipek.tscn","project.godot"):
        if name not in copied:
            raise ValueError(f"Yeniden açılabilir projede gerekli öğe eksik: {name}")
    relocated=work/"yeniden-acilan-portre"
    project.rename(relocated)
    run([godot,"--headless","--path",str(relocated),"--script",str(HERE/"verify_story_portrait_studio.gd")],
        work/"03-godot-portre-incele.log","AURA_GODOT_PORTRAIT_STUDIO_OK:",env)
    if snapshot(relocated,project=True)!=copied or snapshots!=(snapshot(before),snapshot(after)):
        raise AssertionError("İnceleme yayımlanmış proje veya kaynak girdileri değiştirdi.")
    return {"surum":1,"oyku_sha256":story,"karakter":"ipek","blender_kareleri":image_hashes,
            "godot_dosyalari":len(copied),"godot_incelemesi":"yerel-sahne-ve-denetim",
            "sinir":"Godot başsız çalışma testi; GPU görüntüsü veya kullanıcı kabulü değil."}


def main() -> None:
    parser=argparse.ArgumentParser(description="Yerel İpek portresini Blender/Godot ile bağımsız doğrula.")
    parser.add_argument("--once",type=Path,required=True)
    parser.add_argument("--sonra",type=Path,required=True)
    parser.add_argument("--cikti",type=Path,required=True)
    parser.add_argument("--blender",default="blender")
    parser.add_argument("--godot",default="godot")
    options=parser.parse_args()
    blender,godot=shutil.which(options.blender),shutil.which(options.godot)
    if not blender or not godot:
        parser.exit(2,"Yerel Blender ve Godot çalıştırıcılarını seç.\n")
    try:
        receipt=capture_study(options.once.absolute(),options.sonra.absolute(),options.cikti.absolute(),blender,godot)
    except (OSError,ValueError,TypeError,KeyError,AssertionError,RuntimeError,subprocess.SubprocessError) as error:
        parser.exit(2,f"{error}\n")
    print(json.dumps(receipt,ensure_ascii=False))


if __name__=="__main__":
    main()
