"""Approved portable portrait review docket with bounded, selected pixel annotations."""
from __future__ import annotations

from html import escape
from pathlib import Path
import tempfile

import story_portrait_review_sheets as single
import story_portrait_review_sheets_mouth_rgb as rgb
from story_portrait_review_sheets_material import asset, same
from story_portrait_review_sheets_mouth_excerpt import identity
from story_portrait_review_sheets_mouth_excerpt_pixels import SHOTS, region
from story_portrait_review_sheets_mouth_marks_pixels import (
    DIMENSION, MAX_BOARD, RADIUS, TILE, build_board, clip_window, measurements, read_board, valid_point,
)
from story_portrait_review_sheets_mouth_pixels import H, THRESHOLD, W
from story_portrait_review_sheets_mouth_values import LABELS, MAX_IMAGE, POSE, image_name
from story_portrait_review_sheets_silhouette import pairs_inputs

PROFILE = "ortak-kadraj-agiz-isaretleri-1"
RECEIPT = "aura-portre-agiz-isaretleri.json"
INDEX = "agiz-isaretleri.html"
MAX_JSON = 23_000
MAX_INDEX = 21_000
MAX_SELECTION = 4_000
MAX_PICKS = 6
SELECTION = ("surum", "karakter", "rgb_sha256", "isaretler")
PICK_KEYS = ("bicim", "konu", "konum")
ROOT = (
    "surum", "profil", "karakter", "kaynak", "secim_dosya_sha256", "secim_icerik_sha256",
    "kare_genislik", "kare_yukseklik", "odak", "yari_cap", "kanal_esigi", "isaretler",
)
ORIGINS = ("rgb_sha256", "agiz_sha256", "cift_sha256")
CARD = (*PICK_KEYS, "kare_xy", "kare_izleri", "merkez", "cevre", "levha")
TOPICS = {"kenar": "Dudak kenarı", "kapanis": "Dudak kapanışı", "golge": "Gölge",
          "malzeme": "Malzeme", "genel": "Genel inceleme"}


def legal_sources(value):
    origins = single.closed(value, ORIGINS, "Ağız işareti kaynak izleri")
    single.check(all(single.match_sha(v) for v in origins.values()) and len(set(origins.values())) == len(ORIGINS),
                 "Ağız işaretlerinin kaynak izleri geçersiz.")
    return origins


def parse_selection(row):
    doc = single.closed(row, SELECTION, "Ağız işareti seçimi")
    single.check(type(doc["surum"]) is int and doc["surum"] == 1 and identity(doc["karakter"]) and
                 single.match_sha(doc["rgb_sha256"]) and type(doc["isaretler"]) is list and
                 1 <= len(doc["isaretler"]) <= MAX_PICKS,
                 "Bir oyuncu, tam RGB izi ve bir ila altı ağız işareti seç.")
    seen = set()
    normalized = []
    for entry in doc["isaretler"]:
        item = single.closed(entry, PICK_KEYS, "Ağız işareti")
        pose, topic, xy = (item[key] for key in PICK_KEYS)
        single.check(type(pose) is str and pose in POSE and type(topic) is str and topic in TOPICS and
                     type(xy) is list and len(xy) == 2 and all(type(k) is int for k in xy) and
                     0 <= xy[0] < W and 0 <= xy[1] < H,
                     "İşaret yalnız sabit ağız biçimi, konu ve yerel piksel koordinatı içerir.")
        token = (pose, *xy)
        single.check(token not in seen, "Bir ağız biçiminde aynı işaret konumu yinelenemez.")
        seen.add(token)
        normalized.append({key: item[key] for key in PICK_KEYS})
    return {"surum": 1, "karakter": doc["karakter"], "rgb_sha256": doc["rgb_sha256"], "isaretler": normalized}


def read_selection(path, approval):
    raw = single.regular(path, MAX_SELECTION)
    single.check(single.match_sha(approval) and single.sha(raw) == approval,
                 "İşaret seçiminin tam dosya izi onayla eşleşmiyor.")
    return parse_selection(single.decode(raw))


def nice_number(value):
    return str(value).replace(".", ",")


def filename(index):
    return f"{index:02}-isaret.png"


def record(index, selected, box, traces, raw):
    native_xy = valid_point(selected["konum"], box)
    _ = single.closed(traces, SHOTS, "İşaret tam kare izleri")
    single.check(all(single.match_sha(handed) for handed in traces.values()), "Kartın tam kare izleri geçersiz.")
    layers = read_board(raw)
    if selected["bicim"] == "dinlen":
        single.check(all(layers[f"{side}-notr"] == layers[f"{side}-bicim"] and
                         traces[f"{side}-notr"] == traces[f"{side}-bicim"] for side in ("once", "sonra")),
                     "Nötr işaretin iki görünümü aynı giriş karesinden gelmeli.")
    measured, neighborhood = measurements(layers)
    return {**selected, "kare_xy": native_xy, "kare_izleri": traces, "merkez": measured,
            "cevre": neighborhood, "levha": asset(filename(index), raw)}


def content(selected, approved_selection, origins, zone, cards):
    return {"surum": 1, "profil": PROFILE, "karakter": selected["karakter"], "kaynak": origins,
            "secim_dosya_sha256": approved_selection, "secim_icerik_sha256": single.sha(single.encode(selected)),
            "kare_genislik": W, "kare_yukseklik": H, "odak": zone,
            "yari_cap": RADIUS, "kanal_esigi": THRESHOLD, "isaretler": cards}


def render(value):
    notes = []
    for i, item in enumerate(value["isaretler"], start=1):
        pose, topic = LABELS[item["bicim"]], TOPICS[item["konu"]]
        image = item["levha"]["dosya"]
        img = f'<img src="{image}" width="{DIMENSION}" height="{DIMENSION}" alt="{pose}, {topic}; dört gerçek piksel örneği">'
        around = item["cevre"]
        dt = []
        for label, key in (("Ham fark", "ham"), ("Nötre göre fark", "notre_gore")):
            metric = around[key]
            dt.append(f'<dt>{label}, merkez / çevre</dt><dd>{item["merkez"][key]} merkez kodu; '
                      f'{metric["esik_ustu"]} / {metric["piksel"]} eşikte veya üstünde; '
                      f'ortalama {nice_number(round(metric["ortalama_q"] / 1000, 3))}.</dd>')
        x, y = item["kare_xy"]
        notes.append(f'<section><h2>{i}. {pose} · {topic}</h2><p>Tam kare: ({x}, {y}).</p><figure>{img}'
                     '<figcaption>Üst: önceki ve sonraki nötr. Alt: önceki ve sonraki seçilen biçim.</figcaption>'
                     f'</figure><dl>{"".join(dt)}</dl></section>')
    return ("""<!doctype html>
<html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'">
<title>AURA yerel ağız inceleme işaretleri</title>
<style>body{max-width:60rem;margin:auto;padding:1rem;background:#111720;color:#eef4fb;font:1rem system-ui;line-height:1.55}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,22rem),1fr));gap:.8rem}section{border:1px solid #71859c;padding:.6rem}
img{image-rendering:pixelated;width:min(100%,180px);height:auto;display:block}figure{margin:.4rem 0}dd{margin:0 0 .4rem}
figcaption{font-size:.87rem}dt{font-weight:bold}h2{font-size:1.22rem;margin:.1rem 0}
</style><h1>Onaylı ağız inceleme işaretleri</h1>
""" + f"<p>Kurgusal karakter: {escape(value['karakter'])}.</p>" + """
<p>Her işaret yalnız aynı yerin dört küçük 9×9 RGB örneğini taşır. Konu, inceleyen kişinin seçtiği etikettir;
ölçümün nedenini teşhis etmez. Tam portre, ağ ve kullanıcı notu taşınmaz.</p>
<p>Koordinatlar tam Blender yakın planının sol üstünden sıfırla başlar. Tam kaynak doğrulaması ayrı bir sahibi
işlemidir; alıcının paketi, yalnız ekli örnekleri çevrimdışı yeniden sayabilir. Renk farkı gerçek geometri
değişikliği, algısal renk veya konuşma kalitesi değildir.</p>
""" + f'<main>{"".join(notes)}</main></html>\n').encode()


def lineage(path, rgb_approval, parents, selected, selection_approval):
    parent = rgb.verify(path, rgb_approval, *parents)
    single.check(selected["rgb_sha256"] == rgb_approval and selected["karakter"] == parent["karakter"],
                 "İşaretler aynı onaylı RGB raporu ve aynı kurgusal oyuncuyu seçmeli.")
    zone = parent["bolgeler"]["odak"]
    all_frames = {}
    images, indexes = {}, []
    for i, pick in enumerate(selected["isaretler"], start=1):
        native_xy = valid_point(pick["konum"], zone)
        chosen = pick["bicim"]
        views = (("dinlen", "notr"), (chosen, "bicim"))
        tiles, digests = {}, {}
        for pose, label in views:
            row = parent["bicimler"][POSE.index(pose)]
            for side in ("once", "sonra"):
                full_name = image_name(side, pose)
                approved = row[f"{side}_kare_sha256"]
                if full_name not in all_frames:
                    all_frames[full_name] = single.regular(parents[0] / full_name, MAX_IMAGE)
                raw = all_frames[full_name]
                single.check(single.sha(raw) == approved, "İşaretin onaylı gerçek Blender karesi değişti.")
                key = f"{side}-{label}"
                digests[key] = approved
                tiles[key] = clip_window(raw, native_xy)
        board = build_board(tiles)
        images[filename(i)] = board
        indexes.append(record(i, pick, zone, digests, board))
    origins = legal_sources({"rgb_sha256": rgb_approval, "agiz_sha256": parent["agiz_sha256"],
                             "cift_sha256": parent["cift_sha256"]})
    return content(selected, selection_approval, origins, zone, indexes), images


def verified(delivery, approval):
    single.known_dir(delivery)
    raw = single.regular(delivery / RECEIPT, MAX_JSON)
    single.check(single.match_sha(approval) and single.sha(raw) == approval,
                 "İşaret makbuzu onaylanan tam ize uymuyor.")
    source = single.closed(single.decode(raw), ROOT, "Yerel ağız işaretleri")
    origins = legal_sources(source["kaynak"])
    cards = source["isaretler"]
    single.check(type(cards) is list and 1 <= len(cards) <= MAX_PICKS,
                 "Bir pakette yalnız bir ila altı işaret olabilir.")
    for item in cards:
        single.closed(item, CARD, "Yerel işaret kartı")
    chosen = parse_selection({"surum": 1, "karakter": source["karakter"], "rgb_sha256": origins["rgb_sha256"],
                              "isaretler": [{k: entry[k] for k in PICK_KEYS} for entry in cards]})
    selection_approval = source["secim_dosya_sha256"]
    single.check(single.match_sha(selection_approval), "İşaret seçim dosya izi geçersiz.")
    names = {RECEIPT, INDEX, *(filename(i) for i in range(1, len(cards) + 1))}
    single.check({entry.name for entry in delivery.iterdir()} == names,
                 "İşaret paketi yalnız sabit makbuz ve küçük onaylı levhaları içermeli.")
    box = source["odak"]
    _ = region(box)
    images, received = {}, []
    for i, (entry, item) in enumerate(zip(cards, chosen["isaretler"], strict=True), start=1):
        file = filename(i)
        images[file] = single.regular(delivery / file, MAX_BOARD)
        received.append(record(i, item, box, entry["kare_izleri"], images[file]))
    expected = content(chosen, selection_approval, origins, box, received)
    single.check(same(source, expected), "İşaret konumu veya yerel piksel sayımı paketteki levhalarla uyuşmuyor.")
    single.check(single.regular(delivery / INDEX, MAX_INDEX) == render(expected),
                 "İşaretlerin yerel sunumu onaylanan küçük levhalarla eşleşmiyor.")
    return expected, images


def publish(path, rgb_approval, parents, selection, selection_approval, target):
    selected = read_selection(selection, selection_approval)
    value, boards = lineage(path, rgb_approval, parents, selected, selection_approval)
    mouth_path, mouth_approval, pair_path, pair_approval, first, last, story = parents
    shared = rgb.pair.verify_pair(pair_path, pair_approval)
    editions = pairs_inputs(shared, first, last, story)
    output = single.prepare_output(editions, target)
    single.check(not any(output.parent.is_relative_to(folder.resolve())
                         for folder in (path, mouth_path, pair_path)),
                 "Yerel işaretleri özgün ağız, RGB ve çift raporu klasörlerinin dışında hazırla.")
    with tempfile.TemporaryDirectory(prefix=".aura-portre-agiz-isaretleri-", dir=output.parent) as temp:
        delivery = Path(temp) / "teslim"
        delivery.mkdir()
        for file, body in boards.items():
            single.check(len(body) <= MAX_BOARD, "Bir ağız inceleme işareti levha sınırını aştı.")
            (delivery / file).write_bytes(body)
        raw, html = single.encode(value), render(value)
        single.check(len(raw) <= MAX_JSON and len(html) <= MAX_INDEX, "İşaret makbuzu yerel paket sınırını aştı.")
        (delivery / RECEIPT).write_bytes(raw)
        (delivery / INDEX).write_bytes(html)
        single.check(same(verified(delivery, single.sha(raw))[0], value), "İşaret paketi teslimden önce değişti.")
        for item in editions:
            single.assert_source_preserved(item)
        single.check(same(selected, read_selection(selection, selection_approval)) and
                     all(single.sha(single.regular(file, limit)) == trace for file, limit, trace in (
                         (path / rgb.RECEIPT, rgb.MAX_JSON, rgb_approval),
                         (mouth_path / rgb.mouth.RECEIPT, rgb.mouth.MAX_JSON, mouth_approval),
                         (pair_path / rgb.pair.PAIR_RECEIPT, rgb.pair.MAX_PAIR_RECEIPT, pair_approval),
                     )), "Onaylı kaynak makbuzları veya işaret seçimi işlem sırasında değişti.")
        single._new_output(delivery, output)
    return single.sha(raw)


def source_match(delivery, approval, path, rgb_approval, parents, selection, selection_approval):
    approved_choice = read_selection(selection, selection_approval)
    got, images = verified(delivery, approval)
    original, boards = lineage(path, rgb_approval, parents, approved_choice, selection_approval)
    single.check(same(got, original) and images == boards,
                 "İşaretler tam onaylı Blender kareleri ve sahibinin kesin seçimiyle eşleşmiyor.")
    return original


def add_commands(cmds):
    for action, description in (
        ("uret", "Onaylı birkaç ağız noktasını sınırlı 9×9 inceleme işaretleri olarak hazırla."),
        ("dogrula", "Alınan işaret paketinin küçük yerel görüntülerini ve sayılarını yeniden say."),
        ("kaynak", "İşaretleri onaylı seçim ve tam Blender kaynaklarıyla yeniden eşle."),
    ):
        command = cmds.add_parser(f"agiz-isaret-{action}", help=description)
        if action in ("uret", "kaynak"):
            command.add_argument("--rgb", type=Path, required=True)
            command.add_argument("--rgb-onayi", required=True)
            command.add_argument("--agiz", type=Path, required=True)
            command.add_argument("--agiz-onayi", required=True)
            command.add_argument("--cift", type=Path, required=True)
            command.add_argument("--cift-onayi", required=True)
            command.add_argument("--once-paket", type=Path, required=True)
            command.add_argument("--sonra-paket", type=Path, required=True)
            command.add_argument("--oyku", type=Path, required=True)
            command.add_argument("--secim", type=Path, required=True)
            command.add_argument("--secim-onayi", required=True)
        if action == "uret":
            command.add_argument("--cikti", type=Path, required=True)
        else:
            command.add_argument("--isaretler", type=Path, required=True)
            command.add_argument("--makbuz-onayi", required=True)


def run_command(args):
    what = args.action.rsplit("-", 1)[-1]
    if what == "dogrula":
        verified(args.isaretler, args.makbuz_onayi)
        print("Yerel 9×9 işaret görüntüleri ve ölçümleri yeniden sayıldı. Bu denetim tam Blender kaynaklarını okumadı.")
        return
    parents = (args.agiz, args.agiz_onayi, args.cift, args.cift_onayi, args.once_paket, args.sonra_paket, args.oyku)
    if what == "uret":
        result = publish(args.rgb, args.rgb_onayi, parents, args.secim, args.secim_onayi, args.cikti)
        print(f"Yerel ağız işaretleri makbuzu (SHA-256): {result}")
    else:
        source_match(args.isaretler, args.makbuz_onayi, args.rgb, args.rgb_onayi, parents, args.secim, args.secim_onayi)
        print("İşaretler tam onaylı Blender karelerinin seçilen noktaları ve sahibinin seçim dosyasıyla eşleşiyor.")
