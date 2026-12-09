"""Reproduce the reviewed bundle → Blender → one native Godot studio proof."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from verify_story_project_roundtrip import CORE, verify

SCRIPT = CORE/"scripts"/"story_project_godot.py"
GDSCRIPT = CORE/"tests"/"verify_story_project_godot.gd"


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def run(output: Path, blender: str, godot: str) -> None:
    output.mkdir(mode=0o700,exist_ok=False)
    history=output/"fixtures"
    old=verify(history,blender=blender,godot=godot)
    source=history/"plans"/"proje-kaynagi-onayli.json"
    app=output/"studio"
    call=[sys.executable,"-B",str(SCRIPT),"--plan",str(source),"--onay",sha(source),
          "--dizin",str(history/"plans"),"--godot",godot]
    for ordinal in (1,2):
        folder=history/f"meshes-{ordinal}"
        call.extend(["--paket",f"{ordinal}:{sha(folder/'manifest.json')}={folder}"])
    wrong=[*call,"--cikti",str(output/"unapproved")]
    wrong[wrong.index("--onay")+1]="0"*64
    blocked=subprocess.run(wrong, capture_output=True,timeout=20)
    assert blocked.returncode==1 and not (output/"unapproved").exists(), blocked.stdout
    completed=subprocess.run([*call,"--cikti",str(app)],capture_output=True,timeout=180,encoding="utf-8")
    assert completed.returncode==0,completed.stdout+completed.stderr
    result=json.loads((app/"aura-story.json").read_bytes())
    proof=json.loads((app/"aura-proje-aktarim-kaynagi.json").read_bytes())
    assert result["reviewed_project"]["original_rooms"]==3
    assert len(result["characters"])==30 and len(result["locations"])==4
    first=[x for x in result["locations"] if x["id"]=="oda-1"]
    assert {room["scene_id"] for room in first}=={"p0001-oda-1","p0002-oda-1"}
    assert len({room["project_room_sha256"] for room in first})==1
    assert [row["paket_sha256"] for row in proof["paketler"]]==[row["manifest_sha256"] for row in old["packages"]]
    for root in ("karakterler","mekanlar"):
        assert not any(file.is_symlink() for file in (app/root).iterdir())
    receipt=app/"aura-proje-dosyalari.json"
    checkout=[sys.executable,"-B",str(SCRIPT),"--dogrula",str(app),"--teslim-onayi",sha(receipt)]
    clean=subprocess.run(checkout,capture_output=True,encoding="utf-8",timeout=20)
    assert clean.returncode==0 and "Godot açılmadan" in clean.stdout,clean.stderr
    example=app/"karakterler/kisi-1.tscn"
    exact=example.read_bytes()
    example.write_bytes(exact+b"\n")
    blocked_edit=subprocess.run(checkout,capture_output=True,encoding="utf-8",timeout=20)
    assert blocked_edit.returncode==1 and "artık eşleşmiyor" in blocked_edit.stderr
    example.write_bytes(exact)
    # No incoming sources, approved native meshes, or standalone input
    # Godot projects available to satisfy references in this proof.
    history.rename(output/"offline-fixtures")
    with tempfile.TemporaryDirectory(prefix="aura-studio-runtime-") as home:
        import os
        env={**os.environ,"HOME":home,"XDG_DATA_HOME":home+"/data",
             "XDG_CACHE_HOME":home+"/cache","XDG_CONFIG_HOME":home+"/config"}
        for item in ("XDG_DATA_HOME","XDG_CACHE_HOME","XDG_CONFIG_HOME"):
            Path(env[item]).mkdir()
        proof_run=subprocess.run([godot,"--headless","--path",str(app),"--script",str(GDSCRIPT)],
                                 env=env,capture_output=True,encoding="utf-8",timeout=75)
        assert proof_run.returncode==0 and "AURA_PROJECT_GODOT_OK" in proof_run.stdout,proof_run.stdout+proof_run.stderr
    print(proof_run.stdout.strip())
    print("AURA_PROJECT_ARCHIVE_SHA",proof["proje_sha256"],proof["dizin_sha256"],result["manifest_sha256"])


def main():
    parser=argparse.ArgumentParser(description="30 örnek oyuncuyu bir yerel Godot projesinde tek tek aç.")
    parser.add_argument("--cikti",type=Path,required=True)
    parser.add_argument("--blender",default="blender")
    parser.add_argument("--godot",default="godot")
    args=parser.parse_args()
    blender=shutil.which(args.blender)
    godot=shutil.which(args.godot)
    if not blender or not godot:
        parser.exit(2,"Mevcut yerel Blender ve Godot araçları gerekli; kurulum yapılmadı.\n")
    run(args.cikti.absolute(),blender,godot)


if __name__=="__main__":
    main()
