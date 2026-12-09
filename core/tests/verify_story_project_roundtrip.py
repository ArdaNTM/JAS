"""Reproduce the two-part native proof using only the owned local test fixture."""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from test_story_cast_project import CORE, encode, project

SCRIPTS = CORE / "scripts"


def _local(command: list[str], folder: Path, timeout: int) -> None:
    with tempfile.TemporaryDirectory(prefix="ortam-", dir=folder) as home:
        env = os.environ.copy()
        for key in ("HOME", "XDG_DATA_HOME", "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "APPDATA", "LOCALAPPDATA"):
            env[key] = str(Path(home) / key.lower())
        finished = subprocess.run(
            command, env=env, stdin=subprocess.DEVNULL, capture_output=True,
            encoding="utf-8", errors="replace", timeout=timeout, check=False,
        )
        if finished.returncode:
            raise RuntimeError(f"Yerel adım başarısız ({command[2]}):\n{finished.stdout[-2300:]}\n{finished.stderr[-2300:]}")


def _sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def verify(output: Path, *, blender: str, godot: str) -> dict:
    output.mkdir(mode=0o700, exist_ok=False)
    intended = project(30)
    original = output/"ornek-oyku.json"
    original.write_bytes(encode(intended))
    approved = _sha(original)
    plans = output/"plans"
    python = [sys.executable, "-B"]
    _local([*python, str(SCRIPTS/"story_cast_project.py"), "paketle", "--plan", str(original),
            "--onay", approved, "--cikti", str(plans)], output, 20)
    _local([*python, str(SCRIPTS/"story_cast_project.py"), "dogrula", "--plan", str(original),
            "--onay", approved, "--paketler", str(plans)], output, 20)
    index = json.loads((plans/"kadro-dizini.json").read_bytes())
    assert index["karakter_sayisi"] == 30 and index["kaynak_sha256"] == approved
    assert [row["karakter_sayisi"] for row in index["paketler"]] == [25, 5]
    assert index["mekanlar"][0]["paketler"] == [1, 2]

    def render(record):
        number = record["sira"]
        source = plans/record["dosya"]
        assert _sha(source) == record["sha256"]
        package = output/f"meshes-{number}"
        _local([*python, str(SCRIPTS/"story_narrative_review.py"), "uret", "--plan", str(source),
                "--onay", record["sha256"], "--blender", blender, "--cikti", str(package)], output, 180)
        portable = output/f"godot-{number}"
        _local([*python, str(SCRIPTS/"story_godot_export.py"), "--paket", str(package),
                "--godot", godot, "--cikti", str(portable)], output, 120)
        assert not (portable/"incoming").exists() and (portable/"project.godot").is_file()
        generated = json.loads((portable/"aura-story.json").read_bytes())
        assert generated["manifest_sha256"] == _sha(package/"manifest.json")
        ids = [row["id"] for row in generated["characters"]]
        assert len(ids) == record["karakter_sayisi"]
        assert set(ids) == {child.stem for child in (portable/"karakterler").glob("*.tscn")}
        for actor in ids:
            assert (package/f"karakter-{actor}.blend").stat().st_size > 2000
            with (package/f"karakter-{actor}.glb").open("rb") as stream:
                assert stream.read(4) == b"glTF"
        return {"actors": ids, "manifest_sha256": generated["manifest_sha256"]}

    with ThreadPoolExecutor(max_workers=2) as pool:
        evidence = list(pool.map(render, index["paketler"]))
    actual = [actor for receipt in evidence for actor in receipt["actors"]]
    assert actual == [row["id"] for row in intended["characters"]] and len(set(actual)) == 30
    return {"source_sha256": approved, "index_sha256": _sha(plans/"kadro-dizini.json"),
            "packages": evidence, "joint_world_built": False}


def main():
    parser = argparse.ArgumentParser(description="30 özgün örnek kişiyi iki yerel Blender/Godot paketinde doğrula.")
    parser.add_argument("--cikti", type=Path, required=True)
    parser.add_argument("--blender", default="blender")
    parser.add_argument("--godot", default="godot")
    args = parser.parse_args()
    blender = shutil.which(args.blender)
    godot = shutil.which(args.godot)
    if not blender or not godot:
        parser.exit(2, "Kurulu yerel Blender ve Godot çalıştırıcıları gerekli. Kurulum yapılmadı.\n")
    checked = verify(args.cikti.absolute(), blender=blender, godot=godot)
    print("AURA_STORY_PROJECT_ROUNDTRIP_OK", json.dumps(checked, ensure_ascii=False))


if __name__ == "__main__":
    main()
