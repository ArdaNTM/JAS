"""Reopen an approved, device-free story camera montage in real Blender and Godot."""

from __future__ import annotations

import argparse
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / "core/scripts"
TESTS = ROOT / "core/tests"
SOURCE = TESTS / "fixtures/son-seferin-isigi.json"
MAX_RECEIPT = 8192


def approved_bytes(path: Path, expected: str) -> bytes:
    if not re.fullmatch(r"[a-f0-9]{64}", expected):
        raise ValueError("Mizansen izini 64 küçük onaltılık basamakla belirt.")
    before = path.lstat()
    if not stat.S_ISREG(before.st_mode) or not 1 <= before.st_size <= MAX_RECEIPT:
        raise ValueError("Sonlu, normal bir JSON mizansen dosyası gerekir.")
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_BINARY", 0)
    with os.fdopen(os.open(path, flags), "rb") as stream:
        if not os.path.samestat(before, os.fstat(stream.fileno())):
            raise ValueError("Mizansen dosyası okunurken değişti.")
        data = stream.read(MAX_RECEIPT + 1)
    if len(data) != before.st_size or not hmac.compare_digest(hashlib.sha256(data).hexdigest(), expected):
        raise ValueError("Mizansen dosyasının onay izi eşleşmiyor.")
    return data


def run(argv: list[str], cwd: Path, env: dict[str, str], marker: str | None = None) -> str:
    completed = subprocess.run(argv, cwd=cwd, env=env, stdin=subprocess.DEVNULL,
                               stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                               timeout=120, check=False, encoding="utf-8", errors="replace")
    if completed.returncode:
        # Keep test output descriptive without copying private paths.
        status = f"çıkış kodu {completed.returncode}"
        details = completed.stdout.replace(str(cwd), "(geçici çıktı)").replace(str(ROOT), "(AURA)")
        raise RuntimeError(status + ":\n" + details[-1800:])
    if marker is not None:
        proof = [line for line in completed.stdout.splitlines() if line.startswith(marker)]
        if len(proof) != 1:
            raise RuntimeError("Beklenen bağımsız doğrulama sonucu alınamadı: " + marker)
        return proof[0]
    return completed.stdout


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mizansen", type=Path, required=True, help="Yerel test için açıkça seçilen kamera kurgusu.")
    parser.add_argument("--onay", required=True, help="Tarayıcının gösterdiği tam mizansen SHA-256 izi.")
    args = parser.parse_args()
    try:
        # Snapshot the exact approved bytes once. Neither native program opens
        # the caller's file or any source path referenced by the document.
        raw = approved_bytes(args.mizansen, args.onay)
        blender, godot = (shutil.which(name) for name in ("blender", "godot"))
        if not blender or not godot:
            raise RuntimeError("Kurulu Blender ve Godot komutları gerekli; hiçbir şey yüklenmedi.")
        expected_story = hashlib.sha256(SOURCE.read_bytes()).hexdigest()
        with tempfile.TemporaryDirectory(prefix="aura-kamera-kurgusu-") as directory:
            scratch = Path(directory)
            receipt = scratch / "onayli-mizansen.json"
            receipt.write_bytes(raw)
            package, game = scratch / "blender-paketi", scratch / "godot-paketi"
            env = {**os.environ, "XDG_DATA_HOME": str(scratch / "godot-veri"), "XDG_CACHE_HOME": str(scratch / "onbellek")}
            cli = [sys.executable, "-B", str(SCRIPTS / "story_narrative_review.py")]
            options = ["--plan", str(SOURCE), "--mizansen-plani", str(receipt)]
            run([*cli, "goster", *options], scratch, env)
            run([*cli, "uret", *options, "--onay", expected_story, "--mizansen-onayi", args.onay,
                 "--ayrintili-mekan", "--cikti", str(package), "--blender", blender], scratch, env)
            mesh = run([blender, "-b", "-t", "2", "--factory-startup", "--disable-autoexec",
                        "--python-exit-code", "1", "--python", str(TESTS / "verify_story_cuts_blender.py"), "--", str(package)],
                       scratch, env, "AURA_CUTS_OK:")
            run([sys.executable, "-B", str(SCRIPTS / "story_godot_export.py"),
                 "--paket", str(package), "--cikti", str(game), "--godot", godot], scratch, env)
            engine = run([godot, "--headless", "--path", str(game), "--script", str(TESTS / "verify_story_cuts_godot.gd")],
                         scratch, env, "AURA_GODOT_OK:")
            summary = {"mizansen_sha256": args.onay, "oyku_sha256": expected_story,
                       "blender_ve_glb": mesh, "godot": engine}
            print(json.dumps(summary, ensure_ascii=False))
    except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as exc:
        print(f"Yerel kamera kurgusu doğrulanmadı: {exc}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
