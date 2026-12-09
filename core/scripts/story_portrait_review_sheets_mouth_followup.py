"""Local two-revision portrait follow-up; no packaging, native execution or external access."""
from __future__ import annotations

from dataclasses import dataclass
from html import escape
from pathlib import Path
import tempfile

import story_portrait_review_sheets as single
import story_portrait_review_sheets_mouth_marks as marks
import story_portrait_review_sheets_mouth_rgb as rgb
from story_portrait_review_sheets_material import same
from story_portrait_review_sheets_mouth_excerpt_pixels import region
from story_portrait_review_sheets_mouth_followup_pixels import FEATURES, LIMIT, followup
from story_portrait_review_sheets_mouth_pixels import ATLAS_H, ATLAS_W, BASE_MARGIN, H, RING, THRESHOLD, W, count_box
from story_portrait_review_sheets_mouth_values import LABELS, POSE

RECEIPT = "aura-portre-agiz-izlem.json"
INDEX = "agiz-izlem.html"
PROFILE = "ortak-baslangic-agiz-izlem-1"
MAX_JSON = 24_000
MAX_INDEX = 22_000
RGB_KEYS = (
    "surum", "profil", "agiz_sha256", "cift_sha256", "karakter", "oyku_sha256", "once_glb_sha256",
    "sonra_glb_sha256", "kare_genislik", "kare_yukseklik", "levha_genislik", "levha_yukseklik",
    "kanal_esigi", "odak_payi", "cevre_payi", "bolgeler", "bicimler",
)
POSE_KEYS = ("kimlik", "once_kare_sha256", "sonra_kare_sha256", "ham", "notre_gore", "levha")
STATS = ("piksel", "esik_ustu", "tepe", "yuzdelik95", "ortalama_q")
ROOT_EDGE = ("odak", "cevre_disi")


@dataclass(frozen=True)
class Case:
    dossier: Path
    approval: str
    rgb_json: Path


def area(root):
    boxes = single.closed(root, ROOT_EDGE, "Ortak ağız bölgesi")
    left, top, right, bottom = boxes["odak"]
    _ = region(boxes["odak"])
    single.check(same(boxes["cevre_disi"], [left - RING, top - RING, right + RING, bottom + RING]),
                 "Ağız RGB çevre bileziği onaylı odağa uymuyor.")
    return boxes["odak"]


def read_parent(case, dossier):
    source_trace = dossier["kaynak"]["rgb_sha256"]
    single.check(case.rgb_json.name == rgb.RECEIPT, "Yalnız sabit adlı ağız RGB makbuzu dosyasını seç.")
    raw = single.regular(case.rgb_json, rgb.MAX_JSON)
    single.check(single.sha(raw) == source_trace, "RGB makbuzu seçilen işaret paketindeki tam ize uymuyor.")
    rgb_receipt = single.closed(single.decode(raw), RGB_KEYS, "Önceki onaylı RGB makbuzu")
    fixed = {"surum": 1, "profil": rgb.PROFILE, "kare_genislik": W, "kare_yukseklik": H,
             "levha_genislik": ATLAS_W, "levha_yukseklik": ATLAS_H, "kanal_esigi": THRESHOLD,
             "odak_payi": BASE_MARGIN, "cevre_payi": RING}
    single.check(same(fixed, {key: rgb_receipt[key] for key in fixed})
                 and dossier["karakter"] == rgb_receipt["karakter"]
                 and all(dossier["kaynak"][k] == rgb_receipt[k] for k in ("agiz_sha256", "cift_sha256"))
                 and all(single.match_sha(rgb_receipt[k]) for k in ("oyku_sha256", "once_glb_sha256", "sonra_glb_sha256"))
                 and rgb_receipt["once_glb_sha256"] != rgb_receipt["sonra_glb_sha256"],
                 "RGB makbuzu aynı doğrulanmış ağız, oyuncu veya kaynak sürümüne bağlanmıyor.")
    core = area(rgb_receipt["bolgeler"])
    single.check(same(core, dossier["odak"]), "İşaretler RGB makbuzundaki kesin ortak kadrajdan gelmeli.")
    checks = {"odak": count_box(core),
              "cevre": count_box(rgb_receipt["bolgeler"]["cevre_disi"]) - count_box(core)}
    rows = rgb_receipt["bicimler"]
    single.check(type(rows) is list and len(rows) == len(POSE), "RGB makbuzu tam yerel ağız biçimi dizisini içermeli.")
    for pose, value in zip(POSE, rows, strict=True):
        row = single.closed(value, POSE_KEYS, "Ortak RGB biçimi")
        sheet = single.closed(row["levha"], ("dosya", "bayt", "sha256"), "RGB levha izi")
        single.check(row["kimlik"] == pose and sheet["dosya"] == rgb.atlas_name(pose) and
                     type(sheet["bayt"]) is int and 0 < sheet["bayt"] <= rgb.MAX_BOARD and
                     all(single.match_sha(v) for v in (row["once_kare_sha256"], row["sonra_kare_sha256"], sheet["sha256"])),
                     "RGB makbuzundaki yerel kare veya levha referansı geçersiz.")
        for metric, ceiling in (("ham", 255), ("notre_gore", 510)):
            groups = single.closed(row[metric], checks, "RGB bölge özetleri")
            for part, count in checks.items():
                sample = single.closed(groups[part], STATS, "RGB bölge özeti")
                single.check(all(type(sample[k]) is int for k in STATS) and sample["piksel"] == count and
                             0 <= sample["esik_ustu"] <= count and 0 <= sample["yuzdelik95"] <= sample["tepe"] <= ceiling and
                             0 <= sample["ortalama_q"] <= sample["tepe"] * 1000,
                             "RGB makbuzu sabit ve sınırlı bölge istatistiklerini içermeli.")
    for point in dossier["isaretler"]:
        neutral, selected = rows[0], rows[POSE.index(point["bicim"])]
        expected = {f"{side}-{key}": item[f"{side}_kare_sha256"]
                    for key, item in (("notr", neutral), ("bicim", selected)) for side in ("once", "sonra")}
        single.check(same(expected, point["kare_izleri"]),
                     "İşaretin tam kare izleri aynı onaylı RGB makbuzuyla eşleşmiyor.")
    return rgb_receipt


def load(case):
    values, sheets = marks.verified(case.dossier, case.approval)
    return values, sheets, read_parent(case, values)


def pick_key(row):
    return row["bicim"], *row["konum"]


def report(previous, candidate):
    a_marks, a_boards, a_rgb = load(previous)
    b_marks, b_boards, b_rgb = load(candidate)
    base = ("karakter", "oyku_sha256", "once_glb_sha256")
    single.check(all(a_rgb[name] == b_rgb[name] for name in base),
                 "İki inceleme aynı oyuncunun ve öykünün aynı tam başlangıç GLB sürümünü seçmeli.")
    single.check(previous.approval != candidate.approval and
                 all(a_rgb[name] != b_rgb[name] for name in ("sonra_glb_sha256", "cift_sha256", "agiz_sha256")),
                 "İzlem için aynı başlangıçtan çıkan iki farklı onaylı sürüm gerekli.")
    single.check(same(a_marks["odak"], b_marks["odak"]),
                 "İki incelemenin ağız odağı aynı sabit kadrajda olmalı; otomatik hizalama yapılmaz.")
    single.check(all(x["once_kare_sha256"] == y["once_kare_sha256"]
                     for x, y in zip(a_rgb["bicimler"], b_rgb["bicimler"], strict=True)),
                 "İki incelemenin ortak başlangıç kareleri birebir aynı olmalı.")
    older = {pick_key(info): info for info in a_marks["isaretler"]}
    newer = {pick_key(info): info for info in b_marks["isaretler"]}
    single.check(set(older) == set(newer),
                 "İki inceleme aynı ağız biçimlerinde aynı onaylı işaret noktalarını seçmeli.")
    comparison = []
    for key, older_point in older.items():
        newer_point = newer[key]
        single.check(older_point["konu"] == newer_point["konu"] and older_point["kare_xy"] == newer_point["kare_xy"],
                     "İki aday aynı orijinal konumu ve konu etiketini kullanmalı.")
        board_before = older_point["levha"]["dosya"]
        board_after = newer_point["levha"]["dosya"]
        comparison.append({**{name: older_point[name] for name in marks.PICK_KEYS},
                           "kare_xy": older_point["kare_xy"],
                           "onceki_levha_sha256": older_point["levha"]["sha256"],
                           "yeni_levha_sha256": newer_point["levha"]["sha256"],
                           **followup(a_boards[board_before], b_boards[board_after])})
    return {"surum": 1, "profil": PROFILE, **{name: a_rgb[name] for name in base},
            "onceki": {"isaret_sha256": previous.approval, "rgb_sha256": a_marks["kaynak"]["rgb_sha256"],
                       "aday_glb_sha256": a_rgb["sonra_glb_sha256"]},
            "yeni": {"isaret_sha256": candidate.approval, "rgb_sha256": b_marks["kaynak"]["rgb_sha256"],
                     "aday_glb_sha256": b_rgb["sonra_glb_sha256"]},
            "odak": a_marks["odak"], "kanal_degisim_esigi": LIMIT, "isaretler": comparison}


def render(value):
    cards = []
    for j, entry in enumerate(value["isaretler"], start=1):
        title = f'{j}. {LABELS[entry["bicim"]]} · {marks.TOPICS[entry["konu"]]}'
        items = []
        for feature, name in zip(FEATURES, ("Ham RGB", "Nötre göre RGB"), strict=True):
            measured = entry[feature]
            core = measured["merkez"]
            trend = measured["odaga_uzaklik_degisimi"]
            items.append(
                f'<dt>{name}</dt><dd>Merkezin ortak başlangıca farkı: {core["onceki_uzaklik"]} → '
                f'{core["yeni_uzaklik"]}. İki adayın birbiriyle farkı: {core["iki_aday_farki"]}. '
                f'Çevrede {trend["yaklasan"]} piksel ortak başlangıca yaklaştı; '
                f'{trend["uzaklasan"]} uzaklaştı; {trend["esige_gore_ayni"]} eşik içinde.</dd>')
        x, y = entry["kare_xy"]
        cards.append(f"<section><h2>{title}</h2><p>Tam kare: ({x}, {y}).</p><dl>{''.join(items)}</dl></section>")
    actor = escape(value["karakter"])
    return ("""<!doctype html>
<html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>AURA ortak başlangıçtan iki ağız revizyonu</title>
<style>body{max-width:57rem;margin:auto;padding:1rem;background:#111720;color:#eef4fb;font:1rem system-ui;line-height:1.55}
section{padding:.75rem;border:1px solid #71859c;margin:.6rem 0;border-radius:.45rem}
h2{font-size:1.16rem;margin:0}dt{font-weight:bold}dd{margin:0 0 .45rem}</style>
<h1>Ortak başlangıçtan iki sürümün izlemi</h1>
""" + f"<p>Kurgusal karakter: {actor}.</p>" + """
<p>Aynı görünüm, aynı onaylı başlangıç karesi ve aynı işaret konumu kullanıldı. Önceki ve yeni adayın başlangıca
ne kadar uzaklaştığı ile iki adayın birbiriyle farkı ayrı gösterilir. Üç kanal kodunun altında kalan uzaklık
değişimi, eşik içinde sayılır.</p>
<p>Yaklaşmak iyileşme, uzaklaşmak hata anlamına gelmez. Renk farkları tek başına geometri, ifade kalitesi, doğal
konuşma veya fiziksel görünüş ölçümü değildir. Bu rapor görüntü ya da özgün Blender dosyası taşımaz; alıcı
iki ayrı onaylı işaret paketi ve üst RGB makbuzuyla yerel ölçümü yeniden sayabilir.</p>
""" + f"<main>{''.join(cards)}</main></html>\n").encode()


def new_output(path, cases):
    absolute = path.absolute()
    parent = single.known_dir(absolute.parent).resolve()
    output = parent / absolute.name
    single.check(not output.exists() and not output.is_symlink(),
                 "İzlem çıktısı yeni bir yerel klasör olmalı.")
    roots = [folder.resolve() for case in cases for folder in (case.dossier, case.rgb_json.parent)]
    single.check(not any(parent.is_relative_to(folder) for folder in roots),
                 "İzlem çıktısını kaynak inceleme klasörlerinin dışında hazırla.")
    return output


def publish(previous, candidate, target):
    output = new_output(target, (previous, candidate))
    expected = report(previous, candidate)
    raw, markup = single.encode(expected), render(expected)
    single.check(len(raw) <= MAX_JSON and len(markup) <= MAX_INDEX, "İzlem raporu dosya sınırını aştı.")
    with tempfile.TemporaryDirectory(prefix=".aura-portre-agiz-izlem-", dir=output.parent) as temp:
        delivery = Path(temp) / "teslim"
        delivery.mkdir()
        (delivery / RECEIPT).write_bytes(raw)
        (delivery / INDEX).write_bytes(markup)
        single.check(same(verify(delivery, single.sha(raw), previous, candidate), expected),
                     "Onaylı kaynak incelemelerinden biri işlem sırasında değişti.")
        single._new_output(delivery, output)
    return single.sha(raw)


def verify(delivery, approval, previous, candidate):
    single.known_dir(delivery)
    single.check({entry.name for entry in delivery.iterdir()} == {RECEIPT, INDEX},
                 "İzlem yalnız yerel makbuz ve betiksiz sayfa içermeli.")
    raw = single.regular(delivery / RECEIPT, MAX_JSON)
    single.check(single.match_sha(approval) and single.sha(raw) == approval, "İzlem makbuzu onaylanan tam ize uymuyor.")
    expected = report(previous, candidate)
    single.check(same(single.decode(raw), expected), "İzlem onaylı iki incelemenin piksel sayımıyla eşleşmiyor.")
    single.check(single.regular(delivery / INDEX, MAX_INDEX) == render(expected),
                 "İzlem sayfası aynı doğrulanmış ölçümlerle eşleşmiyor.")
    return expected


def add_commands(cmds):
    for action, description in (
        ("uret", "Aynı başlangıçtan çıkan iki onaylı ağız revizyonunu yerel işaretlerle karşılaştır."),
        ("dogrula", "İki onaylı yerel ağız incelemesiyle izlem sonuçlarını yeniden say."),
    ):
        command = cmds.add_parser(f"agiz-izlem-{action}", help=description)
        for side in ("onceki", "yeni"):
            command.add_argument(f"--{side}-isaretler", type=Path, required=True)
            command.add_argument(f"--{side}-onayi", required=True)
            command.add_argument(f"--{side}-rgb-makbuzu", type=Path, required=True)
        if action == "uret":
            command.add_argument("--cikti", type=Path, required=True)
        else:
            command.add_argument("--izlem", type=Path, required=True)
            command.add_argument("--makbuz-onayi", required=True)


def run_command(args):
    groups = tuple(Case(getattr(args, f"{key}_isaretler"), getattr(args, f"{key}_onayi"),
                        getattr(args, f"{key}_rgb_makbuzu")) for key in ("onceki", "yeni"))
    if args.action == "agiz-izlem-uret":
        answer = publish(*groups, args.cikti)
        print(f"Yerel ağız izlem makbuzu (SHA-256): {answer}")
    else:
        verify(args.izlem, args.makbuz_onayi, *groups)
        print("Onaylı iki işaret incelemesiyle yerel izlem doğrulandı. Tam Blender kaynakları bu denetimde açılmadı.")
