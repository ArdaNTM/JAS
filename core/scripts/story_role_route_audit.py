"""Offline impact review of an existing approved route after a reviewed cast revision.

Reports defects by the old exact IDs, not inferred matches. Never writes a new
route, starts Godot, transfers approval, or opens either project for editing.
"""
from __future__ import annotations

import argparse
from dataclasses import dataclass
from pathlib import Path

from story_cast_project import encode, regular, sha, split
from story_godot_export import decode
from story_narrative_ollama import INPUT_LIMIT, valid_story
from story_project_connector import PLAN_BYTES, approved_file, connection_edges, prepare, vetted_scene
from story_project_receipt import PROVENANCE_NAME, verify_project_receipt
from story_role_adoption import PROPOSAL_BYTES, approved_roles, write_new_file
from story_role_proposal import source_approval
from story_role_scene_witness import exact_row, need, source, summary, verify_revision, verify_room_instances

AUDIT_BYTES = 56 * 1024
PROFILE = "yerel-rol-rota-etkisi-1"


@dataclass(frozen=True)
class Studio:
    root: Path
    receipt: str
    delivery: dict
    rooms: dict[str, dict]
    people: dict[str, dict]
    variants: dict[str, dict]
    files: dict[str, dict]


def verified_studio(project, root: Path, receipt_sha: str) -> Studio:
    reviewed = split(project.raw)
    proof = verify_project_receipt(root,receipt_sha)
    files = proof["dosyalar"]
    need(proof["proje_sha256"]==project.digest and proof["dizin_sha256"]==sha(reviewed.index_raw),
         "Godot teslimi bu kadro kaynağı ve yerel üretim dizinine ait değil.")
    metadata,provenance,report = (decode(approved_file(root,files,key))
        for key in ("aura-story.json",PROVENANCE_NAME,"godot-aktarim.json"))
    need(metadata["manifest_sha256"]==report["manifest_sha256"]==proof["kaynak_kaydi_sha256"]
         and provenance["mekan_dayanaklari"]==reviewed.index["mekanlar"],
         "Godot içe aktarımı ve kesin mekân dayanağı aynı doğrulanmış teslimden gelmeli.")
    actors = {row["id"]:row for row in project.document["characters"]}
    rooms = {row["id"]:row for row in project.document["locations"]}
    variants = {}
    packages = provenance["paketler"]
    need(len(packages)==len(reviewed.batches),"Godot gizli veya eksik üretim paketi içeriyor.")
    for batch,stored in zip(reviewed.batches,packages,strict=True):
        expected_ids = [entry["id"] for entry in batch.document["characters"]]
        expected_scenes = [f"p{batch.ordinal:04d}-{room['id']}" for room in batch.document["locations"]]
        need(stored["sira"]==batch.ordinal and stored["plan_sha256"]==batch.digest
             and stored["karakterler"]==expected_ids and stored["sahneler"]==expected_scenes,
             "Kesin üretim dilimleri onaylanan kadro dizininden farklı.")
        for room,identity in zip(batch.document["locations"],expected_scenes,strict=True):
            occupant_ids = [entry["id"] for entry in batch.document["characters"] if entry["location"]==room["id"]]
            model = exact_row(metadata["locations"],"scene_id",identity,"Godot üretiminde tekil gerçek dilim eksik.")
            rendered = exact_row(report["locations"],"scene_id",identity,"Godot içe aktarım raporunda gerçek dilim eksik.")
            scene_file = f"mekanlar/{identity}.tscn"
            need(model["cast"]==occupant_ids and model["id"]==room["id"] and model["project_package"]==batch.ordinal
                 and rendered["cast_count"]==len(occupant_ids) and rendered["source_sha256"]==model["sha256"]
                 and scene_file in files, "Godot mekân kadrosu ve içe aktarım raporu ayrıştı.")
            variants[identity] = {"mekan":room["id"],"paket":batch.ordinal,"kadro":occupant_ids,
                                  "sahne_sha256":files[scene_file]["sha256"]}
    people = {}
    for entry in reviewed.index["karakterler"]:
        identity,site,packet = entry["kimlik"],entry["mekan"],entry["paket"]
        expected = f"p{packet:04d}-{site}"
        actor_model = exact_row(metadata["characters"],"id",identity,"Teslimde tekil karakter eksik.")
        actor_report = exact_row(report["characters"],"id",identity,"Teslimde gerçek karakter içe aktarımı eksik.")
        need(actor_model["location"]==site and actor_model["name"]==actors[identity]["name"]
             and actor_model["sha256"]==actor_report["source_sha256"] and identity in variants[expected]["kadro"],
             "Godot oyuncu kaydı onaylı yerleşimden farklı.")
        people[identity] = {"sahne":expected,"ad":actors[identity]["name"]}
    return Studio(root,receipt_sha,summary(proof,receipt_sha),rooms,people,variants,files)


def verify_touched(studio: Studio, touched: set[str]) -> None:
    actors = set()
    for identity in sorted(touched & studio.variants.keys()):
        local = studio.variants[identity]
        expected = {f"karakterler/{actor}.tscn" for actor in local["kadro"]}
        key = f"mekanlar/{identity}.tscn"
        scene = approved_file(studio.root,studio.files,key)
        vetted_scene(scene,key,expected)
        verify_room_instances(scene,local["kadro"])
        actors.update(expected)
    for path in sorted(actors):
        vetted_scene(approved_file(studio.root,studio.files,path),path,set())


def endpoint_impact(part: dict, old: Studio, new: Studio) -> dict:
    key,site = part["scene"],part["mekan"]
    prior = old.variants[key]
    updated = new.variants.get(key)
    before_layout,after_layout = old.rooms[site]["kind"],new.rooms[site]["kind"]
    compare = []
    if updated is None:compare.append("dilim-yok")
    if before_layout!=after_layout:compare.append("duzen-degisti")
    if updated is not None and prior["kadro"]!=updated["kadro"]:compare.append("kadro-degisti")
    if updated is not None and prior["sahne_sha256"]!=updated["sahne_sha256"]:compare.append("sahne-dosyasi-degisti")
    return {"sahne":key,"mekan":site,"paket":part["paket"],"ad":part["ad"],"x_cm":part["x_cm"],
        "derinlik_cm":part["derinlik_cm"],"onceki_duzen":before_layout,"sonraki_duzen":after_layout,
        "onceki_kadro":prior["kadro"],"sonraki_kadro":updated["kadro"] if updated is not None else None,
        "sonraki_ayni_mekan_dilimleri":[scope for scope,row in new.variants.items() if row["mekan"]==site],
        "bulgular":compare}


def route_impacts(route: dict, old: Studio, new: Studio) -> dict:
    edges = connection_edges(route)
    player_id = route["oyuncu"]["kimlik"]
    old_scene,new_scene = old.people[player_id]["sahne"],new.people[player_id]["sahne"]
    departures = {edge["cikis"]["scene"] for edge in edges}
    arrivals = {edge["varis"]["scene"] for edge in edges}
    observations,recalls = [],[]
    for block in route.get("ipuclari",[]):
        items = [block] if route["surum"]==3 else block["gozlemler"]
        for item in items:
            actor = item["karakter"]
            if actor is not None:
                exact = item["sahne"]
                actual = new.people[actor]["sahne"]
                observations.append({"sahne":exact,"ad":item["ad"],"karakter":actor,
                    "sonraki_sahne":actual,"yerinde":exact==actual})
        choice = block.get("karar")
        if choice and choice.get("hatirla") is not None:
            recall=choice["hatirla"]
            reference=f'p{recall["paket"]:04d}-{recall["mekan"]}'
            recalls.append({"sahne":block["sahne"],"dayanak_sahne":reference,"dayanak_var":reference in new.variants})
    routes = [{"kimlik":edge["kimlik"], **{end:endpoint_impact(edge[end],old,new) for end in ("cikis","varis")}}
             for edge in edges]
    verify_touched(old,departures|arrivals)
    verify_touched(new,departures|arrivals|{new_scene}|{item["sonraki_sahne"] for item in observations})
    return {"oyuncu":{"kimlik":player_id,"onceki_sahne":old_scene,"sonraki_sahne":new_scene,
                "ilk_dilimde":new_scene==edges[0]["cikis"]["scene"],"varista_yinelenir":new_scene in arrivals},
            "gecitler":routes,"gozlem_kisileri":observations,"karar_dayanaklari":recalls}


def capture(args: argparse.Namespace) -> bytes:
    narrative_raw=regular(args.oyku,INPUT_LIMIT)
    narrative=" ".join(valid_story(narrative_raw).split())
    narrative_sha=source_approval(narrative_raw,args.oyku_onayi)
    roles=approved_roles(regular(args.rol_plani,PROPOSAL_BYTES),role_approved=args.rol_onayi,source_approved=narrative_sha)
    prior=source(args.onceki_plan,args.onceki_kaynak_onayi)
    revised=source(args.sonraki_plan,args.sonraki_kaynak_onayi)
    verify_revision(prior,revised,narrative,roles)
    route_bytes=regular(args.rota,PLAN_BYTES)
    need(args.onceki_teslim_onayi!=args.sonraki_teslim_onayi,
         "Rota karşılaştırması iki ayrı orijinal Godot teslimi ister.")
    connection=prepare(args.onceki_studyo,args.onceki_teslim_onayi,route_bytes,args.rota_onayi)
    before=verified_studio(prior,args.onceki_studyo,args.onceki_teslim_onayi)
    after=verified_studio(revised,args.sonraki_studyo,args.sonraki_teslim_onayi)
    report=encode({"surum":1,"profil":PROFILE,"oyku_sha256":narrative_sha,"rol_sha256":args.rol_onayi,
        "onceki":before.delivery,"sonraki":after.delivery,"rota_sha256":connection.plan_sha,
        "rota_surumu":connection.data["surum"],**route_impacts(connection.data,before,after)})
    need(len(report)<=AUDIT_BYTES,"Rota etki raporu dosya sınırını aştı; bulgular kırpılmadı.")
    return report


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--oyku",type=Path,required=True)
    cli.add_argument("--oyku-onayi",required=True)
    cli.add_argument("--rol-plani",type=Path,required=True)
    cli.add_argument("--rol-onayi",required=True)
    for side in ("onceki","sonraki"):
        cli.add_argument(f"--{side}-plan",type=Path,required=True)
        cli.add_argument(f"--{side}-kaynak-onayi",required=True)
        cli.add_argument(f"--{side}-studyo",type=Path,required=True)
        cli.add_argument(f"--{side}-teslim-onayi",required=True)
    cli.add_argument("--rota",type=Path,required=True)
    cli.add_argument("--rota-onayi",required=True)
    cli.add_argument("--cikti",type=Path,required=True)
    args=cli.parse_args()
    try:
        raw=capture(args)
        write_new_file(args.cikti,raw)
    except (OSError,ValueError,TypeError,KeyError,AttributeError) as error:
        cli.exit(1,f"Rota etki raporu yazılmadı: {error}\n")
    print(f"Rota etki raporu izi: {sha(raw)} · Eski rota yeni teslim için onaylanmadı.")


if __name__=="__main__":
    main()
