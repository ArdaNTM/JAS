"""Compile labelled Turkish story paragraphs, review the plan, then bake locally."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import unicodedata

from build_story_game_assets_blender import (CAST_PACKAGE_BUDGET, STORY_LOCATION_BUDGET, LEGACY_CAST_SIZE,
    STORY_PLAN_BYTES, APPROVED_CAST_SOURCE, parse_story, require_story_roster)

LAYOUT = {"giriş": "entry", "atölye": "workshop", "çatı": "roof"}
PROP = dict(zip(
    ("saha tableti", "telsiz sırt çantası", "tohum çantası", "arşiv kutusu",
     "akustik kulaklık", "taşıma kutusu", "kayıt makinesi", "el feneri",
     "saha defteri", "düzenleme aletliği"),
    ("tabletlite", "telsizcanta", "saksilik", "arsivkutusu", "kulaklik", "tasima",
     "kamera", "elFeneri", "notDefteri", "aletlik"), strict=True))
PALETTE = {x: x for x in ("turkuaz", "mavi", "kil")}
TRANS = str.maketrans("ÇĞİIÖŞÜçğıöşü", "CGIIOSUcgiosu")


def identifier(label: str) -> str:
    value = unicodedata.normalize("NFKD", label.translate(TRANS).lower())
    value = re.sub(r"[^a-z0-9]+", "-", "".join(c for c in value if not unicodedata.combining(c))).strip("-")
    if len(value) > 32 or not re.fullmatch(r"[a-z][a-z0-9-]*", value):
        raise ValueError("Ad, Latin harfiyle başlamalı ve kimliği 32 karakteri aşmamalı.")
    return value


def choice(label, options):
    if label not in options:
        raise ValueError(f"Desteklenen seçenekler: {', '.join(options)}")
    return options[label]


def centimetres(value):
    if not re.fullmatch(r"[0-9]{1,3}(?:,[0-9]{1,2})? cm", value):
        raise ValueError("Ölçüyü '172 cm' veya '26,5 cm' biçiminde yaz.")
    return float(value[:-3].replace(",", ".")) / 100


def numbered_fields(block, required):
    result = {}
    for number, line in block:
        key, sep, value = line.partition(":")
        if not sep or key not in required or key in result or not value.strip():
            raise ValueError(f"{number}. satırda boş, yinelenen veya tanınmayan alan var.")
        result[key] = value.strip()
    if missing := set(required) - result.keys():
        raise ValueError(f"{block[0][0]}. satırdaki bölümde eksik: {', '.join(sorted(missing))}")
    return result


def read_bounded(path):
    with path.open("rb") as reader:
        raw = reader.read(STORY_PLAN_BYTES+1)
    if not 1 <= len(raw) <= STORY_PLAN_BYTES:
        raise ValueError("Dosya boş veya 32 KiB sınırını aşıyor.")
    return raw


def compile_narrative(raw):
    if not 1 <= len(raw) <= STORY_PLAN_BYTES:
        raise ValueError("Öykü boş veya 32 KiB sınırını aşıyor.")
    lines = raw.decode("utf-8-sig").replace("\r\n", "\n").split("\n")
    blocks = []
    current = []
    for num, line in enumerate(lines, 1):
        if line.strip():
            current.append((num, line.strip()))
        elif current:
            blocks.append(current)
            current = []
    if current:
        blocks.append(current)
    if not 3 <= len(blocks) <= 1+STORY_LOCATION_BUDGET+CAST_PACKAGE_BUDGET:
        raise ValueError(f"Öykü, 1–{STORY_LOCATION_BUDGET} mekân ve paket başına 1–{CAST_PACKAGE_BUDGET} karakter bölümünü boş satırla ayır.")
    story = numbered_fields(blocks[0], ("Öykü", "Konu"))
    plan = {"title": story["Öykü"], "premise": story["Konu"], "locations": [], "characters": []}
    by_label = {}
    cast = []
    for block in blocks[1:]:
        num, header = block[0]
        if header.startswith("Mekân:"):
            data = numbered_fields(block, ("Mekân", "Tür", "Öyküde"))
            label = data["Mekân"]
            if label in by_label:
                raise ValueError(f"{num}. satırdaki mekân adı yineleniyor.")
            by_label[label] = identifier(label)
            plan["locations"].append({"id": by_label[label], "label": label,
                                      "kind": choice(data["Tür"], LAYOUT), "hook": data["Öyküde"]})
        elif header.startswith("Karakter:"):
            cast.append((num, numbered_fields(block, ("Karakter", "Rol", "Amaç", "Mekân",
                                                      "Renk", "Eşya", "Boy", "Omuz", "Kol"))))
        else:
            raise ValueError(f"{num}. satırda 'Mekân:' veya 'Karakter:' bekleniyor.")
    for num, data in cast:
        if data["Mekân"] not in by_label:
            raise ValueError(f"{num}. satırdaki karakterin mekânı tanımlı değil; adı aynen yaz.")
        plan["characters"].append({
            "id": identifier(data["Karakter"]), "name": data["Karakter"], "role": data["Rol"],
            "goal": data["Amaç"], "location": by_label[data["Mekân"]],
            "palette": choice(data["Renk"], PALETTE),
            "prop": choice(data["Eşya"], PROP),
            "height": centimetres(data["Boy"]), "shoulders": centimetres(data["Omuz"]),
            "arms": centimetres(data["Kol"]),
        })
    encoded = (json.dumps(plan, ensure_ascii=False, indent=2) + "\n").encode()
    parse_story(encoded)
    return encoded


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def bake(plan_file,expected,output,executable,**options):
    raw=read_bounded(plan_file)
    review=parse_story(raw)
    if not re.fullmatch(r"[0-9a-f]{64}",expected) or digest(raw)!=expected:
        raise ValueError("Onay izi dosyayla eşleşmiyor. Son değişiklikleri gösterip tekrar onayla.")
    if len(review["characters"])<=LEGACY_CAST_SIZE and options.get("trim_file") is None:
        return _bake(raw,review,expected,output,executable,**options)
    target=output.absolute()
    if target.exists() or target.is_symlink() or not target.parent.is_dir():
        raise ValueError("Üst klasör bulunmalı; çıktı klasörü henüz oluşturulmamış olmalı.")
    from story_godot_export import read_package
    with tempfile.TemporaryDirectory(prefix=".aura-oyku-kadro-",dir=target.parent) as temp:
        prepared=Path(temp)/"paket"
        _bake(raw,review,expected,prepared,executable,**options)
        read_package(prepared)
        if target.exists() or target.is_symlink():
            raise ValueError("Mevcut çıktı klasörünün üzerine yazılmaz.")
        prepared.rename(target)


def _bake(raw,review,expected,output,executable,*, detailed_environments=False, environment_lighting=None,
         garden_file=None, garden_sha=None, motion_file=None, motion_sha=None,
         costume_file=None,costume_sha=None,portrait_file=None,portrait_sha=None,
         dialogue_file=None,dialogue_sha=None,iris_actors=(),gaze_actors=(),brow_actors=(),lid_actors=(),face_actors=(),
         portrait_options_file=None,portrait_options_sha=None,staging_file=None,staging_sha=None,practical_file=None,practical_sha=None,bench_file=None,bench_sha=None,wall_rack_file=None,wall_rack_sha=None,route_file=None,route_sha=None,trim_file=None,trim_sha=None):
    trim=trim_raw=None
    from story_station_trim_plan import read_trim, SOURCE as TRIM_SOURCE, META as TRIM_META
    if trim_file or trim_sha is not None:
        if not (trim_file and trim_sha and detailed_environments):
            raise ValueError("Kaplama için ayrıntılı mekân, plan ve ayrı onay izi gerekli.")
        trim,trim_raw,_=read_trim(trim_file,review["locations"],expected,trim_sha)
    garden_raw = None
    if garden_file or garden_sha is not None:
        if not (garden_file and garden_sha and detailed_environments):
            raise ValueError("Bahçe için --ayrintili-mekan, --bahce-plani ve --bahce-onayi birlikte gerekli.")
        from story_garden_plan import read_garden
        _,garden_raw,_ = read_garden(garden_file,review["locations"],approved_sha=garden_sha)
    motion_raw = None
    if motion_file or motion_sha is not None:
        if not (motion_file and motion_sha):
            raise ValueError("--hareket-plani ve --hareket-onayi birlikte gerekli.")
        from story_motion_plan import read_motion
        _,motion_raw,_ = read_motion(motion_file,review["characters"],approved_sha=motion_sha)
    costume=None
    costume_raw=None
    if costume_file or costume_sha is not None:
        if not (costume_file and costume_sha):
            raise ValueError("--kiyafet-plani ve --kiyafet-onayi birlikte gerekli.")
        from story_costume_plan import read_costume
        costume,costume_raw,_=read_costume(costume_file,review["characters"],approved_sha=costume_sha)
    portrait=None
    portrait_raw=None
    if portrait_file or portrait_sha is not None:
        if not (portrait_file and portrait_sha):
            raise ValueError("--portre-plani ve --portre-onayi birlikte gerekli.")
        from story_portrait_plan import read_portraits
        portrait,portrait_raw,_=read_portraits(portrait_file,review["characters"],approved_sha=portrait_sha)
    from story_portrait_options import (FACE_OPTIONS_SOURCE, FACE_PORTRAIT_SOURCE, FACE_REVIEW_RECORD,
        check_face_review, face_review_record, read_portrait_options_source)
    selections=multi_options_raw=None
    if portrait_options_file is not None or portrait_options_sha is not None:
        if not (portrait_options_file and portrait_options_sha and portrait):
            raise ValueError("Portre seçenekleri için onaylı portre planı, seçenek dosyası ve ayrı onay izi gerekli.")
        if iris_actors or gaze_actors or brow_actors or lid_actors:
            raise ValueError("Seçenek dosyası ile tek tek iris, bakış, kaş ve göz açıklığı bayraklarını birlikte kullanma.")
        selections,options_raw,_=read_portrait_options_source(portrait_options_file,portrait,story_sha=expected,
            portrait_sha=portrait_sha,approved_sha=portrait_options_sha)
        if selections["surum"]==3:
            if face_actors:
                raise ValueError("Sürüm 3 yüz işçiliği ile tek karakter bayrağını birlikte kullanma.")
            multi_options_raw=options_raw
        iris_actors=selections["ayrintili_iris"]
        gaze_actors=selections["yatay_bakis"]
        brow_actors=selections["kas_mimigi"]
        lid_actors=selections.get("goz_ifadesi", ())
    from story_character_face_craft import PROFILE as FACE_PROFILE, selected_face, selected_faces
    authored_faces={row["karakter"]:row for row in (portrait or {}).get("portreler",[])}
    if multi_options_raw is not None:
        crafted_faces=selected_faces(selections["yuz_isciligi"],authored_faces)
    else:
        single=selected_face(face_actors,authored_faces)
        crafted_faces=(single,) if single else ()
    dialogue=dialogue_raw=None
    if dialogue_file or dialogue_sha is not None:
        if not (dialogue_file and dialogue_sha):
            raise ValueError("--diyalog-plani ve --diyalog-onayi birlikte gerekli.")
        from story_dialogue_plan import read_dialogue
        dialogue,dialogue_raw,_=read_dialogue(dialogue_file,review["characters"],approved_sha=dialogue_sha)
    if len(set(iris_actors))!=len(iris_actors) or not set(iris_actors)<={r["id"] for r in review["characters"]}:
        raise ValueError("Ayrıntılı iris için öyküdeki farklı karakter kimliklerini seç.")
    from story_character_gaze import GAZE_PROFILE, selected_actors
    chosen_gaze=selected_actors(gaze_actors,review["characters"])
    from story_character_brows import BROW_PROFILE, select_brow_cast
    chosen_brows=select_brow_cast(brow_actors,review["characters"])
    from story_character_lids import LID_PROFILE, select_lid_cast
    chosen_lids=select_lid_cast(lid_actors,review["characters"])
    staging=staging_raw=None
    if staging_file or staging_sha is not None:
        if not (staging_file and staging_sha):
            raise ValueError("--mizansen-plani ve --mizansen-onayi birlikte gerekli.")
        from story_staging_plan import read_staging
        staging,staging_raw,_=read_staging(staging_file,review["locations"],review["characters"],approved_sha=staging_sha)
    practical=practical_raw=None
    if practical_file or practical_sha is not None:
        if not (practical_file and practical_sha):
            raise ValueError("--isik-plani ve --isik-onayi birlikte gerekli.")
        from story_practical_light_plan import read_lights,placement
        from story_staging_plan import staged_rooms
        practical,practical_raw,_=read_lights(practical_file,review["locations"],approved_sha=practical_sha)
        cast=[a for a in review["characters"] if a["location"]==practical["mekan"]]
        local_stage=next((room for room in staged_rooms(staging) if room["mekan"]==practical["mekan"]),None)
        placement(practical,cast,local_stage,expanded=len(review["characters"])>LEGACY_CAST_SIZE)
    bench=bench_raw=None
    if bench_file or bench_sha is not None:
        if not (bench_file and bench_sha):
            raise ValueError("--tezgah-plani ve --tezgah-onayi birlikte gerekli.")
        from story_bench_plan import read_bench,accept_lamp_clearance
        bench,bench_raw,_=read_bench(bench_file,review["locations"],approved_sha=bench_sha)
        accept_lamp_clearance(bench,practical)
    wall_rack=wall_rack_raw=None
    if wall_rack_file or wall_rack_sha is not None:
        if not (wall_rack_file and wall_rack_sha):
            raise ValueError("--duvar-rafi-plani ve --duvar-rafi-onayi birlikte gerekli.")
        from story_wall_rack_plan import read_rack
        wall_rack,wall_rack_raw,_=read_rack(wall_rack_file,review["locations"],approved_sha=wall_rack_sha)
    route=route_raw=None
    if route_file or route_sha is not None:
        if not (route_file and route_sha):
            raise ValueError("--gorev-rotasi-plani ve --gorev-rotasi-onayi birlikte gerekli.")
        from story_quest_route_plan import read_route
        route,route_raw,_=read_route(route_file,review["locations"],review["characters"],approved_sha=route_sha)
    blender = shutil.which(executable)
    if not blender:
        raise ValueError("Yerel Blender bulunamadı. Blender 4.x kurulumu gerekiyor.")
    target = output.absolute()
    if target.exists() or target.is_symlink() or not target.parent.is_dir():
        raise ValueError("Üst klasör bulunmalı; çıktı klasörü henüz oluşturulmamış olmalı.")
    script = Path(__file__).with_name("build_story_game_assets_blender.py").resolve()
    # Read once, validate once, and hand the very same reviewed bytes to Blender.
    # A subsequent write to the original draft cannot change this bake input.
    from story_quest_route_plan import check_route_positions
    check_route_positions(route,review["characters"],staging,expanded=len(review["characters"])>LEGACY_CAST_SIZE)
    with tempfile.TemporaryDirectory(prefix="aura-oyku-") as work:
        snapshot = Path(work) / "onayli.json"
        snapshot.write_bytes(raw)
        command = [blender, "-b", "-t", "2", "--factory-startup", "--disable-autoexec",
                   "--python-exit-code", "1", "--python", str(script), "--",
                   "--brief", str(snapshot), "--output", str(target)]
        if environment_lighting and not detailed_environments:
            raise ValueError("Sahne ışığı için --ayrintili-mekan seçilmeli.")
        if detailed_environments:
            command.append("--ayrintili-mekan")
        if trim_raw is not None:
            trim_snapshot=Path(work)/TRIM_SOURCE
            trim_snapshot.write_bytes(trim_raw)
            command.extend(["--peron-kaplama-plani",str(trim_snapshot),"--peron-kaplama-onayi",trim_sha])
        if environment_lighting:
            command.extend(["--sahne-isigi", environment_lighting])
        if garden_raw is not None:
            garden_snapshot=Path(work)/"bahce-onayli.json"
            garden_snapshot.write_bytes(garden_raw)
            command.extend(["--bahce-plani",str(garden_snapshot),"--bahce-onayi",garden_sha])
        if motion_raw is not None:
            motion_snapshot = Path(work) / "hareket-onayli.json"
            motion_snapshot.write_bytes(motion_raw)
            command.extend(["--hareket-plani",str(motion_snapshot),"--hareket-onayi",motion_sha])
        if costume_raw is not None:
            costume_snapshot=Path(work)/"kiyafet-onayli.json"
            costume_snapshot.write_bytes(costume_raw)
            command.extend(["--kiyafet-plani",str(costume_snapshot),"--kiyafet-onayi",costume_sha])
        if portrait_raw is not None:
            portrait_snapshot=Path(work)/"portre-onayli.json"
            portrait_snapshot.write_bytes(portrait_raw)
            command.extend(["--portre-plani",str(portrait_snapshot),"--portre-onayi",portrait_sha])
        if dialogue_raw is not None:
            dialogue_snapshot=Path(work)/"diyalog-onayli.json"
            dialogue_snapshot.write_bytes(dialogue_raw)
            command.extend(["--diyalog-plani",str(dialogue_snapshot),"--diyalog-onayi",dialogue_sha])
        if multi_options_raw is not None:
            options_snapshot=Path(work)/FACE_OPTIONS_SOURCE
            options_snapshot.write_bytes(multi_options_raw)
            command.extend(["--portre-secenekleri",str(options_snapshot),"--portre-secenek-onayi",portrait_options_sha])
        else:
            for actor in iris_actors:command.extend(["--ayrintili-iris",actor])
            for actor in sorted(chosen_gaze):command.extend(["--bakis",actor])
            for actor in sorted(chosen_brows):command.extend(["--kas-mimigi",actor])
            if crafted_faces:command.extend(["--yuz-isciligi",crafted_faces[0]])
            for actor in sorted(chosen_lids):command.extend(["--goz-ifadesi",actor])
        if staging_raw is not None:
            staging_snapshot=Path(work)/"mizansen-onayli.json"
            staging_snapshot.write_bytes(staging_raw)
            command.extend(["--mizansen-plani",str(staging_snapshot),"--mizansen-onayi",staging_sha])
        if practical_raw is not None:
            lamp_snapshot=Path(work)/"isik-onayli.json"
            lamp_snapshot.write_bytes(practical_raw)
            command.extend(["--isik-plani",str(lamp_snapshot),"--isik-onayi",practical_sha])
        if bench_raw is not None:
            bench_snapshot=Path(work)/"tezgah-onayli.json"
            bench_snapshot.write_bytes(bench_raw)
            command.extend(["--tezgah-plani",str(bench_snapshot),"--tezgah-onayi",bench_sha])
        if wall_rack_raw is not None:
            wall_snapshot=Path(work)/"duvar-rafi-onayli.json"
            wall_snapshot.write_bytes(wall_rack_raw)
            command.extend(["--duvar-rafi-plani",str(wall_snapshot),"--duvar-rafi-onayi",wall_rack_sha])
        if route_raw is not None:
            snapshot=Path(work)/"gorev-rotasi-onayli.json"
            snapshot.write_bytes(route_raw)
            command.extend(["--gorev-rotasi-plani",str(snapshot),"--gorev-rotasi-onayi",route_sha])
        subprocess.run(command, check=True, timeout=420 if environment_lighting else 220)
    manifest = json.loads((target / "manifest.json").read_bytes())
    if manifest["brief_sha256"] != expected:
        raise ValueError("Çıktının kaynak izi onaylanan planla eşleşmiyor.")
    if len(review["characters"])>LEGACY_CAST_SIZE:
        require_story_roster(review, manifest)
        if manifest.get("local_cast_profile")!="roster-25-v1" or read_bounded(target/APPROVED_CAST_SOURCE)!=raw:
            raise ValueError("Geniş karakter listesinin onaylanan kaynak dosyası korunmadı.")
    if garden_raw is not None and [row.get("local_garden_plan",{}).get("sha256") for row in manifest["locations"]
                                  if "local_garden_plan" in row] != [garden_sha]:
        raise ValueError("Üretilen bahçenin kaynak izi onaylanan planla eşleşmiyor.")
    if motion_raw is not None and [row.get("local_motion_plan",{}).get("sha256") for row in manifest["characters"]
                                   if "local_motion_plan" in row] != [motion_sha]:
        raise ValueError("Üretilen hareketin kaynak izi onaylanan planla eşleşmiyor.")

    if costume is not None:
        expected_costumes={item["karakter"]:{"sha256":costume_sha,"plan":item} for item in costume["kiyafetler"]}
        actual_costumes={row["id"]:row["local_costume_plan"] for row in manifest["characters"] if "local_costume_plan" in row}
        if actual_costumes!=expected_costumes:
            raise ValueError("Üretilen kıyafetlerin kimliği veya kaynak izi onaylı planla eşleşmiyor.")

    if dialogue is not None:
        actual={row["id"]:row["local_dialogue_plan"] for row in manifest["characters"] if "local_dialogue_plan" in row}
        if actual!={dialogue["karakter"]:{"sha256":dialogue_sha,"plan":dialogue}}:
            raise ValueError("Üretilen diyalog onaylı karakter veya kaynak iziyle eşleşmiyor.")

    if {r["id"] for r in manifest["characters"] if r.get("local_iris_detail")=="radial-pigment-1"}!=set(iris_actors):
        raise ValueError("Üretilen ayrıntılı irisler seçili karakterlerle eşleşmiyor.")
    if {r["id"]:r["local_eye_gaze"] for r in manifest["characters"] if "local_eye_gaze" in r}!={actor:GAZE_PROFILE for actor in chosen_gaze}:
        raise ValueError("Üretilen bakış hedefleri seçili karakterlerle eşleşmiyor.")
    if {r["id"]:r["local_brow_expression"] for r in manifest["characters"] if "local_brow_expression" in r}!={actor:BROW_PROFILE for actor in chosen_brows}:
        raise ValueError("Üretilen kaş mimikleri seçili karakterlerle eşleşmiyor.")
    if {r["id"]:r["local_lid_expression"] for r in manifest["characters"] if "local_lid_expression" in r}!={actor:LID_PROFILE for actor in chosen_lids}:
        raise ValueError("Üretilen göz açıklıkları seçili karakterlerle eşleşmiyor.")
    if {r["id"]:r["local_face_craft"] for r in manifest["characters"] if "local_face_craft" in r}!={
        actor:FACE_PROFILE for actor in crafted_faces
    }:
        raise ValueError("Ten ve yüz mimikleri onaylı seçili karakterlerle eşleşmiyor.")
    if multi_options_raw is not None:
        if (manifest.get(FACE_REVIEW_RECORD)!=face_review_record(selections,portrait_options_sha)
            or read_bounded(target/FACE_OPTIONS_SOURCE)!=multi_options_raw
            or read_bounded(target/FACE_PORTRAIT_SOURCE)!=portrait_raw):
            raise ValueError("Yüz işçiliğinin ayrı onaylı seçenek ve portre dosyaları korunmadı.")
        check_face_review(manifest,multi_options_raw,portrait_raw)
    found_staging={row["id"]:row["local_staging_plan"] for row in manifest.get("locations",[]) if "local_staging_plan" in row}
    from story_staging_plan import montage_record,staged_rooms
    expected_staging={plan["mekan"]:{"sha256":staging_sha,"plan":plan} for plan in staged_rooms(staging)}
    if manifest.get("local_staging_montage")!=montage_record(staging,staging_sha):
        raise ValueError("Üretilen öykü kurgusu, onaylı oda sırasıyla eşleşmiyor.")
    if found_staging!=expected_staging:
        raise ValueError("Üretilen mizansen, onaylanan oda ve kaynak iziyle eşleşmiyor.")
    found_trim={row["id"]:row[TRIM_META] for row in manifest.get("locations",[]) if TRIM_META in row}
    expected_trim={trim["mekan"]:{"sha256":trim_sha,"plan":trim}} if trim else {}
    if found_trim!=expected_trim or trim and read_bounded(target/TRIM_SOURCE)!=trim_raw:
        raise ValueError("Üretilen kaplama onaylı oda veya kaynakla eşleşmiyor.")
    found_lamps={row["id"]:row["local_practical_light_plan"] for row in manifest.get("locations",[]) if "local_practical_light_plan" in row}
    expected_lamps={practical["mekan"]:{"sha256":practical_sha,"plan":practical}} if practical else {}
    if found_lamps!=expected_lamps:
        raise ValueError("Üretilen lambalar onaylı oda ve kaynak iziyle eşleşmiyor.")
    found_bench={row["id"]:row["local_bench_plan"] for row in manifest.get("locations",[]) if "local_bench_plan" in row}
    expected_bench={bench["mekan"]:{"sha256":bench_sha,"plan":bench}} if bench else {}
    if found_bench!=expected_bench:
        raise ValueError("Üretilen tezgâh onaylı oda ve kaynak iziyle eşleşmiyor.")
    found_wall={row["id"]:row["local_wall_rack_plan"] for row in manifest.get("locations",[]) if "local_wall_rack_plan" in row}
    expected_wall={wall_rack["mekan"]:{"sha256":wall_rack_sha,"plan":wall_rack}} if wall_rack else {}
    if found_wall!=expected_wall:
        raise ValueError("Üretilen duvar rafı onaylı oda ve kaynak iziyle eşleşmiyor.")
    from story_quest_route_plan import V3_APPROVED_SOURCE,read_route,route_record
    if manifest.get("local_quest_route")!=route_record(route,route_sha):
        raise ValueError("Üretilen görev rotası onaylı oda sırasıyla veya kaynak iziyle eşleşmiyor.")
    if route is not None and route["surum"]>=3:
        file=target/V3_APPROVED_SOURCE
        if file.is_symlink():
            raise ValueError("Paketin onaylı konuşma kaynağı normal bir dosya olmalı.")
        checked_route,checked_raw,_=read_route(file,review["locations"],review["characters"],approved_sha=route_sha)
        if checked_route!=route or checked_raw!=route_raw:
            raise ValueError("Paketin görev rotası kaynağı onaylı dosyayla eşleşmiyor.")
    if portrait is not None:
        approved={item["karakter"]:{"sha256":portrait_sha,"plan":item} for item in portrait["portreler"]}
        actual={row["id"]:row["local_portrait_plan"] for row in manifest["characters"] if "local_portrait_plan" in row}
        if actual!=approved:
            raise ValueError("Üretilen portrelerin kimliği veya kaynak izi onaylı planla eşleşmiyor.")
        from story_hair_attachment_receipt import FALLBACK
        for row in manifest["characters"]:
            if row.get("local_hair_attachment",{}).get("durum")=="kaynak-korundu":
                print(f"{row['id']} · {FALLBACK}")


def main():
    parser = argparse.ArgumentParser(description="Türkçe öykü taslağını incele ve yerel 3B pakete dönüştür.")
    commands = parser.add_subparsers(dest="action", required=True)
    draft = commands.add_parser("taslak", help="Etiketli paragrafları yeni bir plan dosyasına çevir.")
    draft.add_argument("--oyku", type=Path, required=True)
    draft.add_argument("--plan", type=Path, required=True)
    review = commands.add_parser("goster", help="Doğrulanmış planı ve onay izini göster.")
    review.add_argument("--plan", type=Path, required=True)
    review.add_argument("--peron-kaplama-plani",type=Path)
    review.add_argument("--bahce-plani", type=Path)
    review.add_argument("--hareket-plani", type=Path)
    review.add_argument("--kiyafet-plani",type=Path)
    review.add_argument("--portre-plani",type=Path)
    review.add_argument("--yuz-isciligi",action="append",default=[])
    review.add_argument("--portre-secenekleri",type=Path)
    review.add_argument("--diyalog-plani",type=Path)
    review.add_argument("--mizansen-plani",type=Path)
    review.add_argument("--isik-plani",type=Path)
    review.add_argument("--tezgah-plani",type=Path)
    review.add_argument("--duvar-rafi-plani",type=Path)
    review.add_argument("--gorev-rotasi-plani",type=Path)
    build = commands.add_parser("uret", help="Sadece belirtilen onay izine sahip planı Blender'da üret.")
    build.add_argument("--plan", type=Path, required=True)
    build.add_argument("--onay", required=True)
    build.add_argument("--cikti", type=Path, required=True)
    build.add_argument("--blender", default="blender")
    build.add_argument("--peron-kaplama-plani",type=Path)
    build.add_argument("--peron-kaplama-onayi")
    build.add_argument("--bahce-plani", type=Path)
    build.add_argument("--bahce-onayi")
    build.add_argument("--hareket-plani", type=Path)
    build.add_argument("--hareket-onayi")
    build.add_argument("--kiyafet-plani",type=Path)
    build.add_argument("--kiyafet-onayi")
    build.add_argument("--portre-plani",type=Path)
    build.add_argument("--portre-onayi")
    build.add_argument("--portre-secenekleri",type=Path)
    build.add_argument("--portre-secenek-onayi")
    build.add_argument("--yuz-isciligi",action="append",default=[],help="Ten ve yüz mimikleri için onaylı tek v2 portre kimliği.")
    build.add_argument("--diyalog-plani",type=Path)
    build.add_argument("--diyalog-onayi")
    build.add_argument("--ayrintili-iris",action="append",default=[],help="Ayrıntılı iris üretilecek özgün karakter kimliği.")
    build.add_argument("--bakis",action="append",default=[],help="Düzenlenebilir bakış hedefleri eklenecek özgün karakter kimliği.")
    build.add_argument("--kas-mimigi",action="append",default=[],help="Bağımsız kaş mimikleri eklenecek özgün karakter kimliği.")
    build.add_argument("--goz-ifadesi",action="append",default=[],help="Bağımsız göz açıklığı eklenecek özgün karakter kimliği.")
    build.add_argument("--mizansen-plani",type=Path,help="İncelenen yerel oyuncu yerleşimi ve kamera planı.")
    build.add_argument("--mizansen-onayi",help="Mizansen planının SHA-256 onay izi.")
    build.add_argument("--isik-plani",type=Path,help="İncelenen yerel lamba yerleşimi.")
    build.add_argument("--isik-onayi",help="Işık planının SHA-256 onay izi.")
    build.add_argument("--tezgah-plani",type=Path,help="İncelenen yerel atölye tezgâhı.")
    build.add_argument("--tezgah-onayi",help="Tezgâh planının SHA-256 onay izi.")
    build.add_argument("--duvar-rafi-plani",type=Path,help="İncelenen yerel modüler duvar rafı.")
    build.add_argument("--duvar-rafi-onayi",help="Duvar rafı planının SHA-256 onay izi.")
    build.add_argument("--gorev-rotasi-plani",type=Path,help="İncelenen çevrimdışı görev rotası.")
    build.add_argument("--gorev-rotasi-onayi",help="Görev rotasının SHA-256 onay izi.")
    build.add_argument("--ayrintili-mekan", action="store_true", help="Yerel dokular ve ayrıntı geometrisi ekle.")
    from story_environment_lighting import PROFILES
    build.add_argument("--sahne-isigi", choices=PROFILES, help="İki yerel inceleme karesi için ışık düzeni.")
    args = parser.parse_args()
    try:
        if args.action == "taslak":
            raw = compile_narrative(read_bounded(args.oyku))
            with args.plan.open("xb") as writer:
                writer.write(raw)
            print("Taslak oluşturuldu. Üretim yapılmadı; önce planı incele.")
        elif args.action == "goster":
            raw = read_bounded(args.plan)
            checked = parse_story(raw)
            garden_summary = None
            if args.bahce_plani:
                from story_garden_plan import read_garden
                garden_summary,_,sha=read_garden(args.bahce_plani,checked["locations"])
            motion_summary = None
            if args.hareket_plani:
                from story_motion_plan import read_motion
                motion_summary,_,motion_sha = read_motion(args.hareket_plani,checked["characters"])
            costume_summary=None
            if args.kiyafet_plani:
                from story_costume_plan import read_costume
                costume_summary,_,costume_sha=read_costume(args.kiyafet_plani,checked["characters"])
            portrait_summary=None
            if args.portre_plani:
                from story_portrait_plan import read_portraits
                portrait_summary,_,portrait_sha=read_portraits(args.portre_plani,checked["characters"])
            from story_character_face_craft import selected_face
            crafted_face=selected_face(args.yuz_isciligi,{row["karakter"]:row for row in (portrait_summary or {}).get("portreler",[])})
            if crafted_face:print("Yüz işçiliği: "+crafted_face+" · bölgesel ten, yanak kaldırma ve çene gerilimi.")
            portrait_options_summary=None
            if args.portre_secenekleri:
                if not portrait_summary:
                    raise ValueError("Portre seçeneklerini incelemek için --portre-plani gerekli.")
                from story_portrait_options import read_portrait_options
                portrait_options_summary,portrait_options_sha=read_portrait_options(args.portre_secenekleri,
                    portrait_summary,story_sha=digest(raw),portrait_sha=portrait_sha)
                if portrait_options_summary["surum"]==3 and args.yuz_isciligi:
                    raise ValueError("Sürüm 3 yüz işçiliği ile tek karakter bayrağını birlikte kullanma.")
            dialogue_summary=None
            if args.diyalog_plani:
                from story_dialogue_plan import read_dialogue
                dialogue_summary,_,dialogue_sha=read_dialogue(args.diyalog_plani,checked["characters"])
            staging_summary=None
            if args.mizansen_plani:
                from story_staging_plan import read_staging
                staging_summary,_,staging_sha=read_staging(args.mizansen_plani,checked["locations"],checked["characters"])
            if args.peron_kaplama_plani:
                from story_station_trim_plan import read_trim, parts
                trim,_,trim_sha=read_trim(args.peron_kaplama_plani,checked["locations"],digest(raw))
                print(json.dumps(trim,ensure_ascii=False,indent=2))
                print(f"Kaplama: {len(parts(trim))} ayrı parça; kaplama onay izi: {trim_sha}")
            lamp_summary=None
            if args.isik_plani:
                from story_practical_light_plan import read_lights,placement
                from story_staging_plan import staged_rooms
                lamp_summary,_,lamp_sha=read_lights(args.isik_plani,checked["locations"])
                cast=[a for a in checked["characters"] if a["location"]==lamp_summary["mekan"]]
                local_stage=next((room for room in staged_rooms(staging_summary) if room["mekan"]==lamp_summary["mekan"]),None)
                placement(lamp_summary,cast,local_stage,expanded=len(checked["characters"])>LEGACY_CAST_SIZE)
            bench_summary=None
            if args.tezgah_plani:
                from story_bench_plan import read_bench,accept_lamp_clearance
                bench_summary,_,bench_sha=read_bench(args.tezgah_plani,checked["locations"])
                accept_lamp_clearance(bench_summary,lamp_summary)
            wall_summary=None
            if args.duvar_rafi_plani:
                from story_wall_rack_plan import read_rack
                wall_summary,_,wall_sha=read_rack(args.duvar_rafi_plani,checked["locations"])
            route_summary=None
            if args.gorev_rotasi_plani:
                from story_quest_route_plan import read_route
                route_summary,_,route_sha=read_route(args.gorev_rotasi_plani,checked["locations"],checked["characters"])
                if route_summary["surum"]==4:
                    from story_quest_route_plan import check_route_positions
                    check_route_positions(route_summary,checked["characters"],staging_summary,
                                          expanded=len(checked["characters"])>LEGACY_CAST_SIZE)
            print(json.dumps(checked,ensure_ascii=False,indent=2))
            if route_summary:
                print(json.dumps(route_summary,ensure_ascii=False,indent=2))
                print(f"Görev rotası onay izi: {route_sha}")
            if wall_summary:
                print(json.dumps(wall_summary,ensure_ascii=False,indent=2))
                print(f"Duvar rafı onay izi: {wall_sha}")
            if bench_summary:
                print(json.dumps(bench_summary,ensure_ascii=False,indent=2))
                print(f"Tezgâh onay izi: {bench_sha}")
            if lamp_summary:
                print(json.dumps(lamp_summary,ensure_ascii=False,indent=2))
                print(f"Işık onay izi: {lamp_sha}")
            print(f"Onay izi: {digest(raw)}")
            if staging_summary:
                print(json.dumps(staging_summary,ensure_ascii=False,indent=2))
                print(f"Mizansen onay izi: {staging_sha}")
            if garden_summary:
                print(json.dumps(garden_summary,ensure_ascii=False,indent=2))
                print(f"Bahçe onay izi: {sha}")
            if motion_summary:
                print(json.dumps(motion_summary,ensure_ascii=False,indent=2))
                print(f"Hareket onay izi: {motion_sha}")
            if costume_summary:
                print(json.dumps(costume_summary,ensure_ascii=False,indent=2))
                print(f"Kıyafet onay izi: {costume_sha}")
            if portrait_summary:
                print(json.dumps(portrait_summary,ensure_ascii=False,indent=2))
                print(f"Portre onay izi: {portrait_sha}")
            if portrait_options_summary:
                print(json.dumps(portrait_options_summary,ensure_ascii=False,indent=2))
                print(f"Portre seçenekleri onay izi: {portrait_options_sha}")
            if dialogue_summary:
                print(json.dumps(dialogue_summary,ensure_ascii=False,indent=2))
                print(f"Diyalog onay izi: {dialogue_sha}")
        else:
            bake(args.plan, args.onay, args.cikti, args.blender, detailed_environments=args.ayrintili_mekan,
                 environment_lighting=args.sahne_isigi, garden_file=args.bahce_plani, garden_sha=args.bahce_onayi,
                 motion_file=args.hareket_plani,motion_sha=args.hareket_onayi,
                 costume_file=args.kiyafet_plani,costume_sha=args.kiyafet_onayi,
                 portrait_file=args.portre_plani,portrait_sha=args.portre_onayi,
                 dialogue_file=args.diyalog_plani,dialogue_sha=args.diyalog_onayi,iris_actors=args.ayrintili_iris,
                 gaze_actors=args.bakis,brow_actors=args.kas_mimigi,lid_actors=args.goz_ifadesi,face_actors=args.yuz_isciligi,
                 portrait_options_file=args.portre_secenekleri,portrait_options_sha=args.portre_secenek_onayi,
                 staging_file=args.mizansen_plani,staging_sha=args.mizansen_onayi,
                 practical_file=args.isik_plani,practical_sha=args.isik_onayi,bench_file=args.tezgah_plani,bench_sha=args.tezgah_onayi,wall_rack_file=args.duvar_rafi_plani,
                 wall_rack_sha=args.duvar_rafi_onayi,route_file=args.gorev_rotasi_plani,route_sha=args.gorev_rotasi_onayi,trim_file=args.peron_kaplama_plani,trim_sha=args.peron_kaplama_onayi)
            print("Onaylı 3B öykü paketi hazır.")
    except (OSError, ValueError, KeyError, subprocess.SubprocessError) as error:
        parser.exit(1, f"Öykü işlemi tamamlanamadı: {error}\n")


if __name__ == "__main__":
    main()
