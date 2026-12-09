"""Portable replay of local RGB evidence for an already-approved Blender mouth packet."""
from __future__ import annotations

from html import escape
from pathlib import Path
import tempfile

import story_portrait_review_sheets as single
import story_portrait_review_sheets_mouth as mouth
import story_portrait_review_sheets_pair as pair
from story_portrait_review_sheets_material import asset, same
from story_portrait_review_sheets_mouth_pixels import (
    ATLAS_H, ATLAS_W, BASE_MARGIN, H, MAPS, RING, SHADES, THRESHOLD, W, ZONES, focus, measure_frames,
)
from story_portrait_review_sheets_mouth_values import LABELS, MAX_IMAGE, POSE, SIDES, image_name
from story_portrait_review_sheets_silhouette import pairs_inputs, proof_inventory

RECEIPT = "aura-portre-agiz-rgb.json"
INDEX = "agiz-rgb-inceleme.html"
PROFILE = "ortak-kadraj-agiz-rgb-1"
MAX_JSON = 25_000
MAX_INDEX = 24_000
MAX_BOARD = 550_000


def atlas_name(pose):
    return f"{pose}-rgb.png"


def frame_set(path, proof):
    output = {}
    seen = proof["bicimler"]
    for pose, entry in zip(POSE, seen, strict=True):
        single.check(entry["kimlik"] == pose, "Doğrulanmış yakın plan biçim sırası değişti.")
        output[pose] = {}
        for side in SIDES:
            name = image_name(side, pose)
            raw = single.regular(path / name, MAX_IMAGE)
            single.check(same(asset(name, raw), entry[side]["kare"]),
                         "Blender yakın plan karesi RGB inceleme sırasında değişti.")
            output[pose][side] = raw
    return output


def prepare(path, approval, shared_path, shared_approval, first, last, story):
    original = mouth.verify(path, approval, shared_path, shared_approval, first, last, story)
    shared = pair.verify_pair(shared_path, shared_approval)
    pictures = frame_set(path, original)
    area = focus(original["kadraj"], shared["kadraj"]["kameralar"][0])
    return original, pictures, area, shared


def generate(proof, pictures, area):
    neutral = tuple(pictures["dinlen"][side] for side in SIDES)
    for pose, entry in zip(POSE, proof["bicimler"], strict=True):
        old, new = (pictures[pose][side] for side in SIDES)
        evidence, board = measure_frames(*neutral, old, new, area)
        single.check(len(board) <= MAX_BOARD, "Yerel RGB levha dosya boyutunu aştı.")
        yield ({"kimlik": pose, "once_kare_sha256": entry["once"]["kare"]["sha256"],
                "sonra_kare_sha256": entry["sonra"]["kare"]["sha256"],
                **evidence, "levha": asset(atlas_name(pose), board)}, board)


def content(proof, approval, area, poses):
    return {"surum": 1, "profil": PROFILE, "agiz_sha256": approval, "cift_sha256": proof["cift_sha256"],
            "karakter": proof["karakter"], "oyku_sha256": proof["oyku_sha256"],
            "once_glb_sha256": proof["once_glb_sha256"], "sonra_glb_sha256": proof["sonra_glb_sha256"],
            "kare_genislik": W, "kare_yukseklik": H, "levha_genislik": ATLAS_W, "levha_yukseklik": ATLAS_H,
            "kanal_esigi": THRESHOLD, "odak_payi": BASE_MARGIN, "cevre_payi": RING, "bolgeler": area,
            "bicimler": poses}


def stats_cards(orientation, suffix):
    row = []
    for key, title in zip(ZONES, ("Ağız odağı", "Çevre bileziği"), strict=True):
        data = orientation[key]
        row.append(f'<dt>{title}, {suffix}</dt><dd>{data["esik_ustu"]} / {data["piksel"]} eşik üstü · '
                   f'En yüksek {data["tepe"]} · %95 sınırı {data["yuzdelik95"]} · '
                   f'Ortalama {data["ortalama_q"] / 1000:.2f}</dd>')
    return "".join(row)


def render_index(proof):
    cards = []
    for pose in proof["bicimler"]:
        shape = LABELS[pose["kimlik"]]
        stats = "".join(stats_cards(pose[kind], title) for kind, title in
                        zip(MAPS, ("ham fark", "nötre göre fark"), strict=True))
        file = pose["levha"]["dosya"]
        cards.append(f'<section><h2>{shape}</h2><figure><img src="{file}" width="{ATLAS_W}" height="{ATLAS_H}" '
                     f'alt="{shape} · önce, sonra, ham fark ve nötre göre fark">'
                     '<figcaption>Üstte: önce / sonra. Altta: ham fark / nötre göre fark.</figcaption></figure>'
                     f'<dl>{stats}</dl></section>')
    legend = []
    for rgb, label in zip(SHADES, ("0–7", "8–19", "20–44", "45–89", "90 ve üzeri"), strict=True):
        channel = " ".join(map(str, rgb))
        legend.append(f'<span><i style="background:rgb({channel})"></i>{label}</span>')
    return ("""<!doctype html>
<html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'">
<title>AURA ağız yakın planında bölgesel görüntü farkı</title>
<style>body{max-width:71rem;margin:auto;padding:1rem;background:#111720;color:#eef4fb;font:1rem system-ui;line-height:1.55}
section{padding:.75rem;border:1px solid #71859c;border-radius:.45rem;margin:0}figure,dd{margin:0}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,26rem),1fr));gap:.9rem}
img{display:block;width:min(100%,456px);height:auto}figcaption{font-size:.87rem}dt{font-weight:bold}
h2{font-size:1.22rem;margin:.1rem 0 .45rem}.legend{display:flex;flex-wrap:wrap;gap:.45rem .85rem}
.legend i{display:inline-block;width:1em;height:1em;margin-inline-end:.28em}
</style><h1>Blender yakın planında görüntü farkı</h1>
""" + f"<p>Seçilen karakter: {escape(proof['karakter'])}.</p>" + """
<p>Turkuaz çizgi, iki sürümün bütün ağız biçimlerinden ortak kameraya düşen ölçülü alanı çevreler.
Dış çizgi sekiz piksellik çevre bileziğini ayırır. Ham fark aynı konumdaki görüntü kodunu karşılaştırır.
Nötre göre fark, her sürümün nötr görünüşünü önce çıkarır; bu yüzden önceden var olan renk farkını ayrıca görebilirsin.</p>
<p>Bunlar kaynak Blender karelerinden gelen 8 bit RGB kanal kodlarıdır; nötre göre fark iki işaretli farkın
farkıdır ve 510’a kadar çıkabilir. Pozla birlikte görülen fark tek başına geometri, malzeme, dudak eşleme,
algısal renk veya gerçek kişi doğrulaması değildir. Gerçek ağ değişikliği için ayrı ağız biçimi vektörlerine bak.</p>
""" + f'<p class="legend">{"".join(legend)}</p><main>{"".join(cards)}</main></html>\n').encode()


def publish(path, approval, shared_path, shared_approval, first, last, story, target):
    initial = proof_inventory(shared_path)
    proof, pictures, area, shared = prepare(path, approval, shared_path, shared_approval, first, last, story)
    sources = pairs_inputs(shared, first, last, story)
    destination = single.prepare_output(sources, target)
    single.check(not any(destination.parent.is_relative_to(folder.resolve()) for folder in (path, shared_path)),
                 "RGB incelemesi ortak kadraj ve ağız raporu klasörlerinin dışında hazırlanmalı.")
    with tempfile.TemporaryDirectory(prefix=".aura-portre-agiz-rgb-", dir=destination.parent) as temp:
        delivery = Path(temp) / "teslim"
        delivery.mkdir()
        entries = []
        for record, board in generate(proof, pictures, area):
            entries.append(record)
            (delivery / record["levha"]["dosya"]).write_bytes(board)
        value = content(proof, approval, area, entries)
        raw, html = single.encode(value), render_index(value)
        single.check(len(raw) <= MAX_JSON and len(html) <= MAX_INDEX, "Yakın plan RGB makbuzu dosya sınırlarını aştı.")
        (delivery / RECEIPT).write_bytes(raw)
        (delivery / INDEX).write_bytes(html)
        single.check(proof == mouth.verify(path, approval, shared_path, shared_approval, first, last, story),
                     "Onaylı ağız makbuzu işlem sırasında değişti.")
        single.check(initial == proof_inventory(shared_path), "Onaylı ortak kadraj işlem sırasında değişti.")
        for item in sources:
            single.assert_source_preserved(item)
        single._new_output(delivery, destination)
    return single.sha(raw)


def verify(delivery, receipt_approval, path, approval, shared_path, shared_approval, first, last, story):
    single.known_dir(delivery)
    names = {RECEIPT, INDEX, *(atlas_name(pose) for pose in POSE)}
    single.check({entry.name for entry in delivery.iterdir()} == names,
                 "Yerel RGB incelemesi yalnız beklenen makbuz ve levhaları içermeli.")
    raw = single.regular(delivery / RECEIPT, MAX_JSON)
    single.check(single.match_sha(receipt_approval) and single.sha(raw) == receipt_approval,
                 "RGB inceleme makbuzunun tam izi onayla eşleşmiyor.")
    proof, pictures, area, _ = prepare(path, approval, shared_path, shared_approval, first, last, story)
    entries = []
    for record, image in generate(proof, pictures, area):
        given = single.regular(delivery / record["levha"]["dosya"], MAX_BOARD)
        single.check(given == image, "RGB levhası onaylı gerçek karelerden oluşan aynı levha değil.")
        entries.append(record)
    expected = content(proof, approval, area, entries)
    single.check(same(single.decode(raw), expected), "RGB ölçümleri onaylı Blender karelerinin sayımıyla uyuşmuyor.")
    single.check(single.regular(delivery / INDEX, MAX_INDEX) == render_index(expected),
                 "Yerel RGB inceleme sayfası doğrulanmış içerikle eşleşmiyor.")
    return expected


def add_commands(cmds):
    for action, text in (("uret", "Onaylı Blender karelerinden kalibre ağız RGB farkını çıkar."),
                         ("dogrula", "Daha önce hesaplanan kalibre RGB levhalarını yeniden say.")):
        command = cmds.add_parser(f"agiz-goruntu-{action}", help=text)
        command.add_argument("--agiz", type=Path, required=True)
        command.add_argument("--agiz-onayi", required=True)
        command.add_argument("--cift", type=Path, required=True)
        command.add_argument("--cift-onayi", required=True)
        command.add_argument("--once-paket", type=Path, required=True)
        command.add_argument("--sonra-paket", type=Path, required=True)
        command.add_argument("--oyku", type=Path, required=True)
        if action == "uret":
            command.add_argument("--cikti", type=Path, required=True)
        else:
            command.add_argument("--inceleme", type=Path, required=True)
            command.add_argument("--rapor-onayi", required=True)


def run_command(args):
    signed = (args.agiz, args.agiz_onayi, args.cift, args.cift_onayi, args.once_paket, args.sonra_paket, args.oyku)
    if args.action == "agiz-goruntu-dogrula":
        verify(args.inceleme, args.rapor_onayi, *signed)
        print("Ağız RGB farkı, onaylı Blender karelerinden çevrimdışı yeniden sayıldı.")
    else:
        result = publish(*signed, args.cikti)
        print(f"Yerel ağız RGB inceleme makbuzu (SHA-256): {result}")
