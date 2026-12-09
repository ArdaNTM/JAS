"""Offline role-revision witness anchored to two independently approved Godot deliveries.

Select explicit actor IDs, never infer from a name or scene resemblance. This command
does not run Godot, load scenes as code, rewrite any original, or transfer approvals.
"""
from __future__ import annotations

import argparse
from dataclasses import dataclass
from pathlib import Path
import re

from story_cast_project import REVIEW_SOURCE_BYTES, check_approval, decode as decode_plan, encode, regular, sha, split
from story_godot_export import decode
from story_narrative_ollama import INPUT_LIMIT, valid_story
from story_project_connector import RESOURCE_ATTR, approved_file, vetted_scene
from story_project_receipt import ACTOR, PROVENANCE_NAME, verify_project_receipt
from story_role_adoption import PROPOSAL_BYTES, approved_roles, write_new_file
from story_role_proposal import source_approval


WITNESS_PROFILE = "yerel-rol-sahne-tanigi-1"
WITNESS_LIMIT = 12
WITNESS_BYTES = 56 * 1024
MUTABLE_ACTOR_FIELDS = {"name", "location"}
MUTABLE_ROOM_FIELDS = {"label", "kind", "hook"}


@dataclass(frozen=True)
class Source:
    raw: bytes
    digest: str
    document: dict


def need(statement: bool, message: str) -> None:
    if not statement:
        raise ValueError(message)


def source(path: Path, expected: str) -> Source:
    raw = regular(path, REVIEW_SOURCE_BYTES)
    return Source(raw, check_approval(raw, expected), decode_plan(raw))


def without(row: dict, mutable: set[str]) -> dict:
    return {key: value for key, value in row.items() if key not in mutable}


def verify_revision(old: Source, new: Source, narrative: str, roles: dict) -> None:
    need(old.digest != new.digest, "Önceki ve sonraki kadro aynı dosya; değişiklik yok.")
    before, after = old.document, new.document
    expected = [(r["kimlik"], r["rol"], r["amac"]) for r in roles["roller"]]
    need(len(narrative) <= 480 and before["premise"] == after["premise"] == narrative
         and before["title"] == after["title"], "Önceki ve sonraki proje aynı onaylı kısa öyküyü korumalı.")
    for candidate in (before, after):
        need([(row["id"], row["role"], row["goal"]) for row in candidate["characters"]] == expected,
             "Karakter kimliği, sırası, rolü veya amacı incelenen rollerle eşleşmiyor.")
    for key, fields in (("characters", MUTABLE_ACTOR_FIELDS), ("locations", MUTABLE_ROOM_FIELDS)):
        need([without(row, fields) for row in before[key]] == [without(row, fields) for row in after[key]],
             "Bu tanık aynı karakter ve mekân kimlikleriyle yalnız ad, yerleşim, düzen ve öykü olayı değişikliklerini kabul eder.")
    need(before != after, "Yalnız dosya biçimi değişmiş; yerleşim farkı yok.")


def exact_row(items: list, key: str, value: str, message: str) -> dict:
    found = [row for row in items if type(row) is dict and row.get(key) == value]
    need(len(found) == 1, message)
    return found[0]


def check_ids(selected: list[str], names: set[str]) -> None:
    need(1 <= len(selected) <= WITNESS_LIMIT and len(set(selected)) == len(selected),
         f"Bir tanığa birbirinden farklı 1–{WITNESS_LIMIT} karakter seç.")
    need(all(type(item) is str and ACTOR.fullmatch(item) and item in names for item in selected),
         "Tanıkta açık rollere ait geçerli bir karakter kimliği seç.")


def summary(delivery: dict, receipt_sha: str) -> dict:
    return {"kadro_sha256": delivery["proje_sha256"], "teslim_sha256": receipt_sha,
            "dizin_sha256": delivery["dizin_sha256"], "karakter_sayisi": delivery["karakter_sayisi"],
            "sahne_sayisi": delivery["sahne_sayisi"]}


INSTANCE = re.compile(r'\binstance=ExtResource\("([^"]+)"\)')
SPAWN = re.compile(r'^metadata/aura_spawned_character[ \t]*=[ \t]*"([a-z][a-z0-9-]{0,31})"$')


def verify_room_instances(raw: bytes, occupants: list[str]) -> None:
    """A dependency declaration alone is not an actual character instance."""
    resources: dict[str, str] = {}
    found: set[str] = set()
    name = ref = None
    for line in raw.decode("utf-8").splitlines():
        content = line.strip()
        if content.startswith("[ext_resource "):
            data = dict(RESOURCE_ATTR.findall(content))
            resources[data["id"]] = data["path"]
        elif content.startswith("[node "):
            data = dict(RESOURCE_ATTR.findall(content))
            name = data.get("name")
            binding = INSTANCE.search(content)
            ref = binding.group(1) if binding else None
        elif content.startswith("["):
            name = ref = None
        elif content.startswith("metadata/aura_spawned_character"):
            marker = SPAWN.fullmatch(content)
            actor = marker.group(1) if marker else None
            need(actor in occupants and actor not in found and name == f"Karakter_{actor}"
                 and resources.get(ref) == f"res://karakterler/{actor}.tscn",
                 "Mekândaki gerçek oyuncu örneği beklenen sahneye birebir bağlı değil.")
            found.add(actor)
    need(found == set(occupants), "Sahne pakete başvuruyor fakat onaylı oyuncuların hepsini gerçekten açmıyor.")


def inspect_delivery(project: Source, root: Path, receipt_sha: str, selected: list[str]) -> tuple[dict, dict]:
    reviewed = split(project.raw)
    receipt = verify_project_receipt(root, receipt_sha)
    need(receipt["proje_sha256"] == project.digest and receipt["dizin_sha256"] == sha(reviewed.index_raw)
         and receipt["karakter_sayisi"] == len(reviewed.index["karakterler"]),
         "Godot teslimi bu kadro kaynağı ve onun yerel üretim dizinine ait değil.")
    files = receipt["dosyalar"]
    metadata, provenance, report = (decode(approved_file(root, files, key))
        for key in ("aura-story.json", PROVENANCE_NAME, "godot-aktarim.json"))
    need(metadata["manifest_sha256"] == report["manifest_sha256"] == receipt["kaynak_kaydi_sha256"],
         "Gerçek Godot içe aktarım raporu seçilen teslimin üretim dayanağıyla eşleşmiyor.")
    need(provenance["mekan_dayanaklari"] == reviewed.index["mekanlar"],
         "Godot tesliminde onaylı mekân dayanakları ve bütün kadrolar eşleşmiyor.")
    packages = {batch.ordinal: batch for batch in reviewed.batches}
    verified_sizes: set[str] = set()
    for stored in provenance["paketler"]:
        package = packages.get(stored["sira"])
        need(package is not None and stored["plan_sha256"] == package.digest
             and stored["karakterler"] == [actor["id"] for actor in package.document["characters"]]
             and stored["sahneler"] == [f"p{package.ordinal:04d}-{room['id']}" for room in package.document["locations"]],
             "Yerel üretim paketinin gerçek oyuncu veya sahne kimlikleri onaylı dizinden farklı.")
    people = {}
    for actor_id in selected:
        actor = exact_row(project.document["characters"], "id", actor_id, "İstenen karakter kaynakta tekil değil.")
        position = exact_row(reviewed.index["karakterler"], "kimlik", actor_id, "Karakter üretim dizininde tekil değil.")
        batch, site = position["paket"], actor["location"]
        scene_id = f"p{batch:04d}-{site}"
        room = exact_row(project.document["locations"], "id", site, "Karakter mekânı kaynakta yok.")
        occupants = [item["id"] for item in packages[batch].document["characters"] if item["location"] == site]
        actor_model = exact_row(metadata["characters"], "id", actor_id, "Godot bildirimi karakteri bir kez içermeli.")
        scene_model = exact_row(metadata["locations"], "scene_id", scene_id, "Beklenen Godot mekân dilimi yok.")
        anchors = exact_row(reviewed.index["mekanlar"],"kimlik",site,"Mekân dayanağı tekil değil.")
        scene_label = room["label"] + (f" · Paket {batch}" if len(anchors["paketler"]) > 1 else "")
        need(actor_model["location"] == site and actor_model["name"] == actor["name"]
             and scene_model["id"] == site and scene_model["project_package"] == batch
             and scene_model["project_room_sha256"] == anchors["dayanak_sha256"]
             and scene_model["name"] == scene_label and scene_model["cast"] == occupants and actor_id in occupants,
             "Godot sahnesinde gerçek mekân veya karakter kadrosu onaylı yerleşimden farklı.")
        placed = [item["scene_id"] for item in metadata["locations"] if actor_id in item["cast"]]
        need(placed == [scene_id], "Seçilen karakter Godot stüdyosunda tam bir mekân dilimine bağlı olmalı.")
        actor_report = exact_row(report["characters"], "id", actor_id, "Godot karakter içe aktarımı tekil değil.")
        scene_report = exact_row(report["locations"], "scene_id", scene_id, "Godot mekân içe aktarımı tekil değil.")
        clips = actor_report["clips"]
        need(actor_report["source_sha256"] == actor_model["sha256"]
             and scene_report["source_sha256"] == scene_model["sha256"]
             and scene_report["cast_count"] == len(occupants)
             and type(actor_report["bones"]) is int and 16 <= actor_report["bones"] <= 36
             and type(clips) is list and 2 <= len(clips) <= 8 and all(type(clip) is str for clip in clips)
             and len(set(clips)) == len(clips) and {"Adım", "Bekleme"} <= set(clips)
             and type(scene_report["mesh_count"]) is int and 6 <= scene_report["mesh_count"] <= 1024,
             "Godot ağı, iskeleti veya gerçek klipleri üretim varlıklarıyla eşleşmiyor.")
        scene_path = f"mekanlar/{scene_id}.tscn"
        actor_path = f"karakterler/{actor_id}.tscn"
        references = {f"karakterler/{identity}.tscn" for identity in occupants}
        if scene_path not in verified_sizes:
            packed_room = approved_file(root, files, scene_path)
            vetted_scene(packed_room, scene_path, references)
            verify_room_instances(packed_room, occupants)
            verified_sizes.add(scene_path)
        for key in references - verified_sizes:
            vetted_scene(approved_file(root, files, key), key, set())
            verified_sizes.add(key)
        people[actor_id] = {"ad": actor["name"], "mekan": site, "mekan_adi": scene_model["name"],
            "duzen": room["kind"], "paket": batch, "sahne": scene_id, "kadro": occupants,
            "sahne_sha256": files[scene_path]["sha256"], "karakter_sha256": files[actor_path]["sha256"],
            "kemik_sayisi": actor_report["bones"], "klipler": clips, "ag_sayisi": scene_report["mesh_count"]}
    return summary(receipt, receipt_sha), people


def capture(args: argparse.Namespace) -> bytes:
    narrative_raw = regular(args.oyku, INPUT_LIMIT)
    narrative = " ".join(valid_story(narrative_raw).split())
    source_sha = source_approval(narrative_raw, args.oyku_onayi)
    roles = approved_roles(regular(args.rol_plani, PROPOSAL_BYTES),
                           role_approved=args.rol_onayi, source_approved=source_sha)
    old = source(args.onceki_plan, args.onceki_kaynak_onayi)
    new = source(args.sonraki_plan, args.sonraki_kaynak_onayi)
    verify_revision(old,new,narrative,roles)
    check_ids(args.karakter,{r["kimlik"] for r in roles["roller"]})
    need(args.onceki_teslim_onayi != args.sonraki_teslim_onayi,
         "Bir karşılaştırmada iki ayrı Godot teslimi onaylanmalı.")
    old_proof, old_rows = inspect_delivery(old,args.onceki_studyo,args.onceki_teslim_onayi,args.karakter)
    new_proof, new_rows = inspect_delivery(new,args.sonraki_studyo,args.sonraki_teslim_onayi,args.karakter)
    by_id = {r["kimlik"]:r for r in roles["roller"]}
    encoded = encode({"surum": 1, "profil": WITNESS_PROFILE, "oyku_sha256": source_sha,
        "rol_sha256": args.rol_onayi, "onceki": old_proof, "sonraki": new_proof,
        "karakterler": [{"kimlik": identity, "rol": by_id[identity]["rol"], "amac": by_id[identity]["amac"],
            "onceki": old_rows[identity], "sonraki": new_rows[identity]} for identity in args.karakter]})
    need(len(encoded) <= WITNESS_BYTES, "Sahne tanığı dosya sınırını aştı; hiçbir kayıt kırpılmadı.")
    return encoded


def main() -> None:
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--oyku", type=Path, required=True)
    cli.add_argument("--oyku-onayi", required=True)
    cli.add_argument("--rol-plani", type=Path, required=True)
    cli.add_argument("--rol-onayi", required=True)
    for side in ("onceki","sonraki"):
        cli.add_argument(f"--{side}-plan", type=Path, required=True)
        cli.add_argument(f"--{side}-kaynak-onayi", required=True)
        cli.add_argument(f"--{side}-studyo", type=Path, required=True)
        cli.add_argument(f"--{side}-teslim-onayi", required=True)
    cli.add_argument("--karakter", action="append", required=True, help="İncelenecek açık rol kimliği; tekrarlanabilir.")
    cli.add_argument("--cikti", type=Path, required=True)
    args = cli.parse_args()
    try:
        witness = capture(args)
        write_new_file(args.cikti,witness)
    except (OSError,ValueError,TypeError,KeyError,AttributeError) as error:
        cli.exit(1,f"Sahne tanığı yazılmadı: {error}\n")
    print(f"{len(args.karakter)} karakter için iki gerçek Godot teslimi eşleşti. Tanık izi: {sha(witness)}")


if __name__ == "__main__":
    main()
