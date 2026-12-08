"""Render an approved local AURA character's actual GLB animation keys."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import struct
import subprocess
import tempfile

from story_godot_export import (
    decode, glb_contents, MAX_GLB, MAX_MANIFEST, read_bounded, require, StoryExportError,
)
from story_motion_plan import ID, MAX_BYTES, SHA, parse_motion

WIDTH, HEIGHT = 400, 460
PNG_LIMIT = 900_000
TILE_PNG = b"\x89PNG\r\n\x1a\n"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def png_dimensions(raw):
    require(len(raw) >= 33 and raw[:16] == TILE_PNG+b"\x00\x00\x00\rIHDR",
            "İnceleme karesi geçerli PNG değil.")
    return struct.unpack_from(">II", raw, 16)


def snapshot(folder, motion_file, motion_sha, manifest_sha):
    require(not folder.is_symlink() and folder.is_dir(), "AURA öykü paketi klasörü bulunamadı.")
    require(type(motion_sha) is str and SHA.fullmatch(motion_sha), "Hareket onay izi geçersiz.")
    manifest_bytes=read_bounded(folder/"manifest.json", MAX_MANIFEST)
    require(type(manifest_sha) is str and SHA.fullmatch(manifest_sha) and digest(manifest_bytes)==manifest_sha,
            "Öykü paketi bildirimi verilen izle eşleşmiyor.")
    manifest=decode(manifest_bytes)
    require(type(manifest) is dict and manifest.get("mode")=="parametric-game-blockout"
            and manifest.get("external_upload") is False and manifest.get("organic_generation") is False,
            "Yerel AURA öykü bildirimi gerekli.")
    cast=manifest.get("characters")
    require(type(cast) is list and 1<=len(cast)<=10 and all(type(row) is dict and
            type(row.get("id")) is str and ID.fullmatch(row["id"]) for row in cast) and
            len({row["id"] for row in cast})==len(cast), "Öykü karakterleri geçersiz.")
    raw=read_bounded(motion_file, MAX_BYTES)
    require(digest(raw)==motion_sha, "Hareket dosyası onay iziyle eşleşmiyor.")
    motion=parse_motion(raw, cast)
    person=next(row for row in cast if row["id"]==motion["karakter"])
    require(person.get("local_motion_plan")=={"sha256":motion_sha,"plan":motion},
            "Hareket planı bu öykü çıktısında işlenmemiş.")
    name=person.get("name")
    require(type(name) is str and name.strip() and name.isprintable() and len(name)<=90,
            "Karakterin görüntü adı geçersiz.")
    entry=person.get("files",{})
    entry=entry.get("glb") if type(entry) is dict else None
    filename="karakter-"+person["id"]+".glb"
    require(type(entry) is dict and entry.get("file")==filename, "Hedef karakterin GLB dosyası geçersiz.")
    glb=read_bounded(folder/filename,MAX_GLB)
    glb_sha=digest(glb)
    require(len(glb)==entry.get("bytes") and glb_sha==entry.get("sha256"),
            "Karakterin GLB dosyası bildirime uymuyor.")
    doc=glb_contents(glb)
    # This first-party renderer accepts only the current character export shape.
    # No generic import, embedded image decoding, cameras or embedded GLB lights.
    require(not doc.get("images") and not doc.get("cameras")
            and "KHR_lights_punctual" not in doc.get("extensionsUsed", []),
            "Kare masası yalnız AURA'nın gömülü görsel içermeyen karakter GLB'sini açar.")
    require(type(doc.get("nodes")) is list and len(doc["nodes"])<=160
            and type(doc.get("meshes")) is list and len(doc["meshes"])<=100
            and type(doc.get("skins")) is list and len(doc["skins"])==1
            and type(doc.get("animations")) is list and len(doc["animations"]) in {3,4}
            and type(doc.get("accessors")) is list and len(doc["accessors"])<=2500
            and all(type(a) is dict and type(a.get("count")) is int and 0<a["count"]<=120_000
                    for a in doc["accessors"])
            and sum(a["count"] for a in doc["accessors"])<=2_500_000,
            "Karakterin geometri veya animasyon sınırı aşıldı.")
    rig_candidates=[node["extras"] for node in doc["nodes"] if type(node) is dict
                    and type(node.get("extras")) is dict and node["extras"].get("aura_story_id")==person["id"]]
    require(len(rig_candidates)==1 and rig_candidates[0].get("aura_authored_motion_sha256")==motion_sha
            and rig_candidates[0].get("aura_authored_motion_clip")==motion["klip"],
            "GLB iskeleti hareket planına bağlı değil.")
    require(sum(type(a) is dict and a.get("name")==motion["klip"] for a in doc["animations"])==1,
            "GLB'de incelenecek klip bulunamadı.")
    return {
        "surum": 1, "karakter": person["id"], "ad": name, "klip": motion["klip"], "fps": 24,
        "en": WIDTH, "boy": HEIGHT,
        "oyku_paketi_sha256": digest(manifest_bytes), "hareket_sha256": motion_sha, "glb_sha256": glb_sha,
    }, motion, glb


def render_animation(package, motion_file, approved_sha, manifest_sha, output, blender):
    index,motion,glb=snapshot(package,motion_file,approved_sha,manifest_sha)
    require(not output.exists() and not output.is_symlink(), "Kareler için yeni bir hedef klasör seç.")
    require(output.parent.is_dir(), "Üst çıktı klasörü yok.")
    worker=Path(__file__).with_name("story_motion_deck_blender.py").resolve(strict=True)
    with tempfile.TemporaryDirectory(prefix="aura-hareket-", dir=output.parent) as temp:
        scratch=Path(temp)
        source=scratch/"karakter.glb"
        source.write_bytes(glb)
        sequence=scratch/"kareler"
        sequence.mkdir()
        (scratch/"hareket.json").write_text(json.dumps(motion, ensure_ascii=False),encoding="utf-8")
        try:
            subprocess.run([blender,"-b","-t","2","--factory-startup","--disable-autoexec","--python-exit-code","1",
                            "--python",str(worker),"--",str(source),str(scratch/"hareket.json"),str(sequence)],
                           check=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,timeout=240)
        except subprocess.CalledProcessError as error:
            report=error.stdout.decode("utf-8",errors="replace").strip().splitlines()[-12:]
            raise StoryExportError("AURA karakter karelerini üretemedi.\n"+"\n".join(report)) from error
        except (OSError,subprocess.TimeoutExpired) as error:
            raise StoryExportError("Blender açılamadı veya zamanında tamamlanmadı.") from error
        records=[]
        for frame in motion["kareler"]:
            tick=frame["kare"]
            tile=f"kare-{tick:03d}.png"
            payload=read_bounded(sequence/tile,PNG_LIMIT)
            require(png_dimensions(payload)==(WIDTH,HEIGHT), "Blender kare boyutu beklenenle eşleşmedi.")
            records.append({"kare":tick,"dosya":tile,"bayt":len(payload),"sha256":digest(payload)})
        index["kareler"]=records
        (sequence/"hareket-kareleri.json").write_text(json.dumps(index,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
        # Never replace an existing target. Original GLB, manifest and motion are unchanged.
        output.mkdir(exist_ok=False)
        try:
            for path in sequence.iterdir():
                (output/path.name).write_bytes(path.read_bytes())
        except OSError:
            # Keep partial evidence rather than deleting a directory changed by another process.
            raise StoryExportError("Çıktı yazılamadı; hedef klasörde eksik kareler olabilir.") from None
    return index


def main():
    parser=argparse.ArgumentParser(description="Onaylı karakter hareketinin gerçek GLB ana karelerini yerelde görüntüle.")
    parser.add_argument("--paket",type=Path,required=True)
    parser.add_argument("--hareket-plani",type=Path,required=True)
    parser.add_argument("--hareket-onayi",required=True)
    parser.add_argument("--paket-izi",required=True)
    parser.add_argument("--cikti",type=Path,required=True)
    parser.add_argument("--blender",default="blender")
    args=parser.parse_args()
    try:
        index=render_animation(args.paket,args.hareket_plani,args.hareket_onayi,args.paket_izi,args.cikti.absolute(),args.blender)
    except (ValueError,OSError) as exc:
        parser.exit(1,f"{exc}\n")
    print(f'{index["ad"]} · {index["klip"]} · {len(index["kareler"])} gerçek GLB karesi: {args.cikti}')


if __name__=="__main__":
    main()
