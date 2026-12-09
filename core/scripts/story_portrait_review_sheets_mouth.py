"""Approved neutral-to-authored mouth review for two editions of the same fictional actor."""
from __future__ import annotations

from html import escape
from pathlib import Path
import tempfile

import story_portrait_review_sheets as single
import story_portrait_review_sheets_pair as pair
from story_dialogue_plan import PARTS
from story_portrait_review_sheets_material import asset, same
from story_portrait_review_sheets_mouth_values import (
    DIMENSIONS, LABELS, MAX_IMAGE, MAX_POINTS, PART_LABELS, POSE, RECORD, SIDES, STABLE,
    crop_quantized, image_name, rgba_frame, source_values, vector_name, vector_stats,
)
from story_portrait_review_sheets_silhouette import pairs_inputs, proof_inventory

RECEIPT = "aura-portre-agiz.json"
INDEX = "agiz-inceleme.html"
PROFILE = "ortak-kadraj-agiz-bicimi-1"
MAX_JSON = 25_000
MAX_INDEX = 21_000


def inputs(path, approval, previous, following, story):
    shared = pair.verify_pair(path, approval)
    editions = pairs_inputs(shared, previous, following, story)
    portable = {side: source_values(selected.portable) for side, selected in zip(SIDES, editions, strict=True)}
    return shared, editions, portable


def shared_crop(value, calibration):
    single.closed(value, ("kutular_um", "hedef_um", "olcek_um"), "Sabit ağız kadrajı")
    boxes = value["kutular_um"]
    single.check(type(boxes) is list, "Çift ağız görünümü kutuları geçersiz.")
    expected = crop_quantized(boxes, calibration["hedef_um"])
    single.check(same(value, {"kutular_um": boxes, **expected}), "Ağız kadrajı iki sürüme aynı hesapla bağlanmalı.")
    return value


def collect(root, portable, *, native=False):
    scenes = []
    for pose in POSE:
        edition = {"kimlik": pose}
        for side in SIDES:
            name = image_name(side, pose)
            path = root / name
            image = single.regular(path, MAX_IMAGE)
            compressed = rgba_frame(image)
            if native:
                path.write_bytes(compressed)
            else:
                single.check(compressed == image, "Ağız incelemelerinde sabit RGB taşıyıcı gerekli.")
            fields = {}
            if pose != "dinlen":
                for role in PARTS:
                    file = vector_name(side, pose, role)
                    raw = single.regular(root / file, MAX_POINTS * RECORD.size)
                    fields[role] = {"vektor": asset(file, raw), **vector_stats(raw, portable[side][role][pose])}
            edition[side] = {"kare": asset(name, compressed), "aglar": fields}
        scenes.append(edition)
    return scenes


def content(shared, digest, crop, frames):
    return {"surum": 1, "profil": PROFILE, "cift_sha256": digest, "karakter": shared["karakter"],
            "oyku_sha256": shared["oyku_sha256"], "once_glb_sha256": shared["once"]["glb_sha256"],
            "sonra_glb_sha256": shared["sonra"]["glb_sha256"],
            "genislik": DIMENSIONS[0], "yukseklik": DIMENSIONS[1], "birim": "0.1mm",
            "esik_q": STABLE, "kadraj": crop, "bicimler": frames}


def millimetres(q):
    sign = "−" if q < 0 else ""
    return f"{sign}{abs(q) // 10},{abs(q) % 10} mm"


def stats_rows(part):
    count = f'{part["hareketli"]} / {part["nokta"]}'
    maximum, median = (millimetres(part[k]) for k in ("tepe_q", "ortanca_q"))
    ranges = ", ".join(f"{axis} {millimetres(low)} → {millimetres(high)}" for axis, low, high in
                       zip(("X", "Y", "Z"), part["en_az_q"], part["en_cok_q"], strict=True))
    return f"<span>Hareket eden: {count} · Ortanca: {median} · Tepe: {maximum}</span><small>{ranges}</small>"


def render_index(value):
    rows = []
    for act in value["bicimler"]:
        panel = []
        for edition, label in zip(SIDES, ("Önceki sürüm", "Sonraki sürüm"), strict=True):
            info = act[edition]
            parts = "".join(f"<dt>{PART_LABELS[role]}</dt><dd>{stats_rows(sample)}</dd>"
                            for role, sample in info["aglar"].items())
            panel.append(f'<figure><img src="{info["kare"]["dosya"]}" width="{DIMENSIONS[0]}" height="{DIMENSIONS[1]}" '
                         f'alt="{label} · {LABELS[act["kimlik"]]}"><figcaption>{label}</figcaption>'
                         f'<dl>{parts}</dl></figure>')
        rows.append(f'<section><h2>{LABELS[act["kimlik"]]}</h2><div>{"".join(panel)}</div></section>')
    return ("""<!doctype html>
<html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'">
<title>AURA düzenlenebilir ağız biçimi incelemesi</title>
<style>body{max-width:62rem;margin:auto;padding:1rem;background:#111720;color:#eef4fb;font:1rem system-ui;line-height:1.55}
section{margin:.75rem 0;border:1px solid #71859c;padding:.75rem;border-radius:.45rem}
h2{font-size:1.25rem;margin:.1rem 0 .45rem}section div{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.75rem}
figure{margin:0}img{display:block;width:min(100%,224px);height:auto}dt{font-weight:bold}dd{margin:0 0 .55rem}
small{display:block;color:#cad6e5}@media (max-width:30rem){section div{grid-template-columns:1fr}}
</style><h1>Ortak yakın planda ağız biçimi</h1>
""" + f"<p>Seçilen karakter: {escape(value['karakter'])}.</p>" + """
<p>Her iki sürümün gerçek ağız hedefleri Blender’da sırayla uygulanır. O açı ve ışık, dört durumda ve iki
sürümde aynıdır. Her hareket yalnızca aynı sürümün nötr ağına göre ölçülür; iki sürümün köşeleri birbirine eşlenmez.</p>
<p>Hareket eşiği 0,3 mm’dir. Üst ve alt dudak ile ağız içi ayrı ağlardır. Ağız açıklığını, ses kalitesini,
dudak eşleme zamanlamasını, gerçek kişi yüzünü veya tüm diyalog klibinin kalitesini ölçmez.</p>
""" + f'<main>{"".join(rows)}</main></html>\n').encode()


def staged_files(root, portable):
    single.known_dir(root)
    expected = {RECEIPT, INDEX,
                *(image_name(side, p) for side in SIDES for p in POSE),
                *(vector_name(side, p, k) for side in SIDES for p in POSE[1:] for k in PARTS)}
    single.check({entry.name for entry in root.iterdir()} == expected,
                 "Yerel ağız raporu yalnız sabit makbuz, kare ve vektörleri içermeli.")
    return collect(root, portable)


def publish(path, approval, previous, following, story, target, blender):
    initial = proof_inventory(path)
    shared, editions, portable = inputs(path, approval, previous, following, story)
    settings = shared["kadraj"]
    output = single.prepare_output(editions, target)
    single.check(not output.parent.is_relative_to(path.resolve()), "Ağız raporu ortak kaynak klasörünün dışında olmalı.")
    with tempfile.TemporaryDirectory(prefix=".aura-portre-agiz-", dir=output.parent) as temp:
        staging = Path(temp)
        result = staging / "teslim"
        profile = staging / "blender-profili"
        result.mkdir()
        profile.mkdir()
        models = []
        for side, model in zip(SIDES, editions, strict=True):
            disk = staging / f"{side}.glb"
            disk.write_bytes(model.portable)
            models.append(str(disk))
        calibration = staging / "onayli-kamera.json"
        calibration.write_bytes(single.encode(settings))
        single.blender_run(("--agiz", *models, shared["karakter"], str(calibration), str(result)),
                           blender, profile, 150, b"AURA_PORTRE_AGIZ_OK")
        file = result / "olcum.json"
        crop = shared_crop(single.decode(single.regular(file, 8192)), settings)
        file.unlink()
        record = content(shared, approval, crop, collect(result, portable, native=True))
        raw, html = single.encode(record), render_index(record)
        single.check(len(raw) <= MAX_JSON and len(html) <= MAX_INDEX, "Yakın plan inceleme dosyası sınırı aşıldı.")
        (result / RECEIPT).write_bytes(raw)
        (result / INDEX).write_bytes(html)
        single.check(same(staged_files(result, portable), record["bicimler"]), "Yakın plan kareleri teslimden önce değişti.")
        for selected in editions:
            single.assert_source_preserved(selected)
        single.check(initial == proof_inventory(path), "Onaylı ortak portre dosyaları çalışırken değişti.")
        single._new_output(result, output)
    return single.sha(raw)


def verify(root, report_approval, path, approval, previous, following, story):
    single.known_dir(root)
    raw = single.regular(root / RECEIPT, MAX_JSON)
    single.check(single.match_sha(report_approval) and single.sha(raw) == report_approval,
                 "Ağız raporu onaylanan tam ize uymuyor.")
    source = single.decode(raw)
    shared, _, portable = inputs(path, approval, previous, following, story)
    crop = shared_crop(source["kadraj"], shared["kadraj"])
    expected = content(shared, approval, crop, staged_files(root, portable))
    single.check(same(source, expected), "Ağız raporu onaylı yerel vektör ve karelerle eşleşmiyor.")
    single.check(single.regular(root / INDEX, MAX_INDEX) == render_index(expected),
                 "Ağız biçimi inceleme sayfası aynı doğrulanmış içerikten değil.")
    return expected


def add_commands(cmds):
    for action, text in (("uret", "Onaylı çiftin gerçek ağız biçimlerini ortak yakın planda incele."),
                         ("dogrula", "Ağız biçimi makbuzunu ve yerel hareketleri Blender açmadan doğrula.")):
        handle = cmds.add_parser(f"agiz-{action}", help=text)
        handle.add_argument("--cift", type=Path, required=True)
        handle.add_argument("--cift-onayi", required=True)
        handle.add_argument("--once-paket", type=Path, required=True)
        handle.add_argument("--sonra-paket", type=Path, required=True)
        handle.add_argument("--oyku", type=Path, required=True)
        if action == "uret":
            handle.add_argument("--cikti", type=Path, required=True)
            handle.add_argument("--blender", default="blender")
        else:
            handle.add_argument("--inceleme", type=Path, required=True)
            handle.add_argument("--rapor-onayi", required=True)


def run_command(args):
    signed = (args.cift, args.cift_onayi, args.once_paket, args.sonra_paket, args.oyku)
    if args.action == "agiz-dogrula":
        verify(args.inceleme, args.rapor_onayi, *signed)
        print("Ağız yakın planları ve yerel vektör ölçümleri Blender açılmadan doğrulandı.")
    else:
        engine = single.shutil.which(args.blender)
        single.check(engine is not None, "Kurulu yerel Blender çalıştırıcısını --blender ile seç.")
        result = publish(*signed, args.cikti, engine)
        print(f"Yerel portre ağız biçimi makbuzu (SHA-256): {result}")
