"""One real portable build with both the reviewed 25 roles and a playable route.

This is a fictional local test fixture, never a new approval for a user's files.
The ported Godot processes need no Blender source, model or device access.
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys

from verify_story_face_craft_roster import (
    CORE, OPTIONS_BYTES, PORTRAIT_BYTES, SCRIPTS, command, paired, portable_snapshot, read, sha,
)
from story_godot_export import read_package
from test_story_quest_passages import STORY, route


def encoded(value) -> bytes:
    return (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode()


def fixtures(evidence: Path) -> tuple[dict[str, bytes], list[str]]:
    story = json.loads(paired(evidence, "story", 32_768))
    portraits = paired(evidence, "portrait", PORTRAIT_BYTES)
    options = json.loads(paired(evidence, "all-options", OPTIONS_BYTES))
    original_actors = [row["id"] for row in story["characters"]]
    if len(original_actors) != 25 or options["yuz_isciligi"] != original_actors:
        raise ValueError("Bu yerel deneme, tüm 25 kişinin açıkça seçildiği kurmaca örneği bekliyor.")
    if original_actors != [f"kisi-{index}" for index in range(1, 26)]:
        raise ValueError("Deneme için anonim kurmaca kişi kimlikleri gerekli.")
    locations = json.loads(read(STORY, 32_768))["locations"]
    story["locations"] = locations
    for index, person in enumerate(story["characters"]):
        person["location"] = locations[index % len(locations)]["id"]
    story["premise"] = (
        "Ihlamur İstasyonu’nun üç mekânındaki özgün ekip, son seferin kayıtlarını birleştiriyor. "
        "Oyuncu, onaylı geçitlerden ilerlerken her durakta yeni bir iz inceliyor."
    )
    story_raw = encoded(story)
    options["oyku_sha256"] = sha(story_raw)
    options["portre_sha256"] = sha(portraits)
    passage = route()
    passage["oyuncu"] = "kisi-3"
    passage["adimlar"][0]["karakter"] = "kisi-1"
    passage["adimlar"][0]["hedef"] = "İlk görevliyle istasyon kaydını karşılaştır."
    return {
        "oyku.json": story_raw, "portre.json": portraits, "secenek.json": encoded(options),
        "rota.json": encoded(passage),
    }, original_actors


def godot_run(godot: str, project: Path, profile: Path, log: Path, action: str) -> None:
    harness = CORE / "tests/verify_story_quest_checkpoint_godot.gd"
    env = {**os.environ, "XDG_DATA_HOME": str(profile / "data"),
           "XDG_CONFIG_HOME": str(profile / "config"), "XDG_CACHE_HOME": str(profile / "cache")}
    with log.open("xb") as target:
        result = subprocess.run(
            [godot, "--headless", "--path", str(project), "--script", str(harness),
             "--", action, "kisi-3", "--onayli-kadro"],
            timeout=90, env=env, stdin=subprocess.DEVNULL, stdout=target, stderr=subprocess.STDOUT,
        )
    output = read(log, 1_000_000)
    if result.returncode or b"SCRIPT ERROR:" in output or (
        b"AURA_QUEST_CHECKPOINT_OK: " + action.encode()
    ) not in output:
        raise AssertionError(f"Bağımsız yerel Godot adımı başarısız: {action}.")


def transaction_files(profile: Path) -> dict[str, str]:
    result = {}
    for path in (profile / "data").rglob("*"):
        if not path.name.endswith((".save", ".part")):
            continue
        if not stat.S_ISREG(path.lstat().st_mode):
            raise AssertionError("Deneme kaydı normal bir yerel dosya değil.")
        result[path.relative_to(profile).as_posix()] = sha(read(path, 96))
    return result


def verify(evidence: Path, target: Path, blender: str, godot: str) -> dict:
    if target.exists() or target.is_symlink() or target.resolve().is_relative_to(evidence.resolve()):
        raise ValueError("Yeni ve seçilen kaynaklardan ayrı bir deneme klasörü gerekli.")
    raw, ordered = fixtures(evidence)
    target.mkdir(mode=0o700)
    for name, value in raw.items():
        (target / name).write_bytes(value)
    story, portrait, options, quest = [target / name for name in raw]
    story_sha, portrait_sha, options_sha, quest_sha = [sha(value) for value in raw.values()]
    base = [sys.executable, "-B", str(SCRIPTS / "story_narrative_review.py")]
    inputs = ["--plan", str(story), "--portre-plani", str(portrait),
              "--portre-secenekleri", str(options), "--gorev-rotasi-plani", str(quest)]
    command([*base, "goster", *inputs], target / "01-incele.log", quest_sha)
    flags = [*base, "uret", *inputs, "--onay", story_sha, "--portre-onayi", portrait_sha,
             "--portre-secenek-onayi", options_sha, "--blender", blender, "--ayrintili-mekan"]
    rejected = target / "reddedilen"
    command([*flags, "--gorev-rotasi-onayi", "0" * 64, "--cikti", str(rejected)],
            target / "02-yanlis-iz.log", "Görev rotası onay izi dosyayla eşleşmiyor.", negative=True)
    if rejected.exists():
        raise AssertionError("Rota onayı yanlışken hiçbir paketin oluşmaması gerekir.")

    package = target / "uretim"
    command([*flags, "--gorev-rotasi-onayi", quest_sha, "--cikti", str(package)],
            target / "03-blender.log", "Onaylı 3B öykü paketi hazır.")
    checked, _ = read_package(package)
    observed = {row["id"]: row for row in checked["characters"]}
    if list(observed) != ordered or not all(row.get("face_craft") for row in observed.values()):
        raise AssertionError("Onaylı gerçek 25 rol ve yüzleri korunmadı.")
    if observed["kisi-3"].get("hair_attachment", {}).get("durum") != "uygulandi":
        raise AssertionError("Yeniden açılacak oynanabilir rolün gerçek yeni saç yerleşimi eksik.")
    if observed["kisi-20"].get("hair_attachment", {}).get("durum") != "kaynak-korundu":
        raise AssertionError("Geometri sınırındaki kişinin özgün düzenlenebilir saçı korunmadı.")
    if checked.get("quest_route", {}).get("sha256") != quest_sha:
        raise AssertionError("Tam onaylı rota, yerel aktarımda başka bir rotaya dönüştü.")

    project = target / "godot"
    command([sys.executable, "-B", str(SCRIPTS / "story_godot_export.py"),
             "--paket", str(package), "--cikti", str(project), "--godot", godot],
            target / "04-godot-aktar.log", "Düzenlenebilir Godot projesi doğrulandı")
    before = portable_snapshot(project)
    if (project / "incoming").exists():
        raise AssertionError("Taşınabilir yayın eski giriş klasörüne bağlı.")
    moved = target / "tasindi"
    project.rename(moved)
    profile = target / "yalitilmis-godot"
    for leaf in ["data", "config", "cache"]:
        (profile / leaf).mkdir(parents=True, mode=0o700)
    assert transaction_files(profile) == {}
    godot_run(godot, moved, profile, target / "05-kaydet.log", "save")
    checkpoint = transaction_files(profile)
    if len(checkpoint) != 1 or any(not name.endswith(".save") for name in checkpoint):
        raise AssertionError("Yalnız tek yerel kayıt bekleniyor, geçici dosya kalmamalı.")
    godot_run(godot, moved, profile, target / "06-devam.log", "resume")
    assert transaction_files(profile) == checkpoint, "Kayıttan açmak, yerel kaydı değiştirdi."
    godot_run(godot, moved, profile, target / "07-sil.log", "delete")
    assert not transaction_files(profile), "Kayıt silindikten sonra geçici veya kalıcı dosya kaldı."
    if portable_snapshot(moved) != before or any(read(target / name, 32_768) != data for name, data in raw.items()):
        raise AssertionError("Sahne veya onay kaynakları kaydet/devam/sil sırasında değişti.")
    return {"rol": len(observed), "mekan": 3, "yerel_oturum": 3, "dosya": len(before),
            "oyku_sha256": story_sha, "rota_sha256": quest_sha,
            "sac_oyuncu": observed["kisi-3"]["hair_attachment"]["durum"],
            "sinir": "Kurmaca yerel Blender/Godot denemesi; fiziksel kabul değil."}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Onaylı 25 kişilik kurmaca kadroyu ve rotayı taşınabilir Godot’ta birleştir.")
    parser.add_argument("--tarayici", type=Path, required=True)
    parser.add_argument("--cikti", type=Path, required=True)
    parser.add_argument("--blender", default="blender")
    parser.add_argument("--godot", default="godot")
    args = parser.parse_args()
    blender = shutil.which(args.blender)
    godot = shutil.which(args.godot)
    if not blender or not godot:
        parser.exit(2, "Mevcut yerel Blender ve Godot çalıştırıcılarını seç.\n")
    try:
        result = verify(args.tarayici.absolute(), args.cikti.absolute(), blender, godot)
    except (AssertionError, KeyError, OSError, RuntimeError, TypeError, ValueError, subprocess.SubprocessError) as error:
        parser.exit(2, f"{error}\n")
    print("AURA_CAST_QUEST_PORTABLE_OK:", json.dumps(result, ensure_ascii=False))
