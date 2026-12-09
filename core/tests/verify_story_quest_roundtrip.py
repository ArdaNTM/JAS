"""Run the actual browser-authored V3 export through local Blender and Godot.

Inputs are an already selected story and the two route files downloaded from
the small and large browser reviews. No model, network, device or installation
is started, and the fresh case directory is the only persistent output.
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
sys.path.insert(0, str(CORE / "scripts"))
from story_quest_route_plan import MAX_BYTES, V3_APPROVED_SOURCE


def sha(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def read_local(path: Path, limit: int) -> bytes:
    if not stat.S_ISREG(path.lstat().st_mode):
        raise ValueError("Yalnız normal yerel inceleme dosyaları kullanılabilir.")
    with path.open("rb") as stream:
        raw = stream.read(limit + 1)
    if not 0 < len(raw) <= limit:
        raise ValueError("Yerel inceleme dosyasının boyutu sınırı aşıyor veya dosya boş.")
    return raw


def check_run(args, capture: Path, expected: str, *, fail: bool = False, timeout=220) -> None:
    result = subprocess.run(args, capture_output=True, timeout=timeout,
                            env={**os.environ, "PYTHONIOENCODING": "utf-8"})
    raw = result.stdout + result.stderr
    capture.write_bytes(raw)
    if bool(result.returncode) != fail or expected.encode() not in raw:
        raise RuntimeError(f"Yerel adım beklenen sonucu vermedi: {capture.name} ({result.returncode}).")


def verify(story: Path, small: Path, large: Path, case: Path, blender: str, godot: str) -> dict:
    original = read_local(story, 32 * 1024)
    approved = read_local(small, MAX_BYTES)
    if approved != read_local(large, MAX_BYTES):
        raise ValueError("Dar ve geniş ekranda indirilen rota dosyaları aynı değil.")
    plan = json.loads(approved.decode("utf-8-sig"))
    if not isinstance(plan, dict) or plan.get("surum") != 3:
        raise ValueError("Oyuncu ve rehber konuşması içeren sürüm 3 rota seç.")
    story_sha, route_sha = sha(original), sha(approved)
    case.mkdir()
    snapshot, route = case / "oyku.json", case / V3_APPROVED_SOURCE
    snapshot.write_bytes(original)
    route.write_bytes(approved)
    package, project = case / "blender-paketi", case / "godot-projesi"
    review = [sys.executable, "-B", str(CORE / "scripts/story_narrative_review.py")]
    export = [sys.executable, "-B", str(CORE / "scripts/story_godot_export.py"),
              "--paket", str(package), "--godot", godot]
    route_options = ["--plan", str(snapshot), "--gorev-rotasi-plani", str(route)]
    check_run([*review, "goster", *route_options], case / "01-inceleme.log",
              f"Görev rotası onay izi: {route_sha}")

    def render(out: Path, digest: str):
        return [*review, "uret", *route_options, "--onay", story_sha, "--gorev-rotasi-onayi", digest,
                "--cikti", str(out), "--blender", blender, "--ayrintili-mekan"]
    wrong = case / "reddedilen-iz"
    other_digest = "0" * 64 if route_sha != "0" * 64 else "1" * 64
    check_run(render(wrong, other_digest), case / "02-yanlis-iz.log",
              "Görev rotası onay izi dosyayla eşleşmiyor.", fail=True)
    if wrong.exists():
        raise AssertionError("Yanlış onay izi üretim dizini oluşturdu.")
    check_run(render(package, route_sha), case / "03-blender-uretim.log", "Onaylı 3B öykü paketi hazır.")
    shipped = package / V3_APPROVED_SOURCE
    if read_local(shipped, MAX_BYTES) != approved:
        raise AssertionError("Blender paketi tarayıcıdan alınan onaylı baytları korumadı.")
    check_run([blender, "-b", "-t", "2", "--factory-startup", "--disable-autoexec", "--python-exit-code", "1",
               "--python", str(CORE / "tests/verify_story_quest_route_blender.py"), "--", str(package)],
              case / "04-blender-yeniden-ac.log", "AURA_QUEST_ROUTE_OK:")

    # Change valid authored content while leaving the approved digest, marker
    # extras and all portable meshes alone. The stock exporter must reject
    # this before creating any project, then accept the original exact bytes.
    manifest = package / "manifest.json"
    original_manifest = read_local(manifest, 64_000)
    modified = json.loads(original_manifest)
    spoken = next(row["sohbet"] for row in modified["local_quest_route"]["plan"]["adimlar"] if row.get("sohbet"))
    spoken["dogru"] = 1 - spoken["dogru"]
    try:
        manifest.write_bytes(json.dumps(modified, ensure_ascii=False).encode())
        rejected = case / "reddedilen-secenek"
        check_run([*export, "--cikti", str(rejected)], case / "05-degisen-secenek.log",
                  "Rehber konuşması bildirimde onaylı kaynak metinden farklı.", fail=True)
        if rejected.exists():
            raise AssertionError("Değiştirilen doğru cevap bir Godot projesi oluşturdu.")
    finally:
        manifest.write_bytes(original_manifest)
    try:
        shipped.write_bytes(approved + b"\n")
        rejected = case / "reddedilen-kaynak"
        check_run([*export, "--cikti", str(rejected)], case / "06-degisen-kaynak.log",
                  "Onaylı rehber konuşması kaynağı doğrulanamadı:", fail=True)
        if rejected.exists():
            raise AssertionError("İzi değişen kaynak bir Godot projesi oluşturdu.")
    finally:
        shipped.write_bytes(approved)

    check_run([*export, "--cikti", str(project)], case / "07-godot-paketle.log", "Düzenlenebilir Godot projesi doğrulandı")
    if (project / "incoming").exists():
        raise AssertionError("Doğrulama bağımsız paket üzerinde çalışmalı.")
    check_run([godot, "--headless", "--path", str(project), "--script",
               str(CORE / "tests/verify_story_quest_dialogue_godot.gd")],
              case / "08-godot-oyna.log", "AURA_GODOT_DIALOGUE_OK:")
    return {"oyku_sha256": story_sha, "rota_sha256": route_sha,
            "paket_bildirimi_sha256": sha(original_manifest), "duraklar": len(plan["adimlar"]),
            "rehber_konusmalari": sum(bool(item.get("sohbet")) for item in plan["adimlar"])}


def main():
    parser = argparse.ArgumentParser(description="Tarayıcıdaki onaylı konuşmalı rotayı Blender ve Godot’ta doğrula.")
    parser.add_argument("--oyku", type=Path, required=True)
    parser.add_argument("--dar-rota", type=Path, required=True)
    parser.add_argument("--genis-rota", type=Path, required=True)
    parser.add_argument("--cikti", type=Path, required=True)
    parser.add_argument("--blender", default="blender")
    parser.add_argument("--godot", default="godot")
    args = parser.parse_args()
    blender, godot = shutil.which(args.blender), shutil.which(args.godot)
    if not blender or not godot:
        parser.exit(2, "Önce yerelde mevcut Blender ve Godot çalıştırıcılarını seç.\n")
    try:
        result = verify(args.oyku.absolute(), args.dar_rota.absolute(), args.genis_rota.absolute(),
                        args.cikti.absolute(), blender, godot)
    except (ValueError, KeyError, OSError, RuntimeError, AssertionError, subprocess.SubprocessError) as error:
        parser.exit(2, f"{error}\n")
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
