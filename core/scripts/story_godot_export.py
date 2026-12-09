"""Offline editable Godot project export for locally baked AURA story bundles."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import struct
import subprocess
import tempfile

from build_story_game_assets_blender import (PROPS, APPROVED_CAST_SOURCE, CAST_PACKAGE_BUDGET,
    LEGACY_CAST_SIZE, STORY_PLAN_BYTES, cast_anchor, parse_story, require_story_roster)

SUPPORT = Path(__file__).with_name("story_godot")
PORTABLE_EXTRA_TOOLS = ("quest_passages.gd", "portrait_light_study.gd", "portrait_studio_controls.gd")
ID = re.compile(r"[a-z0-9][a-z0-9-]{0,47}")
DIGEST = re.compile(r"[a-f0-9]{64}")
MAX_GLB = 16_000_000
MAX_BUNDLE = 65_000_000
MAX_MANIFEST = 64_000
# Supported geometry/material extensions of the owned Blender export path.
EXTENSIONS = {"KHR_materials_ior", "KHR_materials_specular", "KHR_materials_emissive_strength",
              "KHR_materials_clearcoat", "KHR_materials_transmission", "KHR_texture_transform", "KHR_lights_punctual"}


class StoryExportError(ValueError):
    """Invalid source package or failed isolated engine verification."""


def fail(message):
    raise StoryExportError(message)


def require(condition, message):
    if not condition:
        fail(message)


def unique_pairs(items):
    result = {}
    for key, value in items:
        require(key not in result, "JSON alanı yineleniyor.")
        result[key] = value
    return result


def decode(raw):
    try:
        return json.loads(raw.decode("utf-8"), object_pairs_hook=unique_pairs,
                          parse_constant=lambda _: fail("JSON sayı değeri geçersiz."))
    except (ValueError, RecursionError, UnicodeError) as error:
        raise StoryExportError("Paket JSON verisi geçersiz.") from error


def read_bounded(path, limit):
    # Reject symlinks and non-regular objects (including FIFOs); never read arbitrary sidecars.
    try:
        require(stat.S_ISREG(path.lstat().st_mode), "Paket dosyası normal dosya değil.")
        with path.open("rb") as stream:
            raw = stream.read(limit + 1)
    except OSError as error:
        raise StoryExportError("Paket dosyası okunamadı.") from error
    require(0 < len(raw) <= limit, "Paket dosyası boyut sınırını aştı veya boş.")
    return raw


def glb_contents(raw):
    require(len(raw) >= 28 and struct.unpack_from("<4sII", raw) == (b"glTF", 2, len(raw)),
            "Dosya geçerli bir GLB 2.0 değil.")
    length, kind = struct.unpack_from("<I4s", raw, 12)
    start_bin = length + 20
    require(kind == b"JSON" and 0 < length <= 2_500_000 and length % 4 == 0
            and start_bin + 8 < len(raw), "GLB JSON bölümü geçersiz.")
    bin_length, bin_type = struct.unpack_from("<I4s", raw, start_bin)
    require(bin_type == b"BIN\0" and bin_length % 4 == 0 and start_bin + 8 + bin_length == len(raw),
            "GLB ikili veri bölümü geçersiz.")
    data = decode(raw[20:start_bin])
    require(type(data) is dict and type(data.get("asset")) is dict
            and data["asset"].get("version") == "2.0", "GLB sürümü geçersiz.")
    buffers = data.get("buffers")
    require(type(buffers) is list and len(buffers) == 1 and type(buffers[0]) is dict
            and set(buffers[0]) <= {"byteLength", "name"} and type(buffers[0].get("byteLength")) is int
            and 0 <= bin_length - buffers[0]["byteLength"] <= 3,
            "GLB yalnız kendi içindeki ikili veriyi kullanabilir.")
    images = data.get("images", [])
    require(type(images) is list and len(images) <= 64
            and all(type(i) is dict and set(i) <= {"bufferView", "mimeType", "name", "extras"}
                    and type(i.get("bufferView")) is int and i.get("mimeType") in {"image/png", "image/jpeg"}
                    for i in images), "GLB yalnız gömülü PNG/JPEG dokuları kullanabilir.")
    for name in ("extensionsUsed", "extensionsRequired"):
        used = data.get(name, [])
        require(type(used) is list and all(type(x) is str and x in EXTENSIONS for x in used),
                "GLB desteklenmeyen bir uzantı istiyor.")
    # Imported metadata is plain data; reject unexpected URL-like resource fields at any level.
    todo = [data]
    while todo:
        current = todo.pop()
        if type(current) is dict:
            require(not ({"uri", "url", "script", "scripts"} & set(current)),
                    "Paket harici kaynak veya betik içeremez.")
            if "extensions" in current:
                require(type(current["extensions"]) is dict and set(current["extensions"]) <= EXTENSIONS,
                        "GLB desteklenmeyen bir uzantı içeriyor.")
            todo.extend(current.values())
        elif type(current) is list:
            todo.extend(current)
    return data


def string_id(value):
    require(type(value) is str and ID.fullmatch(value), "Öykü öğesi kimliği geçersiz.")
    return value


def display(value):
    require(type(value) is str and 0 < len(value) <= 150 and value.isprintable(),
            "Öykü başlığı veya öğe adı geçersiz.")
    return value


def inspect_haircraft(row,doc,nodes,rig,id):
    identity=row.get("local_portrait_plan",{})
    portrait=identity.get("plan",{}) if type(identity) is dict else {}
    locks=[node for node in nodes if node.get("extras",{}).get("aura_portrait_part")=="hair-lock"]
    if type(portrait) is not dict or "sac_dokusu" not in portrait:
        require(not locks and "aura_haircraft_texture" not in rig,"Onaysız ayrıntılı saç parçası pakete alınmadı.")
        return None
    from story_portrait_plan import parse_portraits
    from character_haircraft_blender import LOD_COUNTS, ZONES
    try:
        approved=parse_portraits(json.dumps({"surum":2,"portreler":[portrait]},ensure_ascii=False).encode(),[{"id":id}])
    except ValueError as exc:
        fail("Onaylı ayrıntılı saç profili geçersiz: "+str(exc))
    spec=approved["portreler"][0]
    sha=identity.get("sha256")
    texture=spec["sac_dokusu"]
    require(type(sha) is str and DIGEST.fullmatch(sha) and rig.get("aura_authored_portrait_sha256")==sha and
            rig.get("aura_haircraft_texture")==texture and rig.get("aura_haircraft_part")==spec["sac_ayrimi"] and
            rig.get("aura_haircraft_volume")==spec["sac_hacmi"],"Ayrıntılı saç profili onaylı oyuncuyla eşleşmiyor.")
    seen=set()
    count=0
    facets=300 if texture=="kivircik" else 236
    for node in locks:
        tags=node["extras"]
        zone,tone,amount=(tags.get(field) for field in ("aura_haircraft_zone","aura_haircraft_tone","aura_haircraft_count"))
        require(zone in ZONES and type(tone) is int and tone in (0,1,2) and type(amount) is int and
                0<amount<=48 and (zone,tone) not in seen and node.get("skin")==0,
                "Saç tutamı bölgesi, malzemesi, sayısı veya baş iskeleti geçersiz.")
        index=node.get("mesh")
        require(type(index) is int and 0<=index<len(doc.get("meshes",[])),"Saç tutamı ağı bulunamadı.")
        primitives=doc["meshes"][index].get("primitives",[])
        require(len(primitives)==1 and primitives[0].get("mode",4)==4,"Saç tutamı tek malzemeli kapalı parça olmalı.")
        accessor=primitives[0].get("indices")
        require(type(accessor) is int and 0<=accessor<len(doc.get("accessors",[])) and
                doc["accessors"][accessor].get("count")==3*amount*facets,"Saç tutamlarının gerçek üçgenleri korunmadı.")
        seen.add((zone,tone));count+=amount
    require(count==LOD_COUNTS[texture] and {zone for zone,_ in seen}==set(ZONES)
            and {tone for _,tone in seen}=={0,1,2},"Dört saç bölgesi ve üç yüzey tonu eksik.")
    return {"adet":count,"aglar":len(locks),"yuzler":facets,"doku":texture}


def read_package(folder):
    require(folder.is_dir() and not folder.is_symlink(), "Paket klasörü bulunamadı.")
    source = read_bounded(folder / "manifest.json", MAX_MANIFEST)
    meta = decode(source)
    require(type(meta) is dict and meta.get("mode") == "parametric-game-blockout"
            and meta.get("external_upload") is False,
            "Bu araç yalnız AURA'nın yerel öykü paketini açar.")
    groups = {"character": meta.get("characters"), "location": meta.get("locations")}
    require(type(groups["character"]) is list and 1 <= len(groups["character"]) <= CAST_PACKAGE_BUDGET
            and type(groups["location"]) is list and 1 <= len(groups["location"]) <= 4,
            "Öykü paketi başına 1–25 karakter ve en çok dört uyumlu mekân beklenir.")
    from story_station_trim_plan import META as TRIM_META, SOURCE as TRIM_SOURCE, read_trim, carries as carries_trim, verify_geometry
    require(all(type(row) is dict for row in groups["location"]),"Mekân kayıtları geçersiz.")
    trims=[row for row in groups["location"] if TRIM_META in row]
    trim=trim_sha=None
    path=folder/TRIM_SOURCE
    if trims:
        require(len(trims)==1,"Sadece onaylı tek peron kaplanabilir.")
        record=trims[0][TRIM_META]
        require(type(record) is dict and set(record)=={"plan","sha256"} and type(record["sha256"]) is str and DIGEST.fullmatch(record["sha256"]),"Kaplama izi geçersiz.")
        trim,_,trim_sha=read_trim(path,groups["location"],meta.get("brief_sha256"),record["sha256"])
        require(record["plan"]==trim and trims[0].get("id")==trim["mekan"],"Kaplama kaynak ve mekânı farklı.")
    else:
        require(not path.exists() and not path.is_symlink(),"Kaplama için onaylı mekân kaydı gerekli.")
    expanded=len(groups["character"])>LEGACY_CAST_SIZE
    if expanded:
        require(meta.get("local_cast_profile")=="roster-25-v1","Geniş karakter paketi kaynak profili eksik.")
        raw_approved=read_bounded(folder/APPROVED_CAST_SOURCE,STORY_PLAN_BYTES)
        require(hashlib.sha256(raw_approved).hexdigest()==meta.get("brief_sha256"),
                "Geniş karakter paketi öykü kaynak izi eşleşmiyor.")
        try:
            require_story_roster(parse_story(raw_approved),meta)
        except (ValueError,TypeError,KeyError,RecursionError) as error:
            fail("Geniş karakter paketi onaylı listeyle eşleşmiyor: "+str(error))
    else:
        require("local_cast_profile" not in meta and not (folder/APPROVED_CAST_SOURCE).exists(),
                "Geniş karakter kaynağı ayrı bir büyük listeyle kullanılmalı.")
    result = {"title": display(meta.get("title")), "manifest_sha256": hashlib.sha256(source).hexdigest(),
              "characters": [], "locations": []}
    from story_portrait_options import (FACE_OPTIONS_SOURCE, FACE_PORTRAIT_SOURCE, FACE_REVIEW_RECORD,
        MAX_BYTES as MAX_FACE_OPTIONS, check_face_review)
    from story_portrait_plan import MAX_BYTES as MAX_PORTRAIT
    reviewed_faces=None
    if FACE_REVIEW_RECORD in meta:
        try:
            proof=check_face_review(meta,read_bounded(folder/FACE_OPTIONS_SOURCE,MAX_FACE_OPTIONS),
                                    read_bounded(folder/FACE_PORTRAIT_SOURCE,MAX_PORTRAIT))
        except (ValueError,TypeError,KeyError,RecursionError) as error:
            fail("Yüz işçiliği onaylı kaynakla doğrulanamadı: "+str(error))
        reviewed_faces=set(proof["yuz_isciligi"])
        result["face_craft_review"]=proof
    else:
        require(not any((folder/name).exists() or (folder/name).is_symlink()
                        for name in (FACE_OPTIONS_SOURCE,FACE_PORTRAIT_SOURCE)),
                "Yüz işçiliği kaynakları ayrı Sürüm 3 makbuzu olmadan açılamaz.")
    from story_staging_plan import check_montage,montage_record
    raw_montage=meta.get("local_staging_montage")
    ordinal_by_id={}
    if "local_staging_montage" in meta:
        require(type(raw_montage) is dict and set(raw_montage)=={"sha256","rooms"} and
                type(raw_montage["sha256"]) is str and DIGEST.fullmatch(raw_montage["sha256"]) and
                type(raw_montage["rooms"]) is list and 2<=len(raw_montage["rooms"])<=3,
                "Öykü kurgusu onay izi veya mekân listesi geçersiz.")
        by_location={string_id(row.get("id")):row for row in groups["location"] if type(row) is dict}
        ordered=[]
        for i,window in enumerate(raw_montage["rooms"]):
            require(type(window) is dict and set(window)=={"id","first","last"}
                    and type(window["first"]) is int and type(window["last"]) is int,
                    "Öykü kurgusu kare penceresi geçersiz.")
            room_id=string_id(window["id"])
            require(room_id in by_location and room_id not in ordinal_by_id,"Öykü kurgusu mekân sırası geçersiz.")
            ordinal_by_id[room_id]=i
            staged=by_location[room_id].get("local_staging_plan")
            require(type(staged) is dict and staged.get("sha256")==raw_montage["sha256"] and "plan" in staged,
                    "Öykü kurgusundaki mizansen ortak onay izini taşımıyor.")
            ordered.append(staged["plan"])
        try:
            montage=check_montage({"surum":3,"sahneler":ordered},groups["location"],groups["character"])
        except (ValueError,TypeError,KeyError,IndexError) as error:
            fail("Öykü kurgusu doğrulanamadı: "+str(error))
        require(montage_record(montage,raw_montage["sha256"])==raw_montage,"Kurgu kare sınırları kaynağıyla eşleşmiyor.")
        require({row["id"] for row in groups["location"] if "local_staging_plan" in row}==set(ordinal_by_id),
                "Kurgu dışında onaysız mizansen bulunamaz.")
        result["montage"]=raw_montage
    from story_quest_passage_plan import carries_passages,verify_passages
    from story_quest_route_plan import (MAX_BYTES as MAX_QUEST_SOURCE,V3_APPROVED_SOURCE,
                                       check_route,carries_route,route_from_bytes,verify_route_marker)
    route_meta=meta.get("local_quest_route")
    route_rooms={}
    if "local_quest_route" in meta:
        require(type(route_meta) is dict and set(route_meta)=={"sha256","plan"} and
                type(route_meta["sha256"]) is str and DIGEST.fullmatch(route_meta["sha256"]),
                "Görev rotası kaynak izi geçersiz.")
        try:
            route=check_route(route_meta["plan"],groups["location"],groups["character"])
        except (ValueError,TypeError,KeyError,IndexError) as error:
            fail("Görev rotası doğrulanamadı: "+str(error))
        require(route==route_meta["plan"],"Görev rotası kaynak planın tam alanlarını taşımıyor.")
        if route["surum"]>=3:
            try:
                raw_route=read_bounded(folder/V3_APPROVED_SOURCE,MAX_QUEST_SOURCE)
                reviewed,_,_=route_from_bytes(raw_route,groups["location"],groups["character"],
                                               approved_sha=route_meta["sha256"])
            except (ValueError,TypeError,KeyError,IndexError) as error:
                fail("Onaylı rehber konuşması kaynağı doğrulanamadı: "+str(error))
            require(reviewed==route,"Rehber konuşması bildirimde onaylı kaynak metinden farklı.")
        route_rooms={step["mekan"]:(index,step) for index,step in enumerate(route["adimlar"])}
        result["quest_route"]=route_meta
    checked_faces=set()
    bytes_read = 0
    payloads = {}
    for kind, entries in groups.items():
        seen = set()
        for row in entries:
            require(type(row) is dict, "Öykü öğesi geçersiz.")
            asset_id = string_id(row.get("id"))
            require(asset_id not in seen, "Öykü öğesi kimliği yineleniyor.")
            seen.add(asset_id)
            source_name = ("karakter-" if kind == "character" else "mekan-") + asset_id + ".glb"
            files = row.get("files")
            entry = files.get("glb") if type(files) is dict else None
            require(type(entry) is dict and entry.get("file") == source_name
                    and type(entry.get("bytes")) is int and 0 < entry["bytes"] <= MAX_GLB
                    and type(entry.get("sha256")) is str and DIGEST.fullmatch(entry["sha256"]),
                    "GLB dosya adı, boyutu veya özeti geçersiz.")
            raw = read_bounded(folder / source_name, MAX_GLB)
            bytes_read += len(raw)
            require(bytes_read <= MAX_BUNDLE, "Toplam GLB boyut sınırı aşıldı.")
            require(len(raw) == entry["bytes"] and hashlib.sha256(raw).hexdigest() == entry["sha256"],
                    "GLB dosyası paket özetiyle eşleşmiyor.")
            doc = glb_contents(raw)
            nodes = doc.get("nodes", [])
            require(type(nodes) is list and 1 <= len(nodes) <= 1024
                    and all(type(n) is dict and type(n.get("extras", {})) is dict for n in nodes),
                    "GLB düğüm kayıtları geçersiz.")
            extras = [n.get("extras", {}) for n in nodes]
            payloads[source_name] = raw
            checked = {"id": asset_id, "file": source_name, "sha256": entry["sha256"]}
            if kind == "character":
                require(not carries_passages(doc),"Mekân geçidi karakter ağında taşınamaz.")
                prop = row.get("prop")
                require(type(prop) is str and prop in PROPS, "Karakter aksesuarı geçersiz.")
                checked.update(name=display(row.get("name")), location=string_id(row.get("location")),
                               accessory=prop)
                rigs = [x for x in extras if x.get("aura_role") == "character-rig"]
                require(len(rigs) == 1 and rigs[0].get("aura_story_id") == asset_id
                        and rigs[0].get("aura_location_id") == checked["location"]
                        and any(x.get("aura_accessory_id") == checked["accessory"] for x in extras),
                        "Karakter iskeleti, aksesuarı veya mekân bağı GLB'de eksik.")
                skins, animations = doc.get("skins"), doc.get("animations")
                require(type(skins) is list and len(skins) == 1 and type(skins[0]) is dict
                        and type(skins[0].get("joints")) is list and type(animations) is list
                        and all(type(a) is dict and type(a.get("name")) is str for a in animations),
                        "Karakter iskelet ve klip yapısı geçersiz.")
                bones = len(skins[0]["joints"])
                clips = sorted(a["name"] for a in animations)
                expected = sorted(("Adım", "Bekleme", "Selamlama", "Kavrama") if bones == 36 else
                                  ("Adım", "Bekleme", "Selamlama"))
                if "local_dialogue_plan" in row:
                    from story_dialogue_plan import CLIP_NAME, parse_dialogue
                    from story_dialogue_glb import chunks, validate_dialogue
                    dialogue=row["local_dialogue_plan"]
                    require(type(dialogue) is dict and set(dialogue)=={"sha256","plan"} and
                            type(dialogue["sha256"]) is str and DIGEST.fullmatch(dialogue["sha256"]) and
                            rigs[0].get("aura_authored_dialogue_sha256")==dialogue["sha256"],
                            "Diyalog onay izi karakter iskeletiyle eşleşmiyor.")
                    authored=parse_dialogue(json.dumps(dialogue["plan"],ensure_ascii=False).encode(),[{"id":asset_id}])
                    try:
                        _, binary=chunks(raw)
                        validate_dialogue(doc,binary,authored)
                    except (ValueError,TypeError,KeyError,IndexError) as error:
                        fail("Diyalog kanalları doğrulanamadı: "+str(error))
                    expected=sorted([*expected,CLIP_NAME])
                    checked["dialogue"]={"onay":dialogue["sha256"],"kareler":authored["kareler"]}
                elif "aura_authored_dialogue_sha256" in rigs[0]:
                    fail("Onaysız diyalog pakete alınmadı.")
                require(bones in (16, 36) and clips == expected,
                        "Karakter iskeleti veya klipleri desteklenen biçimde değil.")
                if bones == 36:
                    sides = [n["extras"].get("aura_hand_side") for n in nodes
                             if n.get("extras", {}).get("aura_digit_count") == 5 and n.get("skin") == 0]
                    require(meta.get("articulated_hands") is True
                            and len(sides) == 2 and "L" in sides and "R" in sides,
                            "Eklemli iki elin doğrulanmış GLB ağı eksik.")
                elif meta.get("articulated_hands") is True:
                    fail("Eklemli el paketinde eski iskelet bulundu.")
                if haircraft:=inspect_haircraft(row,doc,nodes,rigs[0],asset_id):
                    checked["haircraft"]=haircraft
                iris_nodes=[node for node in nodes if node.get("extras",{}).get("aura_portrait_part")=="iris" and
                            node.get("extras",{}).get("aura_iris_detail")=="radial-pigment-1"]
                if "local_iris_detail" in row:
                    require(row["local_iris_detail"]==rigs[0].get("aura_iris_detail")=="radial-pigment-1" and
                            len(iris_nodes)==2 and {n["extras"].get("aura_face_side") for n in iris_nodes}=={"L","R"},
                            "Seçili karakterde iki ayrı ayrıntılı iris eksik.")
                    from story_dialogue_glb import chunks
                    from character_iris_detail_blender import inspect_portable_iris
                    try:
                        _,binary=chunks(raw)
                        signatures={inspect_portable_iris(doc,binary,node) for node in iris_nodes}
                    except (ValueError,TypeError,KeyError,IndexError) as error:
                        fail("İris ayrıntısı doğrulanamadı: "+str(error))
                    require(len(signatures)==2,"Sağ ve sol iris aynı pigment kopyası olmamalı.")
                    checked["iris_detail"]=True
                else:
                    require(not iris_nodes and "aura_iris_detail" not in rigs[0],"Seçilmemiş karaktere ayrıntılı iris eklenmiş.")
                from character_pupil_craft import TAG as PUPIL_ATTACHMENT, IRIS_TAG as PUPIL_RING
                if any({PUPIL_ATTACHMENT,PUPIL_RING}.intersection(node.get("extras",{})) for node in nodes):
                    from story_dialogue_glb import chunks
                    from story_pupil_craft import inspect_pupil_craft
                    try:
                        _,pupil_binary=chunks(raw)
                        inspect_pupil_craft(doc,pupil_binary,nodes,rigs[0],iris_nodes)
                    except (ValueError,TypeError,KeyError,IndexError) as error:
                        fail("Göz bebeği birleşimi doğrulanamadı: "+str(error))
                from story_character_gaze import has_gaze, inspect_gaze
                if "local_eye_gaze" in row:
                    from story_dialogue_glb import chunks
                    try:
                        _, gaze_binary = chunks(raw)
                        checked["eye_gaze"] = inspect_gaze(doc, gaze_binary, nodes, rigs[0], row["local_eye_gaze"])
                    except (ValueError,TypeError,KeyError,IndexError) as error:
                        fail("Bakış hedefleri doğrulanamadı: "+str(error))
                else:
                    require(not has_gaze(doc), "Seçilmemiş karaktere bakış denetimi eklenmiş.")
                from story_character_brows import has_brow_expression, inspect_brows
                if "local_brow_expression" in row:
                    from story_dialogue_glb import chunks
                    try:
                        _, brow_binary = chunks(raw)
                        checked["brow_expression"] = inspect_brows(doc, brow_binary, nodes, rigs[0], row["local_brow_expression"])
                    except (ValueError,TypeError,KeyError,IndexError) as error:
                        fail("Kaş mimikleri doğrulanamadı: "+str(error))
                else:
                    require(not has_brow_expression(doc), "Seçilmemiş karaktere kaş mimiği eklenmiş.")
                from story_character_lids import has_lid_expression, inspect_lids
                if "local_lid_expression" in row:
                    from story_dialogue_glb import chunks
                    try:
                        _, lid_binary = chunks(raw)
                        checked["lid_expression"] = inspect_lids(doc, lid_binary, nodes, rigs[0], row["local_lid_expression"])
                    except (ValueError,TypeError,KeyError,IndexError) as error:
                        fail("Göz açıklığı doğrulanamadı: "+str(error))
                else:
                    require(not has_lid_expression(doc), "Seçilmemiş karaktere göz açıklığı eklenmiş.")
                from story_character_face_craft import has_face_craft, inspect_face_craft
                if "local_face_craft" in row:
                    require("haircraft" in checked and
                            (not checked_faces if reviewed_faces is None else asset_id in reviewed_faces),
                            "Yüz işçiliği yalnız ayrı seçilmiş onaylı v2 portrelere uygulanabilir.")
                    from story_dialogue_glb import chunks
                    try:
                        _, face_binary = chunks(raw)
                        checked["face_craft"] = inspect_face_craft(doc, face_binary, nodes, rigs[0], row["local_face_craft"])
                    except (ValueError,TypeError,KeyError,IndexError) as error:
                        fail(f"Yüz işçiliği doğrulanamadı: {asset_id} · {error}")
                    checked_faces.add(asset_id)
                else:
                    require(not has_face_craft(doc),"Seçilmemiş karaktere yüz işçiliği eklenmiş.")
                from story_hair_attachment_receipt import verify_hair_fit_receipt
                try:
                    hair_attachment=verify_hair_fit_receipt(row,rigs[0])
                except ValueError as error:
                    fail(f"Saç yerleşimi doğrulanamadı: {asset_id} · {error}")
                if hair_attachment is not None:checked["hair_attachment"]=hair_attachment
                checked.update(bones=bones, clips=clips)
                result["characters"].append(checked)
            else:
                ids = row.get("cast_ids")
                require(type(ids) is list and len(ids) <= CAST_PACKAGE_BUDGET, "Mekân oyuncu listesi geçersiz.")
                cast = [string_id(cid) for cid in ids]
                markers = [x["aura_character_id"] for x in extras if "aura_character_id" in x]
                require(len(set(cast)) == len(cast) and all(type(m) is str for m in markers)
                        and sorted(cast) == sorted(markers)
                        and sum(x.get("aura_location_id") == asset_id for x in extras) == 1,
                        "Mekân ve başlangıç işaretleri GLB ile eşleşmiyor.")
                from story_staging_plan import carries_stage,check_staging,inspect_stage
                stage_meta=row.get("local_staging_plan")
                if "local_staging_plan" in row:
                    require(type(stage_meta) is dict and set(stage_meta)=={"sha256","plan"} and
                            type(stage_meta["sha256"]) is str and DIGEST.fullmatch(stage_meta["sha256"]),
                            "Mizansen kaynak izi geçersiz.")
                    try:
                        authored=check_staging(stage_meta["plan"],[row],meta["characters"])
                        inspect_stage(doc,row,authored,stage_meta["sha256"],ordinal_by_id.get(asset_id))
                    except (ValueError,TypeError,KeyError,IndexError) as error:
                        fail("Mizansen doğrulanamadı: "+str(error))
                    checked["stage"]={"sha256":stage_meta["sha256"],"plan":authored}
                    if asset_id in ordinal_by_id:checked["stage"]["ordinal"]=ordinal_by_id[asset_id]
                else:
                    require(not carries_stage(nodes),"Onaysız mizansen işareti taşınamaz.")
                    if expanded:
                        from story_staging_plan import coordinate_match,portable_xyz
                        room_root=next(node for node in nodes
                                       if node.get("extras",{}).get("aura_location_id")==asset_id)
                        points={node["extras"]["aura_character_id"]:(j,node) for j,node in enumerate(nodes)
                                if "aura_character_id" in node.get("extras",{})}
                        for i,cid in enumerate(cast):
                            j,node=points[cid]
                            require(j in room_root.get("children",[]) and
                                    not {"matrix","rotation","scale","mesh","skin","children","camera"}.intersection(node) and
                                    coordinate_match(node.get("translation"),portable_xyz(cast_anchor(i,len(cast),True))),
                                    "Geniş kadro başlangıç konumu düzenlenebilir yerleşimle eşleşmiyor.")

                if trim is not None and asset_id==trim["mekan"]:
                    from story_dialogue_glb import chunks
                    try:
                        _,trim_bin=chunks(raw)
                        checked["station_trim"]=verify_geometry(doc,trim_bin,trim,trim_sha)
                    except (ValueError,TypeError,KeyError,IndexError,struct.error) as error:
                        fail("Kaplama doğrulanamadı: "+str(error))
                else:
                    require(not carries_trim(nodes),"Onaysız kaplama öğesi taşınamaz.")
                from story_practical_light_plan import carries_lights,check_lights,placement,verify_lights
                if "local_practical_light_plan" in row:
                    lamps=row["local_practical_light_plan"]
                    require(type(lamps) is dict and set(lamps)=={"sha256","plan"} and
                            type(lamps["sha256"]) is str and DIGEST.fullmatch(lamps["sha256"]),
                            "Lamba kaynak izi geçersiz.")
                    try:
                        plan=check_lights(lamps["plan"],[row])
                        placement(plan,cast,checked.get("stage",{}).get("plan"),expanded=expanded)
                        portable=verify_lights(doc,row,plan,lamps["sha256"])
                    except (ValueError,TypeError,KeyError,IndexError) as error:
                        fail("Lamba doğrulanamadı: "+str(error))
                    checked["practical_lights"]={"sha256":lamps["sha256"],"fixtures":portable}
                else:
                    require(not carries_lights(doc),"Onaysız lamba işareti taşınamaz.")
                from story_bench_plan import carries_bench,check_bench,accept_lamp_clearance,verify_bench
                if "local_bench_plan" in row:
                    bench=row["local_bench_plan"]
                    require(type(bench) is dict and set(bench)=={"sha256","plan"} and
                            type(bench["sha256"]) is str and DIGEST.fullmatch(bench["sha256"]),
                            "Tezgâh kaynak izi geçersiz.")
                    try:
                        plan=check_bench(bench["plan"],[row])
                        accept_lamp_clearance(plan,row.get("local_practical_light_plan",{}).get("plan"))
                        portable=verify_bench(doc,row,plan,bench["sha256"])
                    except (ValueError,TypeError,KeyError,IndexError) as error:
                        fail("Tezgâh doğrulanamadı: "+str(error))
                    checked["workbench"]={"sha256":bench["sha256"],**portable}
                else:
                    require(not carries_bench(doc),"Onaysız tezgâh işareti taşınamaz.")
                from story_wall_rack_plan import carries_rack,check_rack,verify_rack
                if "local_wall_rack_plan" in row:
                    rack=row["local_wall_rack_plan"]
                    require(type(rack) is dict and set(rack)=={"sha256","plan"} and
                            type(rack["sha256"]) is str and DIGEST.fullmatch(rack["sha256"]),
                            "Duvar rafı kaynak izi geçersiz.")
                    try:
                        plan=check_rack(rack["plan"],[row])
                        portable=verify_rack(doc,row,plan,rack["sha256"])
                    except (ValueError,TypeError,KeyError,IndexError) as error:
                        fail("Duvar rafı doğrulanamadı: "+str(error))
                    checked["wall_storage"]={"sha256":rack["sha256"],**portable}
                else:
                    require(not carries_rack(doc),"Onaysız duvar rafı işareti taşınamaz.")
                if asset_id in route_rooms:
                    index,step=route_rooms[asset_id]
                    try:
                        checked["quest_marker"]=verify_route_marker(doc,row,step,index,route_meta["sha256"],cast,
                                                                      checked.get("stage",{}).get("plan"),route.get("oyuncu"),expanded=expanded)
                        if route["surum"]==4:
                            checked["passages"]=verify_passages(doc,asset_id,route,route_meta["sha256"],checked["quest_marker"])
                        else:
                            require(not carries_passages(doc),"Onaysız geçit ucu taşınamaz.")
                    except (ValueError,TypeError,KeyError,IndexError) as error:
                        fail("Görev ipucu doğrulanamadı: "+str(error))
                else:
                    require(not carries_route(nodes) and not carries_passages(doc),"Onaysız görev ipucu veya geçit işareti taşınamaz.")
                checked.update(name=display(row.get("label")), cast=cast, textured=bool(doc.get("images")))
                result["locations"].append(checked)
    require(reviewed_faces is None or checked_faces==reviewed_faces,
            "Her onaylı yüz işçiliği gerçek düzenlenebilir varlıkta doğrulanmalı.")
    for record in result["locations"]:
        require(set(record["cast"]) == {item["id"] for item in result["characters"]
                                       if item["location"] == record["id"]},
                "Karakterlerin mekân bağları tutarsız.")
    require(all(any(c["location"] == room["id"] for room in result["locations"])
                for c in result["characters"]), "Bir karakterin mekânı bulunamadı.")
    return result, payloads


def run_godot(engine, args, folder, isolated):
    env = os.environ.copy()
    for name in ("HOME", "XDG_DATA_HOME", "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "APPDATA", "LOCALAPPDATA"):
        sub = isolated / name.lower()
        sub.mkdir(parents=True, exist_ok=True)
        env[name] = str(sub)
    try:
        completed = subprocess.run(
            [engine, "--headless", "--path", str(folder), "--script", *args],
            env=env, cwd=folder, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            timeout=90, check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as error:
        raise StoryExportError("Godot çalıştırılamadı veya zamanında tamamlanmadı.") from error
    output = completed.stdout.decode("utf-8", errors="replace")
    if completed.returncode != 0 or "AURA_GODOT_OK" not in output or "SCRIPT ERROR:" in output:
        fail("Godot doğrulaması başarısız:\n" + output[-5000:])


def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def export_verified(result, binary, output, engine, *, provenance=None):
    require(not output.exists() and not output.is_symlink() and output.parent.is_dir(),
            "Çıktı yeni bir klasör olmalı; mevcut projeye yazılmaz.")
    output_path = output.absolute()
    # Temporary project and engine profile are both isolated; only the checked project is delivered.
    with tempfile.TemporaryDirectory(prefix=".aura-godot-", dir=output_path.parent) as temp:
        temp_dir = Path(temp)
        project = temp_dir / "project"
        project.mkdir()
        (project / "incoming").mkdir()
        for name, raw in binary.items():
            (project / "incoming" / name).write_bytes(raw)
        for file in ("project.godot", "build_scenes.gd", "verify_scenes.gd", "ear_pigment.gd", "review.gd", "review.tscn", "portrait_review.gd", "staging.gd", "practical_lights.gd", "workbench.gd", "wall_rack.gd", "quest_route.gd", "quest_route_review.gd", "quest_actor.gd", *PORTABLE_EXTRA_TOOLS):
            shutil.copyfile(SUPPORT / file, project / file)
        delivered = dict(result, portable_tools=list(PORTABLE_EXTRA_TOOLS)) if provenance is not None else result
        write_json(project / "aura-story.json", delivered)
        if provenance is not None:
            write_json(project / "aura-proje-aktarim-kaynagi.json", provenance)
        run_godot(engine, ["res://build_scenes.gd"], project, temp_dir / "profile")
        # A fresh process must load the packed scenes without the source GLBs or builder code.
        shutil.rmtree(project / "incoming")
        (project / "build_scenes.gd").unlink()
        run_godot(engine, ["res://verify_scenes.gd"], project, temp_dir / "verify-profile")
        (project / "verify_scenes.gd").unlink()
        # A second existence check avoids replacement on normal caller races.
        require(not output_path.exists() and not output_path.is_symlink(), "Godot çıktı yolu artık dolu.")
        if provenance is not None:
            from story_cast_project import _new_output
            from story_project_receipt import write_project_receipt
            write_project_receipt(project)
            _new_output(project,output_path)
        else:
            project.rename(output_path)
    return output_path


def export(package, output, engine):
    result, binary = read_package(package)
    return export_verified(result, binary, output, engine)


def main():
    parser = argparse.ArgumentParser(description="Yerel AURA öykü paketinden düzenlenebilir Godot projesi üretir.")
    parser.add_argument("--paket", required=True, type=Path)
    parser.add_argument("--cikti", required=True, type=Path)
    parser.add_argument("--godot", default="godot", help="Yerel Godot 4 çalıştırıcısının yolu.")
    args = parser.parse_args()
    engine = shutil.which(args.godot)
    if not engine:
        parser.exit(2, "Godot 4 bulunamadı. Yerel çalıştırıcıyı --godot ile seç.\n")
    try:
        final = export(args.paket, args.cikti, engine)
    except StoryExportError as error:
        parser.exit(2, str(error) + "\n")
    print(f"Düzenlenebilir Godot projesi doğrulandı: {final / 'project.godot'}")


if __name__ == "__main__":
    main()
