"""Write/read one pinned still-expression pair without running Blender or GLB.

A pair records independently selected local pixels. Prior and later neutral
pixels must match; two expressive images must differ from each other and
from neutral. The receipt is not a camera or lineage assertion, or a token
for model imports, code execution, or private-data sharing.
"""
from __future__ import annotations

import argparse
from pathlib import Path
import struct
import zipfile

from story_actor_hair_revision_evidence import PNG_LIMIT, read_delivery
from story_actor_oral_revision_evidence import EXPRESSION, EXPRESSION_RECEIPT, PROFILE, read_expression
from story_actor_recipe_preflight import (
    ACTOR, digest, directory, encode, equal_hash, need, open_regular, still_dimensions,
)
from story_actor_recipe_review_handoff import pinned_json, pixel_signature
from story_godot_export import StoryExportError

PAIR_FILE = "aura-derin-ifade-karsilastirma.json"
PAIR_PROFILE = "tek-derin-ifade-karsilastirma-1"


def expression_receipt(root: Path, delivery_pin: str, expression_pin: str, story_pin: str) -> dict:
    where = directory(root)
    delivery = read_delivery(where, delivery_pin, story_pin)
    stamp, _, raw = open_regular(where / EXPRESSION, PNG_LIMIT, True)
    need(equal_hash(expression_pin, stamp["sha256"]), "Seçilen ifadenin ayrı kayıtlı izi eşleşmiyor.")
    width, height = still_dimensions(raw)
    need((width, height) == (delivery.dimensions["genislik"], delivery.dimensions["yukseklik"]),
         "Nötr ve ifade görüntülerinin ölçüsü aynı olmalı.")
    need(pixel_signature(raw) != pixel_signature(delivery.png), "Seçilen ifade nötr görüntünün kopyası.")
    return {"surum": 1, "profil": PROFILE, "karakter": ACTOR, "oyku_sha256": story_pin,
            "teslim_sha256": delivery_pin, "ifade": {"dosya": EXPRESSION, **stamp,
                                                       "genislik": width, "yukseklik": height}}


def expression_pair(first: Path, second: Path, first_pin: str, second_pin: str,
                    first_pose_pin: str, second_pose_pin: str, story_pin: str) -> dict:
    a, b = directory(first), directory(second)
    need(a != b and a not in b.parents and b not in a.parents
         and not equal_hash(first_pin, second_pin) and not equal_hash(first_pose_pin, second_pose_pin),
         "İki ayrı teslim ve iki ayrı ifade bildirimi gerekli.")
    old, new = read_delivery(a, first_pin, story_pin), read_delivery(b, second_pin, story_pin)
    previous_pose, old_stamp, old_size = read_expression(a, first_pose_pin, old, story_pin)
    edited_pose, new_stamp, new_size = read_expression(b, second_pose_pin, new, story_pin)
    dimensions = (old.dimensions["genislik"], old.dimensions["yukseklik"])
    need(old.dimensions == new.dimensions and old_size == dimensions and new_size == dimensions,
         "Dört yerel görüntünün aynı piksel ölçüsünde olması gerekir.")
    rest = pixel_signature(old.png)
    need(rest == pixel_signature(new.png), "Nötr pikseller aynı değil; tek ifade farkı karşılaştırılamaz.")
    first_pix, second_pix = pixel_signature(previous_pose), pixel_signature(edited_pose)
    need(len({rest, first_pix, second_pix}) == 3, "Nötr ve ifade görüntüleri ayrı pikseller taşımalı.")
    def for_delivery(d, s):
        return {"teslim_sha256": d.receipt, "notr": d.metadata["goruntu"],
                "ifade": {"dosya": EXPRESSION, **s, "genislik": dimensions[0], "yukseklik": dimensions[1]}}
    return {"surum": 1, "profil": PAIR_PROFILE, "karakter": ACTOR, "oyku_sha256": story_pin,
            "onceki": for_delivery(old, old_stamp), "sonraki": for_delivery(new, new_stamp)}


def safe_output(target: Path, name: str, record: dict) -> str:
    top = directory(target)
    raw = encode(record)
    need(not any(top.iterdir()), "Bildirim için ayrı ve boş çıktı klasörü gerekli.")
    with (top / name).open("xb") as stream:
        stream.write(raw)
    pin = digest(raw)
    with (top / name.replace(".json", ".sha256")).open("x", encoding="utf-8") as stream:
        stream.write(pin + "\n")
    return pin


PACK_FILE = "Derin-ifade-inceleme-dosyalari.zip"


def prepare_local_packet(first: Path, second: Path, target: Path, record: dict) -> str:
    """Copy only the three selected PNGs and their fixed report, never a model."""
    out = directory(target)
    need(not any(out.iterdir()), "İfade inceleme paketi için boş çıktı klasörü gerekli.")
    sources = (
        (first, "onceki/karakter.png", record["onceki"]["notr"]),
        (first, "onceki/ifade.png", record["onceki"]["ifade"]),
        (second, "sonraki/ifade.png", record["sonraki"]["ifade"]),
    )
    selected = {}
    for folder, leaf, proof in sources:
        name = leaf.split("/")[1]
        stamp, _, raw = open_regular(directory(folder) / name, PNG_LIMIT, True)
        need(proof["bayt"] == stamp["bayt"] and equal_hash(proof["sha256"], stamp["sha256"]),
             "Seçilen ifade dosyası paket yazılmadan önce değişti.")
        w, h = still_dimensions(raw)
        need((proof["genislik"],proof["yukseklik"]) == (w,h), "Paket görüntü ölçüleri kayıtla eşleşmiyor.")
        selected[leaf] = raw
    report = encode(record)
    pin = digest(report)
    selected[PAIR_FILE] = report
    selected[PAIR_FILE.replace(".json",".sha256")] = (pin+"\n").encode("ascii")
    selected["OKU.txt"] = ("Bu paket üç sabit PNG ve bir ifade karşılaştırma bildirimi içerir. "
                           "Seçili Derin tesliminin Blender/GLB dosyaları burada yoktur. "
                           "Kamera, poz eşliği veya üretim onayı değildir.\n").encode("utf-8")
    need(not any(out.iterdir()), "Çıktı klasörü artık boş değil.")
    with zipfile.ZipFile(out/PACK_FILE,"x",compression=zipfile.ZIP_STORED) as archive:
        for key,data in selected.items():
            archive.writestr(key,data)
    return pin


def operate(args):
    if args.islem == "ifade":
        a, b = directory(args.teslim), directory(args.cikti)
        need(a != b and a not in b.parents and b not in a.parents, "Teslimden ayrı çıktı klasörü seç.")
        result = expression_receipt(a, args.teslim_iz, args.ifade_png_iz, args.oyku_iz)
        return safe_output(b, EXPRESSION_RECEIPT, result)
    a, b, out = directory(args.onceki), directory(args.sonraki), directory(args.cikti)
    need(all(root != out and root not in out.parents and out not in root.parents for root in (a, b)),
         "İki teslimden ayrı bir çıktı klasörü kullan.")
    result = expression_pair(a, b, args.onceki_iz, args.sonraki_iz, args.onceki_ifade_iz, args.sonraki_ifade_iz, args.oyku_iz)
    if args.islem == "paket":
        return prepare_local_packet(a,b,out,result)
    if args.islem == "karsilastir":
        return safe_output(out, PAIR_FILE, result)
    _, expected = pinned_json(out / PAIR_FILE, args.cift_iz, PAIR_FILE)
    need(encode(expected) == encode(result), "Kayıtlı karşılaştırma seçilen ifade ve teslimlerle eşleşmiyor.")
    return args.cift_iz


def main():
    parser = argparse.ArgumentParser(description="Tek Derin için yerel ifade karşılaştırması.")
    sub = parser.add_subparsers(dest="islem", required=True)
    still = sub.add_parser("ifade")
    pair = sub.add_parser("karsilastir")
    verify = sub.add_parser("denetle")
    packet = sub.add_parser("paket")
    for option in (still,pair,verify,packet):
        option.add_argument("--oyku-iz", required=True)
        option.add_argument("--cikti", required=True, type=Path)
    still.add_argument("--teslim", required=True, type=Path)
    still.add_argument("--teslim-iz", required=True)
    still.add_argument("--ifade-png-iz", required=True)
    for option in (pair, verify, packet):
        for label in ("onceki","sonraki"):
            option.add_argument("--"+label, required=True, type=Path)
            option.add_argument("--"+label+"-iz", required=True)
            option.add_argument("--"+label+"-ifade-iz", required=True)
    verify.add_argument("--cift-iz",required=True)
    try:
        result = operate(parser.parse_args())
    except (ValueError, KeyError, TypeError, IndexError, AttributeError,
            OSError, struct.error, StoryExportError) as err:
        parser.exit(1, f"Yerel ifade bildirimi doğrulanmadı: {err}\n")
    print(result)


if __name__ == "__main__":
    main()
