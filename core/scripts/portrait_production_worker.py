"""Trusted native worker for the selected local AURA portrait profile."""
from __future__ import annotations

import argparse
import hashlib
from pathlib import Path
import re
import sys

from build_story_game_assets_blender import parse_story
from story_godot_export import read_bounded, read_package
from story_narrative_review import bake
from story_portrait_plan import MAX_BYTES as PORTRAIT_BYTES, parse_portraits

_ACTOR = re.compile(r"[a-z0-9][a-z0-9-]{0,47}")
_DIGEST = re.compile(r"[a-f0-9]{64}")


_OPTIONS = ("iris", "bakis", "kas", "goz-acikligi", "yuz")


def _options(value: str | None) -> tuple[str, ...]:
    if value is None:
        return _OPTIONS  # preserve the old fixed native recipe
    if not value:
        return ()
    result = tuple(value.split(","))
    if result != tuple(key for key in _OPTIONS if key in result):
        raise ValueError("Yerel yüz tarifi bilinmeyen veya tekrarlanan seçenek içeriyor.")
    return result


def _approved(path: Path, sha: str, limit: int) -> bytes:
    raw = read_bounded(path, limit)
    if _DIGEST.fullmatch(sha) is None or hashlib.sha256(raw).hexdigest() != sha:
        raise ValueError("İncelenen kaynak üretim onayıyla eşleşmedi.")
    return raw


def run(
    *, story: Path, story_sha: str, portrait: Path, portrait_sha: str,
    actor: str, blender: Path, target: Path, options: str | None = None,
) -> None:
    if _ACTOR.fullmatch(actor) is None or not blender.is_absolute() or target.exists():
        raise ValueError("Özgün karakter veya üretim konumu geçersiz.")
    raw_story = _approved(story, story_sha, 32_768)
    authored = parse_story(raw_story)
    if len(authored["characters"]) != 1:
        raise ValueError("Üretim görünümü yalnızca seçilen karakteri içermeli.")
    authored_portrait = parse_portraits(_approved(portrait, portrait_sha, PORTRAIT_BYTES), authored["characters"])
    if authored_portrait["surum"] != 2 or [row["karakter"] for row in authored_portrait["portreler"]] != [actor]:
        raise ValueError("Üretim için tam bir adet onaylı özgün yüz planı gerekli.")
    # All arguments are fixed by the reviewed recipe; no shell, user script,
    # environment setting, external photo, general command or add-on is accepted.
    chosen = _options(options)
    def selected(name):
        return (actor,) if name in chosen else ()
    bake(story, story_sha, target, str(blender), portrait_file=portrait, portrait_sha=portrait_sha,
         iris_actors=selected("iris"), gaze_actors=selected("bakis"), brow_actors=selected("kas"),
         lid_actors=selected("goz-acikligi"), face_actors=selected("yuz"))
    package, _ = read_package(target)
    if [row["id"] for row in package["characters"] if row["id"] == actor] != [actor]:
        raise ValueError("Doğrulanan pakette seçilen yüz bulunamadı.")


def main() -> int:
    parser = argparse.ArgumentParser(description="İncelenen tek özgün yüzü yerel Blender paketine üret.")
    parser.add_argument("--oyku", type=Path, required=True)
    parser.add_argument("--oyku-izi", required=True)
    parser.add_argument("--portre", type=Path, required=True)
    parser.add_argument("--portre-izi", required=True)
    parser.add_argument("--karakter", required=True)
    parser.add_argument("--blender", type=Path, required=True)
    parser.add_argument("--cikti", type=Path, required=True)
    parser.add_argument("--secenekler", help="Yalnız kesin yerel incelemede seçilen yüz seçenekleri.")
    args = parser.parse_args()
    run(story=args.oyku, story_sha=args.oyku_izi, portrait=args.portre,
        portrait_sha=args.portre_izi, actor=args.karakter, blender=args.blender, target=args.cikti,
        options=args.secenekler)
    return 0


if __name__ == "__main__":
    sys.exit(main())
