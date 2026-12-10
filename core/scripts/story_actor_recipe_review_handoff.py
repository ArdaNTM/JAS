"""Owner-review snapshot for one established Derin pilot, never a runner.

The snapshot makes missing archive prerequisites visible and separately binds
what the user saw. A match does not assert that the detached files came from
those sources or grant permission to invoke Blender or a provider.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import struct
import zlib

from build_story_game_assets_blender import parse_story, strict_pairs, STORY_PLAN_BYTES
from story_actor_recipe_preflight import (
    ACTOR, PINS, MANIFEST_LIMIT, OUTPUTS, browser_receipt, collect_outputs,
    digest, directory, encode, equal_hash, need, open_regular, png_chunks, still_dimensions,
)
from story_godot_export import StoryExportError

PROFILE = "derin-yerel-inceleme-devri-1"
PRESET = "mpfb-2-0-18-derin-tek"
BROWSER_LEAF = "aura-karakter-yerel-inceleme.json"
HANDOFF_LEAF = "aura-karakter-inceleme-devri.json"
ANGLE_LEAF = "aura-karakter-aci-inceleme.json"
ANGLE_PROFILE = "tek-karakter-iki-aci-1"
ANGLE_PNG = "uc-ceyrek.png"
POLICY = {
    "surum": 1,
    "profil": PROFILE,
    "karakter": ACTOR,
    "profil_sabiti": PRESET,
    "izin_vermez": ["çalıştırma", "yükleme", "kurulum"],
    "kaynaklar": {
        group: {name: {"sinir": pin.limit, "sha256": pin.sha} for name, pin in group_pins.items()}
        for group, group_pins in PINS.items()
    },
    "cikti_sinirlari": OUTPUTS,
    "tarayici_dosyasi": BROWSER_LEAF,
    "goruntu_dosyasi": "karakter.png",
    "ikinci_aci": {"profil": ANGLE_PROFILE, "belge": ANGLE_LEAF, "dosya": ANGLE_PNG},
}
POLICY_SHA = digest(encode(POLICY))


def keys(value, expected, message):
    need(type(value) is dict and set(value) == set(expected), message)
    return value


def object_bytes(raw: bytes):
    try:
        value = json.loads(raw.decode("utf-8"), object_pairs_hook=strict_pairs)
    except (UnicodeError, json.JSONDecodeError, RecursionError) as error:
        raise ValueError("Yerel inceleme UTF-8 JSON olarak çözülemedi.") from error
    need(type(value) is dict, "Yerel inceleme bir JSON nesnesi olmalı.")
    return value


def entries(folder: Path) -> frozenset[str]:
    return frozenset(p.name for p in folder.iterdir())


def source_readiness(source: Path) -> dict:
    top = directory(source)
    root_entries = entries(top)
    need(root_entries <= set(PINS) and "tarif" in root_entries,
         "Kaynakta sabit tarif ve yalnız bilinen arşiv klasörü olabilir.")
    observed = {}
    for group, group_pins in PINS.items():
        if group not in root_entries:
            observed[group] = {name: {"durum": "eksik"} for name in sorted(group_pins)}
            continue
        local = directory(top / group)
        seen = entries(local)
        need(seen <= set(group_pins) and (group != "tarif" or seen == set(group_pins)),
             "Yerel tarif eksik veya kaynakta listelenmemiş öğe var.")
        rows = {}
        for name, pin in sorted(group_pins.items()):
            if name not in seen:
                rows[name] = {"durum": "eksik"}
                continue
            stamp, header, _ = open_regular(local / name, pin.limit)
            need(equal_hash(pin.sha, stamp["sha256"]), f"{name}: sabit kaynak izi farklı.")
            if group == "arsivler":
                need(header.startswith(b"PK\x03\x04"), f"{name}: beklenen arşiv başlığı yok.")
            rows[name] = {"durum": "iz-eslesti", **stamp}
        need(entries(local) == seen, "Kaynak içeriği inceleme sırasında değişti.")
        observed[group] = rows
    need(entries(top) == root_entries, "Kaynak klasörü inceleme sırasında değişti.")
    return observed


def pinned_json(path: Path, expected: str, leaf: str):
    need(path.name == leaf, f"Yalnız sabit adlı {leaf} seçilebilir.")
    stamp, _, raw = open_regular(path, MANIFEST_LIMIT, True)
    need(equal_hash(expected, stamp["sha256"]), "Seçili belgenin izi eşleşmiyor.")
    return raw, object_bytes(raw)


def protected_input(path: Path, roots: tuple[Path, Path]):
    candidate = directory(path.parent) / path.name
    need(all(candidate != root and root not in candidate.parents for root in roots),
         "Seçilen öykü, belge ve görsel, tarif veya ayrık çıktıya gömülemez.")
    return candidate



def paeth(left: int, up: int, corner: int) -> int:
    center = left + up - corner
    a, b, c = abs(center - left), abs(center - up), abs(center - corner)
    if a <= b and a <= c:
        return left
    return up if b <= c else corner


def bounded_still_rows(raw: bytes):
    """Yield the actual decoded scanlines and channel counts after the PNG scope check."""
    width, height = still_dimensions(raw)
    parts = list(png_chunks(raw))
    channels = 3 if parts[0][1][9] == 2 else 4
    row_bytes = width * channels
    bound = height * (1 + row_bytes)
    compressed = b"".join(data for kind, data, _ in parts if kind == b"IDAT")
    stream = zlib.decompressobj()
    try:
        decoded = stream.decompress(compressed, bound + 1)
    except zlib.error as error:
        raise ValueError("Yerel PNG pikselleri çözülemedi.") from error
    need(len(decoded) == bound and stream.eof and not stream.unused_data and not stream.unconsumed_tail,
         "PNG piksel akışı izinli boyut ve sonla eşleşmiyor.")
    prev = bytearray(row_bytes)
    for number in range(height):
        start = number * (row_bytes + 1)
        mode = decoded[start]
        row = bytearray(decoded[start + 1:start + 1 + row_bytes])
        need(mode <= 4, "PNG satır filtresi geçersiz.")
        if mode == 1:
            for i in range(channels, row_bytes):
                row[i] = (row[i] + row[i - channels]) & 255
        elif mode == 2:
            row = bytearray((x + y) & 255 for x, y in zip(row, prev))
        elif mode == 3:
            for i in range(row_bytes):
                left = row[i - channels] if i >= channels else 0
                row[i] = (row[i] + ((left + prev[i]) >> 1)) & 255
        elif mode == 4:
            for i in range(row_bytes):
                left = row[i - channels] if i >= channels else 0
                corner = prev[i - channels] if i >= channels else 0
                row[i] = (row[i] + paeth(left, prev[i], corner)) & 255
        prev = row
        yield row, channels


def pixel_signature(raw: bytes) -> str:
    """Compare bounded decoded pixels, without asserting a genuine camera view."""
    pixels = hashlib.sha256()
    for row, channels in bounded_still_rows(raw):
        width = len(row) // channels
        if channels == 3:
            rgba = bytearray(b"\xff" * (width * 4))
            rgba[0::4], rgba[1::4], rgba[2::4] = row[0::3], row[1::3], row[2::3]
        else:
            rgba = bytearray(row)
            if 0 in rgba[3::4]:
                for i in range(0, len(rgba), 4):
                    if rgba[i + 3] == 0:
                        rgba[i:i + 3] = b"\0\0\0"
        pixels.update(rgba)
    return pixels.hexdigest()


def verify_angles(png: Path, png_hash: str, second: Path, second_hash: str,
                  angle_receipt: Path, receipt_hash: str, browser_hash: str, story_hash: str):
    need(second.name == ANGLE_PNG and second != png,
         "İkinci açı ayrı ve sabit adlı uc-ceyrek.png dosyası olmalı.")
    _, declared = pinned_json(angle_receipt, receipt_hash, ANGLE_LEAF)
    front, _, first_raw = open_regular(png, 8_000_000, True)
    extra, _, second_raw = open_regular(second, 8_000_000, True)
    need(equal_hash(png_hash, front["sha256"]) and equal_hash(second_hash, extra["sha256"]),
         "Ön ve üç çeyrek görsellerin ayrı izleri eşleşmiyor.")
    dims = still_dimensions(first_raw)
    need(dims == still_dimensions(second_raw), "İki karşılaştırma görseli aynı boyutta olmalı.")
    expected = {"surum": 1, "profil": ANGLE_PROFILE, "karakter": ACTOR, "oyku_sha256": story_hash,
                "teslim_sha256": browser_hash, "uc_ceyrek": {"dosya": ANGLE_PNG, **extra,
                    "genislik": dims[0], "yukseklik": dims[1]}}
    need(encode(declared) == encode(expected), "İkinci açı bu öykü ve seçili teslimle eşleşmiyor.")
    need(front["sha256"] != extra["sha256"] and pixel_signature(first_raw) != pixel_signature(second_raw),
         "İki açı aynı görüntü veya aynı pikseller olamaz.")
    return {"belge_sha256": receipt_hash, "uc_ceyrek": expected["uc_ceyrek"]}


def make_handoff(story: Path, actor: str, source: Path, output: Path, png: Path,
                 png_hash: str, browser: Path, browser_hash: str,
                 angles: tuple[Path, str, Path, str] | None = None) -> dict:
    need(actor == ACTOR, "Bu sabit inceleme yalnız seçili Derin karakteri içindir.")
    source, output = directory(source), directory(output)
    need(source != output and source not in output.parents and output not in source.parents,
         "Sabit kaynak ve ayrık teslim farklı klasör ağaçlarında olmalı.")
    story, png, browser = (protected_input(item, (source, output)) for item in (story, png, browser))
    need(len({story, png, browser}) == 3, "Öykü, yazılı inceleme ve görsel ayrı dosyalardır.")
    story_stamp, _, raw_story = open_regular(story, STORY_PLAN_BYTES, True)
    reviewed = parse_story(raw_story)
    need(len(reviewed["characters"]) == 1 and reviewed["characters"][0]["id"] == actor and
         reviewed["characters"][0]["name"] == "Derin", "Öykü seçili tek Derin rolüne ait değil.")
    _, browser_data = pinned_json(browser, browser_hash, BROWSER_LEAF)
    inventory = source_readiness(source)
    assets, scene = collect_outputs(output)
    view = browser_receipt({"karakter": actor, "oyku_sha256": story_stamp["sha256"], "ciktilar": assets},
                           png, png_hash)
    # Compare canonical encodings, not Python equality (True and 1 are distinct JSON).
    need(encode(browser_data) == encode(view), "Seçili görsel ve model, mevcut tarayıcı incelemesiyle eşleşmiyor.")
    compared = None
    if angles is not None:
        receipt, receipt_hash, second, second_hash = angles
        receipt, second = (protected_input(item, (source, output)) for item in (receipt, second))
        need(len({story, png, browser, receipt, second}) == 5,
             "İkinci açı ve belgesi mevcut teslim dosyalarından ayrı olmalıdır.")
        compared = verify_angles(png, png_hash, second, second_hash, receipt, receipt_hash,
                                 browser_hash, story_stamp["sha256"])
    missing = sorted(name for name, entry in inventory["arsivler"].items() if entry["durum"] == "eksik")
    return {"surum": 1, "profil": PROFILE, "politika_sha256": POLICY_SHA,
            "karakter": actor, "oyku_sha256": story_stamp["sha256"], "profil_sabiti": PRESET,
            "kaynak_durumu": "eksik-arsiv" if missing else "sabit-izler-eslesti",
            "eksik_arsivler": missing, "kaynaklar": inventory, "inceleme_sha256": browser_hash,
            "dosyalar": view["dosyalar"], "sahne": scene, "ikinci_aci": compared, "uretim_yetkisi": False}


def verify_handoff(value: dict, path: Path, approval: str, source: Path, output: Path):
    path = protected_input(path, (directory(source), directory(output)))
    raw, declared = pinned_json(path, approval, HANDOFF_LEAF)
    keys(declared, value, "Devir belgesinde eksik veya fazladan alan var.")
    need(declared["uretim_yetkisi"] is False, "Yerel inceleme üretim yetkisi içeremez.")
    need(raw == encode(value), "Politika, kaynak, öykü veya seçili teslim değişti; yeniden incele.")


def main():
    parser = argparse.ArgumentParser(description="Tek Derin teslimi için yerel, çalıştırmayan inceleme devri.")
    modes = parser.add_subparsers(dest="action", required=True)
    for action in ("goster", "dogrula"):
        sub = modes.add_parser(action)
        for switch in ("oyku", "kaynak", "teslim", "goruntu", "inceleme"):
            sub.add_argument("--" + switch, type=Path, required=True)
        for switch in ("karakter", "goruntu-onayi", "inceleme-onayi"):
            sub.add_argument("--" + switch, required=True)
        sub.add_argument("--aci-belgesi", type=Path)
        sub.add_argument("--aci-onayi")
        sub.add_argument("--uc-ceyrek", type=Path)
        sub.add_argument("--uc-ceyrek-onayi")
        if action == "dogrula":
            sub.add_argument("--belge", type=Path, required=True)
            sub.add_argument("--onay", required=True)
    args = parser.parse_args()
    try:
        angle_parts = (args.aci_belgesi, args.aci_onayi, args.uc_ceyrek, args.uc_ceyrek_onayi)
        need(not any(part is not None for part in angle_parts) or all(part is not None for part in angle_parts),
             "İki açı için belge, görsel ve her ikisinin ayrı izini seç.")
        value = make_handoff(args.oyku, args.karakter, args.kaynak, args.teslim, args.goruntu,
                             args.goruntu_onayi, args.inceleme, args.inceleme_onayi,
                             angle_parts if angle_parts[0] is not None else None)
        if args.action == "goster":
            print(encode(value).decode("utf-8"), end="")
        else:
            verify_handoff(value, args.belge, args.onay, args.kaynak, args.teslim)
            print("AURA tek karakter inceleme devri doğrulandı:", args.onay)
            print("Dosya, üretim yetkisi veya modelin üretim kökenini kanıtlamaz.")
            if value["eksik_arsivler"]:
                print("Sabit arşivler eksik:", ", ".join(value["eksik_arsivler"]))
    except (ValueError, OSError, KeyError, IndexError, TypeError, AttributeError, struct.error, StoryExportError) as error:
        parser.exit(1, f"Yerel inceleme devri tamamlanmadı: {error}\n")


if __name__ == "__main__":
    main()
