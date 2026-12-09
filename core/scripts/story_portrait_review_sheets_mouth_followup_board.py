"""Create and replay native follow-up spatial evidence from exact two approved dockets."""
from __future__ import annotations

from html import escape
from pathlib import Path
import tempfile

import story_portrait_review_sheets as single
import story_portrait_review_sheets_mouth_followup as follow
import story_portrait_review_sheets_mouth_marks as marks
from story_portrait_review_sheets_material import asset, same
from story_portrait_review_sheets_mouth_followup_board_pixels import (
    AWAY, CHANNELS, CODE_BYTES, GAP, HEIGHT, MAX_BOARD, NEUTRAL, TOWARD, WIDTH, ZOOM, build, decode,
)
from story_portrait_review_sheets_mouth_marks_pixels import RADIUS, TILE
from story_portrait_review_sheets_mouth_pixels import SHADES, summary
from story_portrait_review_sheets_mouth_followup_pixels import trend
from story_portrait_review_sheets_mouth_values import LABELS

PROFILE = "ortak-baslangic-agiz-izlem-levhasi-1"
RECEIPT = "aura-portre-agiz-izlem-levhasi.json"
INDEX = "agiz-izlem-levhasi.html"
MAX_JSON = 14_000
MAX_INDEX = 18_000
LABELS_6 = ("Önceki aday B", "Yeni aday C", "B → C ham fark", "B → C nötre göre fark",
            "A’ya uzaklığın ham değişimi", "A’ya uzaklığın nötre göre değişimi")


def filenames(i):
    return f"{i:02}-levha.png", f"{i:02}-kodlar.i16"


def origins(report, approval, previous, next_case):
    audit = follow.verify(report, approval, previous, next_case)
    verified = [marks.verified(case.dossier, case.approval) for case in (previous, next_case)]
    return audit, verified


def build_cards(audit, inputs):
    boards = [{follow.pick_key(entry): content[entry["levha"]["dosya"]] for entry in packet["isaretler"]}
              for packet, content in inputs]
    for i, original in enumerate(audit["isaretler"], start=1):
        chosen = follow.pick_key(original)
        before, later = (files[chosen] for files in boards)
        single.check(single.sha(before) == original["onceki_levha_sha256"] and
                     single.sha(later) == original["yeni_levha_sha256"],
                     "İzlem için onaylı yerel işaret girdisi değişti.")
        image, integers = build(before, later)
        samples = decode(integers)
        center = samples[TILE * RADIUS + RADIUS]
        expected = [original[k]["merkez"][field] for field in ("iki_aday_farki", "fark")
                    for k in ("ham", "notre_gore")]
        single.check(tuple(expected) == center, "Levhanın merkez kodları doğrulanmış izlem makbuzuyla eşleşmiyor.")
        for index, key in enumerate(("ham", "notre_gore")):
            direct = [row[index] for row in samples]
            signed = [row[index + 2] for row in samples]
            single.check(same(summary(direct), original[key]["iki_aday_dogrudan"]) and
                         same(trend([0] * len(signed), signed), original[key]["odaga_uzaklik_degisimi"]),
                         "Levhanın tüm 81 noktasının özeti onaylı izlem makbuzuyla eşleşmiyor.")
        image_name, values_name = filenames(i)
        entry = {**{k: original[k] for k in (*marks.PICK_KEYS, "kare_xy", "onceki_levha_sha256", "yeni_levha_sha256")},
                 "merkez": dict(zip(CHANNELS, center, strict=True)),
                 "levha": asset(image_name, image), "kodlar": asset(values_name, integers)}
        yield entry, {image_name: image, values_name: integers}


def receipt(audit, approval, items):
    return {"surum": 1, "profil": PROFILE, "izlem_sha256": approval, "karakter": audit["karakter"],
            "oyku_sha256": audit["oyku_sha256"], "onceki_isaret_sha256": audit["onceki"]["isaret_sha256"],
            "yeni_isaret_sha256": audit["yeni"]["isaret_sha256"], "ornek": TILE, "buyutme": ZOOM,
            "genislik": WIDTH, "yukseklik": HEIGHT, "ayirici": GAP, "yon_esigi": follow.LIMIT,
            "kod_sirasi": list(CHANNELS), "isaretler": items}


def swatches(colors, title):
    row = []
    for color in colors:
        css = " ".join(str(channel) for channel in color)
        row.append(f'<i style="background:rgb({css})"></i>')
    return f'<span>{"".join(row)}{title}</span>'


def render(proof):
    cards = []
    for index, row in enumerate(proof["isaretler"], start=1):
        img = row["levha"]["dosya"]
        topic = marks.TOPICS[row["konu"]]
        shape = LABELS[row["bicim"]]
        x, y = row["kare_xy"]
        values = row["merkez"]
        cards.append(f'<section><h2>{index}. {shape} · {topic}</h2><p>Tam kare: ({x}, {y}).</p>'
                     f'<img src="{img}" width="{WIDTH}" height="{HEIGHT}" alt="{shape}, {topic}; altı yerel dizi">'
                     f'<p>B→C merkez kodu: {values["ham"]} ham, {values["notre_gore"]} nötre göre. '
                     f'A’ya uzaklık değişimi: {values["ham_yon"]} ham, {values["notre_gore_yon"]} nötre göre.</p></section>')
    order = "".join(f"<li>{LABELS_6[i]} / {LABELS_6[i + 1]}</li>" for i in range(0, 6, 2))
    legend = "".join((swatches(SHADES, "B–C: 0–7 / 8–19 / 20–44 / 45–89 / 90+"),
                      swatches((NEUTRAL,), "A’ya göre: eşik içi"),
                      swatches(TOWARD, "A’ya yaklaştı · 3–19 / 20–44 / 45–89 / 90+"),
                      swatches(AWAY, "A’dan uzaklaştı · 3–19 / 20–44 / 45–89 / 90+")))
    return ("""<!doctype html>
<html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'">
<title>AURA ağız izlemi: uzamsal inceleme</title>
<style>body{max-width:69rem;margin:auto;padding:1rem;background:#111720;color:#eef4fb;font:1rem system-ui;line-height:1.55}
section{padding:.75rem;border:1px solid #71859c;border-radius:.45rem;margin:0}img{display:block;width:min(100%,224px);height:auto;image-rendering:pixelated}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,18rem),1fr));gap:.9rem}
h2{font-size:1.15rem;margin:.1rem 0}.legend{display:flex;flex-wrap:wrap;gap:.45rem .8rem}
.legend i{display:inline-block;width:.88em;height:.88em;margin-inline-end:.19em}
</style><h1>İki revizyonun 12 kat piksel levhası</h1>
""" + f"<p>Kurgusal karakter: {escape(proof['karakter'])}.</p><ol>{order}</ol>" + """
<p>Her kare, onaylı 9×9 kaynaktaki tek pikseli 12×12 tıpatıp aynı pikselle gösterir; ek ayrıntı üretilmez.
Üstte iki adayın gerçek Blender görüntüsü, ortada doğrudan B–C farkı, altta ortak A’ya olan uzaklığın
işaretli değişimi yer alır. Bunlar görüntü kodlarıdır; yaklaşma bir düzeltme ya da geometri doğrulaması değildir.</p>
""" + f'<p class="legend">{legend}</p><main>{"".join(cards)}</main></html>\n').encode()


def new_output(path, source, previous, later):
    target = follow.new_output(path, (previous, later))
    single.check(not target.parent.is_relative_to(source.resolve()),
                 "Piksel levhasını onaylı üst izlem klasörünün dışında hazırla.")
    return target


def publish(source, approval, previous, next_case, target):
    output = new_output(target, source, previous, next_case)
    known, inputs = origins(source, approval, previous, next_case)
    with tempfile.TemporaryDirectory(prefix=".aura-portre-izlem-levhasi-", dir=output.parent) as temp:
        dest = Path(temp) / "teslim"
        dest.mkdir()
        entries = []
        for entry, images in build_cards(known, inputs):
            entries.append(entry)
            for file, raw in images.items():
                (dest / file).write_bytes(raw)
        expected = receipt(known, approval, entries)
        raw, html = single.encode(expected), render(expected)
        single.check(len(raw) <= MAX_JSON and len(html) <= MAX_INDEX, "İzlem levhası makbuzu dosya sınırlarını aştı.")
        (dest / RECEIPT).write_bytes(raw)
        (dest / INDEX).write_bytes(html)
        single.check(same(verify(dest, single.sha(raw), source, approval, previous, next_case), expected),
                     "Onaylı izlem girdisi veya yerel levhalar işlem sırasında değişti.")
        single._new_output(dest, output)
    return single.sha(raw)


def verify(delivery, approved, source, approval, previous, next_case):
    single.known_dir(delivery)
    raw = single.regular(delivery / RECEIPT, MAX_JSON)
    single.check(single.match_sha(approved) and single.sha(raw) == approved,
                 "İzlem levhası makbuzu onaylanan tam ize uymuyor.")
    audit, inputs = origins(source, approval, previous, next_case)
    names = {RECEIPT, INDEX, *(file for i in range(1, len(audit["isaretler"]) + 1) for file in filenames(i))}
    single.check({entry.name for entry in delivery.iterdir()} == names,
                 "İzlem levhası yalnız sabit yerel görüntü ve kesin kod dosyalarını içermeli.")
    result = []
    for entry, files in build_cards(audit, inputs):
        for file, body in files.items():
            limit = MAX_BOARD if file.endswith(".png") else CODE_BYTES
            single.check(single.regular(delivery / file, limit) == body,
                         "İzlem levhası veya kesin kod haritası onaylı gerçek nokta örneklerinden gelmiyor.")
        result.append(entry)
    expected = receipt(audit, approval, result)
    single.check(same(single.decode(raw), expected), "Levha makbuzu onaylı tam izlem kaynaklarına uymuyor.")
    single.check(single.regular(delivery / INDEX, MAX_INDEX) == render(expected),
                 "Levha sayfası aynı doğrulanmış içerikle eşleşmiyor.")
    return expected


def pixel(delivery, proof, which, x, y):
    items = proof["isaretler"]
    single.check(all(type(v) is int for v in (which, x, y)) and 1 <= which <= len(items) and 0 <= x < TILE and 0 <= y < TILE,
                 "Bir işaret sıra numarası ve 9×9 levha içinde bir piksel seç.")
    entry = items[which - 1]
    raw = single.regular(delivery / filenames(which)[1], CODE_BYTES)
    single.check(same(asset(filenames(which)[1], raw), entry["kodlar"]),
                 "Onaylı yerel renk kodu denetimden sonra değişti.")
    ox, oy = entry["kare_xy"]
    return {"isaret": which, "ornek_xy": [x, y], "kare_xy": [ox + x - RADIUS, oy + y - RADIUS],
            **dict(zip(CHANNELS, decode(raw)[y * TILE + x], strict=True))}


def add_commands(cmds):
    for action, description in (
        ("uret", "Onaylı iki ağız revizyonunun aynı işaretinde yerel 12 kat piksel levhası hazırla."),
        ("dogrula", "Onaylı iki işaret incelemesiyle yerel levha ve tam piksel kodlarını yeniden kur."),
        ("nokta", "Doğrulanan 9×9 levhada seçilen pikselin tam kare konumunu ve dört kodunu oku."),
    ):
        command = cmds.add_parser(f"agiz-izlem-levha-{action}", help=description)
        for side in ("onceki", "yeni"):
            command.add_argument(f"--{side}-isaretler", type=Path, required=True)
            command.add_argument(f"--{side}-onayi", required=True)
            command.add_argument(f"--{side}-rgb-makbuzu", type=Path, required=True)
        command.add_argument("--izlem", type=Path, required=True)
        command.add_argument("--izlem-onayi", required=True)
        if action == "uret":
            command.add_argument("--cikti", type=Path, required=True)
        else:
            command.add_argument("--levhalar", type=Path, required=True)
            command.add_argument("--levha-onayi", required=True)
        if action == "nokta":
            command.add_argument("--isaret", type=int, required=True)
            command.add_argument("--x", type=int, required=True)
            command.add_argument("--y", type=int, required=True)


def run_command(args):
    groups = tuple(follow.Case(getattr(args, f"{key}_isaretler"), getattr(args, f"{key}_onayi"),
                               getattr(args, f"{key}_rgb_makbuzu")) for key in ("onceki", "yeni"))
    mode = args.action.rsplit("-", 1)[-1]
    if mode == "uret":
        answer = publish(args.izlem, args.izlem_onayi, *groups, args.cikti)
        print(f"Yerel 12 kat izlem levhası makbuzu (SHA-256): {answer}")
        return
    approval = verify(args.levhalar, args.levha_onayi, args.izlem, args.izlem_onayi, *groups)
    if mode == "nokta":
        print(single.encode(pixel(args.levhalar, approval, args.isaret, args.x, args.y)).decode(), end="")
    else:
        print("12 kat izlem levhaları ve kesin kodlar onaylı iki işaret incelemesiyle çevrimdışı doğrulandı.")
