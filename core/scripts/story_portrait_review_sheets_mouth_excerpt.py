"""An explicitly approved, focus-only shareable crop, with no transfer or new access."""
from __future__ import annotations

from html import escape
from pathlib import Path
import tempfile

import story_portrait_review_sheets as single
import story_portrait_review_sheets_mouth_rgb as rgb
from story_portrait_review_sheets_material import asset, same
from story_portrait_review_sheets_mouth_excerpt_pixels import MAX_CROP, MAPS, SHOTS, crop, point, region, replay, stable_png
from story_portrait_review_sheets_mouth_pixels import H, SHADES, THRESHOLD, W
from story_portrait_review_sheets_mouth_values import LABELS, MAX_IMAGE, POSE, image_name
from story_portrait_review_sheets_png import read_rgb
from story_portrait_review_sheets_silhouette import pairs_inputs

PROFILE = "ortak-kadraj-agiz-kesiti-1"
RECEIPT = "aura-portre-agiz-kesiti.json"
INDEX = "agiz-kesiti.html"
MAX_JSON = 14_000
MAX_INDEX = 16_000
ASSET_NAMES = (*SHOTS, *MAPS)
ROOT = ("surum", "profil", "karakter", "bicim", "kaynak", "kare_genislik", "kare_yukseklik",
        "odak", "genislik", "yukseklik", "kanal_esigi", "kare_izleri", "dosyalar", "olcumler")
ORIGINS = ("rgb_sha256", "agiz_sha256", "cift_sha256")
LABEL = {"once-notr": "Önce · nötr", "sonra-notr": "Sonra · nötr",
         "once-bicim": "Önce · seçilen biçim", "sonra-bicim": "Sonra · seçilen biçim",
         "ham": "Ham RGB farkı", "notre-gore": "Nötre göre RGB farkı"}


def filename(name):
    return f"{name}.png"


def content(actor, pose, source, area, traces, images, metrics):
    width, height = region(area)
    return {"surum": 1, "profil": PROFILE, "karakter": actor, "bicim": pose, "kaynak": source,
            "kare_genislik": W, "kare_yukseklik": H, "odak": area, "genislik": width, "yukseklik": height,
            "kanal_esigi": THRESHOLD, "kare_izleri": traces,
            "dosyalar": {key: asset(filename(key), images[key]) for key in ASSET_NAMES}, "olcumler": metrics}


def identity(key):
    return isinstance(key, str) and single.ID.fullmatch(key) is not None


def render(proof):
    imgs = []
    for key in ("once-bicim", "sonra-bicim", "once-notr", "sonra-notr", *MAPS):
        title = LABEL[key]
        img = proof["dosyalar"][key]["dosya"]
        imgs.append(f'<figure><img src="{img}" width="{proof["genislik"]}" height="{proof["yukseklik"]}" '
                    f'alt="{title}"><figcaption>{title}</figcaption></figure>')
    legend = []
    for color, label in zip(SHADES, ("0–7", "8–19", "20–44", "45–89", "90 ve üzeri"), strict=True):
        rgb_color = " ".join(str(channel) for channel in color)
        legend.append(f'<span><i style="background:rgb({rgb_color})"></i>{label}</span>')
    stats = []
    for key in MAPS:
        values = proof["olcumler"][key]
        stats.append(f'<dt>{LABEL[key]}</dt><dd>{values["esik_ustu"]} / {values["piksel"]} eşikte veya üstünde. '
                     f'En yüksek {values["tepe"]}; gözlenen %95 sınırı {values["yuzdelik95"]}.</dd>')
    actor = escape(proof["karakter"])
    pose = LABELS[proof["bicim"]]
    return ("""<!doctype html>
<html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'">
<title>AURA yerel ağız kesiti</title>
<style>body{max-width:52rem;margin:auto;padding:1rem;background:#111720;color:#eef4fb;font:1rem system-ui;line-height:1.55}
section{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.8rem;margin:1rem 0}
figure{margin:0;border:1px solid #71859c;padding:.48rem;border-radius:.45rem}
img{display:block;width:min(100%,360px);height:auto}figcaption{font-size:.87rem}dt{font-weight:bold}dd{margin:0 0 .45rem}
.legend{display:flex;flex-wrap:wrap;gap:.45rem .85rem}.legend i{display:inline-block;width:1em;height:1em;margin-inline-end:.28em}
</style><h1>Seçilen biçimin ağız odağı</h1>
""" + f"<p>Karakter: {actor}. Biçim: {pose}.</p>" + """
<p>Bu yerel paket yalnız seçilen ağız odağını ve iki nötr kesiti taşır. Tam portre, ağız çevre bileziği veya 3B model
içermez. Piksel farkları işaretli renk değişimlerinden hesaplanır; gerçek geometri veya algısal renk ölçümü değildir.</p>
<p>Paket tek başına açıldığında yalnız gönderilen kesitler yeniden sayılabilir. Tam Blender kaynaklarıyla bağın
yeniden kurulması için ayrıca onaylı ortak kadraj, ağız ve RGB raporları gerekir.</p>
""" + f'<section>{"".join(imgs)}</section><p class="legend">{"".join(legend)}</p><dl>{"".join(stats)}</dl></html>\n').encode()


def lineage(path, approval, parents, pose):
    single.check(type(pose) is str and pose in POSE, "Yalnız bir onaylı Nötr/A/E/M ağız biçimi seç.")
    parent = rgb.verify(path, approval, *parents)
    frame_folder = parents[0]
    before_after = [parent["bicimler"][clicked] for clicked in (0, POSE.index(pose))]
    cropped, traces = {}, {}
    box = parent["bolgeler"]["odak"]
    for state, label, rows in zip(("dinlen", pose), ("notr", "bicim"), before_after, strict=True):
        for side in ("once", "sonra"):
            data = single.regular(frame_folder / image_name(side, state), MAX_IMAGE)
            trace = rows[f"{side}_kare_sha256"]
            single.check(single.sha(data) == trace, "Kesit üretiminde onaylı tam Blender karesi değişti.")
            name = f"{side}-{label}"
            traces[name] = trace
            cropped[name] = crop(data, box)
    metrics, layers = replay(cropped, box)
    # The approved RGB parent is independently replayed above; do not accept
    # a crop whose recount differs from that exact agenda.
    last = before_after[1]
    single.check(same(metrics["ham"], last["ham"]["odak"]) and
                 same(metrics["notre-gore"], last["notre_gore"]["odak"]),
                 "Kesit sayısı onaylı üst raporun ağız odağıyla eşleşmiyor.")
    origins = {"rgb_sha256": approval, "agiz_sha256": parent["agiz_sha256"], "cift_sha256": parent["cift_sha256"]}
    imagery = {**cropped, **layers}
    return content(parent["karakter"], pose, origins, box, traces, imagery, metrics), imagery


def verified(delivery, approval):
    single.known_dir(delivery)
    names = {RECEIPT, INDEX, *(filename(k) for k in ASSET_NAMES)}
    single.check({entry.name for entry in delivery.iterdir()} == names,
                 "Yerel kesit yalnız sabit makbuz, kesit ve fark dosyalarını içermeli.")
    raw = single.regular(delivery / RECEIPT, MAX_JSON)
    single.check(single.match_sha(approval) and single.sha(raw) == approval,
                 "Yerel kesit makbuzu onaylanan tam ize uymuyor.")
    value = single.closed(single.decode(raw), ROOT, "Yerel ağız kesiti")
    single.check(identity(value["karakter"]) and type(value["bicim"]) is str and value["bicim"] in POSE,
                 "Yerel kesit sabit oyuncu ve ağız biçimi gerektirir.")
    origin = single.closed(value["kaynak"], ORIGINS, "Kesit kaynak izleri")
    traces = single.closed(value["kare_izleri"], SHOTS, "Tam kare izleri")
    single.check(all(single.match_sha(trace) for trace in (*origin.values(), *traces.values())) and
                 origin["rgb_sha256"] != origin["agiz_sha256"] and origin["agiz_sha256"] != origin["cift_sha256"] and
                 origin["rgb_sha256"] != origin["cift_sha256"], "Yerel kesit kaynak izleri geçersiz.")
    box = value["odak"]
    width, height = region(box)
    local = {key: single.regular(delivery / filename(key), MAX_CROP) for key in SHOTS}
    for key, image in local.items():
        single.check(image == stable_png(read_rgb(image, width, height), width, height),
                     "Yerel kesit yalnız kanonik RGB ve meta verisiz PNG içerebilir.")
    if value["bicim"] == "dinlen":
        single.check(all(local[f"{side}-notr"] == local[f"{side}-bicim"] and
                         traces[f"{side}-notr"] == traces[f"{side}-bicim"] for side in ("once", "sonra")),
                     "Nötr kesitin iki durumu aynı giriş karesinden gelmeli.")
    measured, heat = replay(local, box)
    images = {**local, **heat}
    expected = content(value["karakter"], value["bicim"], origin, box, traces, images, measured)
    single.check(same(value, expected), "Yerel kesit ölçümleri yeniden sayılan karelerle eşleşmiyor.")
    for key in MAPS:
        single.check(single.regular(delivery / filename(key), MAX_CROP) == heat[key],
                     "Yerel fark katmanı yalnız verilen dört kesitten yeniden üretilebilmeli.")
    single.check(single.regular(delivery / INDEX, MAX_INDEX) == render(expected),
                 "Yerel ağız kesiti sunumu onaylanan içerikle eşleşmiyor.")
    return expected, images


def publish(path, approval, parents, pose, target):
    value, images = lineage(path, approval, parents, pose)
    mouth_path, _, pair_path, pair_approval, first, last, story = parents
    native_pair = rgb.pair.verify_pair(pair_path, pair_approval)
    selections = pairs_inputs(native_pair, first, last, story)
    destination = single.prepare_output(selections, target)
    single.check(not any(destination.parent.is_relative_to(folder.resolve())
                         for folder in (path, mouth_path, pair_path)),
                 "Yerel kesiti özgün ağız, RGB ve çift raporu klasörlerinin dışında hazırla.")
    with tempfile.TemporaryDirectory(prefix=".aura-portre-agiz-kesiti-", dir=destination.parent) as temp:
        delivery = Path(temp) / "teslim"
        delivery.mkdir()
        for key in ASSET_NAMES:
            raw = images[key]
            single.check(len(raw) <= MAX_CROP, "Yerel ağız kesitinin görüntüsü dosya sınırını aştı.")
            (delivery / filename(key)).write_bytes(raw)
        raw, html = single.encode(value), render(value)
        single.check(len(raw) <= MAX_JSON and len(html) <= MAX_INDEX, "Yerel ağız kesiti dosya sınırını aştı.")
        (delivery / RECEIPT).write_bytes(raw)
        (delivery / INDEX).write_bytes(html)
        single.check(same(verified(delivery, single.sha(raw))[0], value),
                     "Yerel kesit teslimden önce değişti.")
        for item in selections:
            single.assert_source_preserved(item)
        single.check(all(single.sha(single.regular(file, limit)) == trace for file, limit, trace in (
            (path / rgb.RECEIPT, rgb.MAX_JSON, approval),
            (mouth_path / rgb.mouth.RECEIPT, rgb.mouth.MAX_JSON, value["kaynak"]["agiz_sha256"]),
            (pair_path / rgb.pair.PAIR_RECEIPT, rgb.pair.MAX_PAIR_RECEIPT, pair_approval),
        )), "Onaylı kaynak makbuzları kesit üretilirken değişti.")
        single._new_output(delivery, destination)
    return single.sha(raw)


def source_match(delivery, approval, path, source_approval, parents):
    candidate, received = verified(delivery, approval)
    generated, original = lineage(path, source_approval, parents, candidate["bicim"])
    single.check(same(generated, candidate) and original == received,
                 "Yerel kesit tam onaylı Blender karelerinin seçili odağından gelmiyor.")
    return generated


def add_commands(cmds):
    for action, description in (
        ("uret", "Onaylı Blender görüntülerinden yalnız bir biçimin ağız odağını yerelde paketle."),
        ("dogrula", "Yalnız gönderilen ağız kesitlerini ve renk ölçümlerini çevrimdışı yeniden say."),
        ("kaynak", "Kesiti özgün ve tam onaylı Blender kaynaklarıyla yerelde yeniden eşle."),
        ("konum", "Onaylı kesitteki pikselin tam Blender karesindeki konumunu göster."),
    ):
        command = cmds.add_parser(f"agiz-kesit-{action}", help=description)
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
        if action == "uret":
            command.add_argument("--bicim", choices=POSE, required=True)
            command.add_argument("--cikti", type=Path, required=True)
        else:
            command.add_argument("--kesit", type=Path, required=True)
            command.add_argument("--kesit-onayi", required=True)
        if action == "konum":
            command.add_argument("--x", type=int, required=True)
            command.add_argument("--y", type=int, required=True)


def run_command(args):
    what = args.action.rsplit("-", 1)[-1]
    if what in ("uret", "kaynak"):
        parents = (args.agiz, args.agiz_onayi, args.cift, args.cift_onayi, args.once_paket, args.sonra_paket, args.oyku)
        if what == "uret":
            result = publish(args.rgb, args.rgb_onayi, parents, args.bicim, args.cikti)
            print(f"Yerel ağız kesiti makbuzu (SHA-256): {result}")
        else:
            source_match(args.kesit, args.kesit_onayi, args.rgb, args.rgb_onayi, parents)
            print("Kesit ve renk ölçümleri tam onaylı Blender karelerinin ağız odağıyla eşleşiyor.")
        return
    received, files = verified(args.kesit, args.kesit_onayi)
    if what == "dogrula":
        print("Kesitin yerel görüntüleri ve ölçümleri doğrulandı. Tam Blender kaynakları bu denetimde karşılaştırılmadı.")
    else:
        result = point(files, received["odak"], args.x, args.y)
        print(single.encode({"bicim": received["bicim"], **result}).decode(), end="")
