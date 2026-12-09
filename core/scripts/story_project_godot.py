"""One editable Godot workspace from independently approved local cast packets.

Each intentional room slice is preserved. Common room definitions are verified;
duplicated geometry is not silently deduplicated and separate casts are never
spawned on top of each other. No quest/world linking is inferred.
"""
from __future__ import annotations

import argparse
from dataclasses import dataclass
import hmac
from pathlib import Path
import re
import shutil

from build_story_game_assets_blender import parse_story, require_story_roster
from story_cast_project import (
    REVIEW_SOURCE_BYTES, Review, check_approval, encode, regular, sha, split, validate_files,
)
from story_godot_export import MAX_MANIFEST, decode, export_verified, read_package
from story_project_receipt import RECEIPT_NAME, verify_project_receipt

MAX_PREVIEW_BYTES = 192_000_000
PROFILE = "yerel-kadro-birlesik-inceleme-1"
DIGEST = re.compile(r"[a-f0-9]{64}\Z")
SPEC = re.compile(r"([1-9][0-9]{0,3}):([a-f0-9]{64})=(.+)\Z")


@dataclass(frozen=True)
class NativeInput:
    ordinal: int
    manifest_sha: str
    folder: Path


@dataclass(frozen=True)
class ProjectRender:
    model: dict
    binary: dict[str, bytes]
    provenance: dict


def item(value: str) -> NativeInput:
    match = SPEC.fullmatch(value)
    if not match:
        raise argparse.ArgumentTypeError("Paket seçimi SIRA:ONAYLI-BILDIRIM-IZI=KLASOR biçiminde olmalı.")
    ordinal, digest, path = match.groups()
    return NativeInput(int(ordinal), digest, Path(path))


def _digest_equal(actual: object, expected: object) -> bool:
    return type(actual) is str and type(expected) is str and bool(DIGEST.fullmatch(actual)) and bool(
        DIGEST.fullmatch(expected)) and hmac.compare_digest(actual, expected)


def prepare(review: Review, chosen: tuple[NativeInput, ...]) -> ProjectRender:
    matches = {native.ordinal: native for native in chosen}
    if set(matches) != {part.ordinal for part in review.batches} or len(matches) != len(chosen):
        raise ValueError("Her onaylı sıra için farklı ve tek bir yerel üretim paketi seç.")
    approved_records = review.index["mekanlar"]
    source_anchors = {record["kimlik"]: record for record in approved_records}
    character_rows: list[dict] = []
    variant_rows: list[dict] = []
    payloads: dict[str, bytes] = {}
    seen_actors: set[str] = set()
    seen_roots: set[Path] = set()
    catalog: list[dict] = []
    total_bytes = 0

    def add_asset(name: str, data: bytes) -> None:
        nonlocal total_bytes
        if name in payloads:
            raise ValueError("Birleşik yerel dosya adı yineleniyor.")
        total_bytes += len(data)
        if total_bytes > MAX_PREVIEW_BYTES:
            raise ValueError("Birleşik inceleme dosya bütçesi aşıldı. Hiçbir varlık kırpılmadı.")
        payloads[name] = data

    for batch in review.batches:
        chosen_part = matches[batch.ordinal]
        path = chosen_part.folder
        if not path.is_dir() or path.is_symlink() or path.resolve() in seen_roots:
            raise ValueError("Seçilen üretim klasörleri farklı ve doğrudan yerel klasörler olmalı.")
        seen_roots.add(path.resolve())
        manifest_bytes = regular(path / "manifest.json", MAX_MANIFEST)
        manifest_sha = sha(manifest_bytes)
        if not _digest_equal(manifest_sha, chosen_part.manifest_sha):
            raise ValueError(f"{batch.ordinal}. paketin incelenen üretim izi değişti.")
        manifest = decode(manifest_bytes)
        if (type(manifest) is not dict or
                not _digest_equal(manifest.get("brief_sha256"), batch.digest)):
            raise ValueError(f"{batch.ordinal}. paketin üretim kaynağı incelenen aday değil.")
        require_story_roster(parse_story(batch.raw), manifest)
        # Compound project timing and route links cannot be guessed from
        # independent approvals. Reject rather than drop their authored data.
        if "local_staging_montage" in manifest or "local_quest_route" in manifest:
            raise ValueError("Onaylı kurgu/rota ayrı projede açılmalı; paketler arası zaman veya görev bağı kurulmadı.")
        result, raws = read_package(path)
        if not _digest_equal(result["manifest_sha256"], manifest_sha):
            raise ValueError("Üretim bildirimi doğrulama sırasında değişti.")
        accepted_actors: list[str] = []
        accepted_scenes: list[str] = []
        for actor in result["characters"]:
            actor_id = actor["id"]
            if actor_id in seen_actors:
                raise ValueError("Karakter farklı yerel paketlerde yineleniyor.")
            seen_actors.add(actor_id)
            accepted_actors.append(actor_id)
            add_asset(actor["file"], raws[actor["file"]])
            character_rows.append(actor)
        for room in result["locations"]:
            room_id = room["id"]
            anchors = source_anchors[room_id]
            if batch.ordinal not in anchors["paketler"] or not set(room["cast"]).issubset(anchors["karakterler"]):
                raise ValueError("Mekân bölümü ve oyuncuları incelenen proje dayanağından farklı.")
            variant = f"p{batch.ordinal:04d}-{room_id}"
            source = f"mekan-{variant}.glb"
            add_asset(source, raws[room["file"]])
            accepted_scenes.append(variant)
            # Original room id survives for native extra/Godot validators.
            # Only editable PackedScene filename and display distinguish slices.
            variant_rows.append(dict(room, scene_id=variant, file=source,
                project_package=batch.ordinal, project_room_sha256=anchors["dayanak_sha256"],
                name=f"{room['name']} · Paket {batch.ordinal}" if len(anchors["paketler"])>1 else room["name"]))
        catalog.append({
            "sira": batch.ordinal, "plan_sha256": batch.digest, "paket_sha256": manifest_sha,
            "karakterler": accepted_actors, "sahneler": accepted_scenes,
        })

    if [row["id"] for row in character_rows] != [row["kimlik"] for row in review.index["karakterler"]]:
        raise ValueError("Birleşik sonuçta karakter kaybı veya sıra değişikliği var.")
    provenance = {
        "surum": 1, "profil": PROFILE, "proje_sha256": review.digest, "dizin_sha256": sha(review.index_raw),
        "paketler": catalog, "mekan_dayanaklari": approved_records, "sahneler_ayri": True,
    }
    preview = {
        "title": review.batches[0].document["title"], "manifest_sha256": sha(encode(provenance)),
        "characters": character_rows, "locations": variant_rows,
        "reviewed_project": {"profile": PROFILE, "packages": len(catalog), "original_rooms": len(source_anchors)},
    }
    return ProjectRender(preview, payloads, provenance)


def export_project(
    *, source: Path, approved_source: str, review_folder: Path,
    packages: tuple[NativeInput, ...], output: Path, engine: str,
) -> Path:
    target = output.absolute()
    if target.exists() or target.is_symlink() or not target.parent.is_dir():
        raise ValueError("Çıktı yeni bir klasör olmalı; mevcut projeye yazılmaz.")
    raw = regular(source, REVIEW_SOURCE_BYTES)
    check_approval(raw, approved_source)
    review = split(raw)
    validate_files(review, review_folder)
    product = prepare(review,packages)
    return export_verified(product.model,product.binary,target,engine,provenance=product.provenance)


def main() -> None:
    cli = argparse.ArgumentParser(description="Onaylı yerel kadro paketlerini tek düzenlenebilir Godot inceleme projesinde aç.")
    cli.add_argument("--dogrula", type=Path, help="Hazır Godot klasörünün orijinal teslim makbuzunu çevrimdışı doğrula.")
    cli.add_argument("--teslim-onayi", help="Aktarımda kaydedilen tam teslim makbuzu izi.")
    cli.add_argument("--plan", type=Path)
    cli.add_argument("--onay", help="İncelenen proje kaynağının tam SHA-256 izi.")
    cli.add_argument("--dizin", type=Path, help="Yerel proje inceleme paketlerinin dizini.")
    cli.add_argument("--paket", type=item, action="append", metavar="SIRA:SHA=KLASÖR")
    cli.add_argument("--cikti", type=Path)
    cli.add_argument("--godot", default="godot")
    args = cli.parse_args()
    production = (args.plan, args.onay, args.dizin, args.paket, args.cikti)
    if args.dogrula is not None:
        if any(value is not None for value in production) or args.teslim_onayi is None:
            cli.error("--dogrula yalnız --teslim-onayi ile kullanılabilir.")
        try:
            proof=verify_project_receipt(args.dogrula,args.teslim_onayi)
        except (OSError,ValueError,TypeError,KeyError) as error:
            cli.exit(1,f"Yerel teslim doğrulanamadı: {error}\n")
        print(f"Godot açılmadan {len(proof['dosyalar'])} orijinal kaynak dosyası doğrulandı.")
        return
    if args.teslim_onayi is not None or any(value is None for value in production):
        cli.error("Aktarım için --plan, --onay, --dizin, --paket ve --cikti birlikte gerekli.")
    engine = shutil.which(args.godot)
    if not engine:
        cli.exit(2,"Kurulu yerel Godot çalıştırıcısını --godot ile seç. Kurulum yapılmadı.\n")
    try:
        final = export_project(
            source=args.plan, approved_source=args.onay, review_folder=args.dizin,
            packages=tuple(args.paket), output=args.cikti, engine=engine,
        )
    except (OSError,ValueError,TypeError,KeyError) as error:
        cli.exit(1,f"Birleşik proje hazırlanamadı: {error}\n")
    print(f"Düzenlenebilir Godot projesi doğrulandı: {final / 'project.godot'}")
    print("Karakterler tek projede. Paket sahneleri ayrı; dünya bağlantıları kurulmadı.")
    print("Godot teslim makbuzu (SHA-256):",sha(regular(final/RECEIPT_NAME,600_000)))


if __name__ == "__main__":
    main()
