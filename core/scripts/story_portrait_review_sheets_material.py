"""Portable, consent-pinned material comparison; none of these commands edit a portrait."""
from __future__ import annotations

from html import escape
from pathlib import Path
import tempfile

import story_portrait_review_sheets as single
import story_portrait_review_sheets_pair as pair
from story_portrait_review_sheets_material_values import (
    FACTOR_Q, HEIGHT, MAX_IMAGE, PROFILE, ROLE_LABELS, SIDES, THRESHOLD, WIDTH,
    changed_factors, filename, pixel_evidence, portable_values, raw_swatch,
    same_parameters, validate_swatch,
)
from story_portrait_review_sheets_silhouette import pairs_inputs, proof_inventory

RECEIPT = "aura-portre-malzeme.json"
INDEX = "malzeme-inceleme.html"
MAX_JSON = 23_000
MAX_HTML = 32_000
TITLES = {"renk_q": "Taban renk", "puruz_q": "Pürüzlülük", "metalik_q": "Metaliklik"}


def same(first, second):
    # Reordering JSON object keys is harmless; int/bool equality must not grant evidence.
    return single.json.dumps(first, ensure_ascii=False, sort_keys=True) == single.json.dumps(
        second, ensure_ascii=False, sort_keys=True)


def asset(name, body):
    return {"dosya": name, "bayt": len(body), "sha256": single.sha(body)}


def content(shared, digest, entries):
    return {"surum": 1, "profil": PROFILE, "cift_sha256": digest, "karakter": shared["karakter"],
            "oyku_sha256": shared["oyku_sha256"], "once_glb_sha256": shared["once"]["glb_sha256"],
            "sonra_glb_sha256": shared["sonra"]["glb_sha256"], "genislik": WIDTH, "yukseklik": HEIGHT,
            "kanal_esigi": THRESHOLD, "pbr_boleni": FACTOR_Q, "alanlar": entries}


def edition_details(scale):
    return (f'<span>Taban renk: <strong>{", ".join(f"{n / FACTOR_Q:.4f}" for n in scale["renk_q"])}</strong></span>'
            f'<span>Pürüzlülük: <strong>{scale["puruz_q"] / FACTOR_Q:.4f}</strong></span>'
            f'<span>Metaliklik: <strong>{scale["metalik_q"] / FACTOR_Q:.4f}</strong></span>')


def render_index(proof):
    items = []
    for row in proof["alanlar"]:
        title = ROLE_LABELS[row["kimlik"]]
        pics = []
        for side, label in zip(SIDES, ("Önceki malzeme", "Sonraki malzeme"), strict=True):
            image = row[side]["numune"]["dosya"]
            pics.append(f'<figure><img src="{image}" alt="{title} · {label.lower()}" width="128" height="128">'
                        f'<figcaption>{label}{edition_details(row[side]["pbr"])}</figcaption></figure>')
        changes = " · ".join(TITLES[k] for k in row["degisen"]) if row["degisen"] else "İncelenen malzeme katsayıları aynı"
        stats = row["numune_farki"]
        items.append(f'<section><h2>{title}</h2><p>{changes}</p><div>{"".join(pics)}</div>'
                     f'<p>Merkezde eşik üstü fark: {stats["esik_ustu"]} / {stats["ornek"]} piksel. '
                     f'En büyük kanal farkı: {stats["tepe"]} / 255.</p></section>')
    return ("""<!doctype html>
<html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'">
<title>AURA portre malzeme karşılaştırması</title>
<style>body{max-width:67rem;margin:auto;padding:1rem;background:#111720;color:#eef4fb;font:1rem system-ui;line-height:1.55}
p{margin:.5rem 0}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,23rem),1fr));gap:.9rem}
section{border:1px solid #71859c;padding:.7rem;border-radius:.45rem}h2{font-size:1.13rem;margin:.1rem 0}
section div{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.55rem}figure{margin:0}
img{display:block;width:min(100%,128px);height:auto}figcaption span{display:block;font-size:.81rem}
</style><h1>Portrede malzeme değişikliği</h1>
""" + f"<p>Seçilen karakter: {escape(proof['karakter'])}.</p>" + """
<p>Her iki sürümün aynı karaktere bağlı yerel malzemesi, Blender’da aynı küre, kamera ve ışıklarla işlendi.
Buradaki renk farkı karakterin yüzündeki görünme alanını veya portre fotoğrafının farkını ölçmez:
yüz biçimini ve saç örtmesini değerlendirmek için ortak kadraj ve derinlik incelemesine bak.</p>
<p>Sekiz opak malzemenin taşınabilir taban rengi, pürüzlülüğü ve metalikliği incelenir. Renk değerleri doğrusal;
piksel karşılaştırması 8 bit görüntü kodudur, insanın algıladığı renk mesafesi veya fiziksel ölçüm değildir.
Bağlı dokular, saç tutamları, animasyon, saydamlık ve Blender’a özel taşınmayan düğümler ölçülmez.</p>
""" + f'<main>{"".join(items)}</main></html>\n').encode()


def collect_images(root, values, *, rendering=False):
    entries = []
    for i, role in enumerate(ROLE_LABELS, start=1):
        before, after = (values[side][role] for side in SIDES)
        record = {"kimlik": role, "degisen": changed_factors(before, after)}
        swatches = []
        for side in SIDES:
            name = filename(i, side)
            path = root / name
            rendered = single.regular(path, MAX_IMAGE)
            image = raw_swatch(rendered)
            validate_swatch(image)
            if rendering:
                # Renderer metadata is not evidence; keep precisely the rendered RGB codes.
                path.write_bytes(image)
            else:
                single.check(image == rendered, "Malzeme numunesi beklenen sabit PNG biçiminde değil.")
            record[side] = {"pbr": values[side][role], "numune": asset(name, image)}
            swatches.append(image)
        facts = pixel_evidence(*swatches)
        # Controlled rendering must agree when all factors in this deliberately
        # closed profile are identical. Do not equate identical perceived color
        # with identical values when subpixel/tone-map rounding loses information.
        single.check(record["degisen"] or swatches[0] == swatches[1],
                     "Aynı PBR numuneleri aynı Blender ışığında aynı RGB verisini vermeli.")
        record["numune_farki"] = facts
        entries.append(record)
    return entries


def prepare(shared_dir, approved, first, last, story):
    shared = pair.verify_pair(shared_dir, approved)
    selections = pairs_inputs(shared, first, last, story)
    values = {side: portable_values(selected.portable) for side, selected in zip(SIDES, selections, strict=True)}
    return shared, selections, values


def compare_import(output, truth):
    for side in SIDES:
        observation = output / f"{side}.json"
        read = single.decode(single.regular(observation, MAX_JSON))
        single.closed(read, ROLE_LABELS, "Blender malzeme kayıtları")
        single.check(all(same_parameters(truth[side][role], read[role]) for role in ROLE_LABELS),
                     "Blender malzeme ölçümü onaylı taşınabilir malzemeyle eşleşmiyor.")
        observation.unlink()


def verify_files(root, values):
    single.known_dir(root)
    expected = {RECEIPT, INDEX, *(filename(i, side) for i in range(1, len(ROLE_LABELS) + 1) for side in SIDES)}
    single.check({f.name for f in root.iterdir()} == expected,
                 "Malzeme incelemesi yalnız beklenen sabit teslim dosyalarını içermeli.")
    return collect_images(root, values)


def publish(shared_dir: Path, approved: str, first: Path, last: Path,
            story: Path, target: Path, engine: str):
    original = proof_inventory(shared_dir)
    shared, editions, truth = prepare(shared_dir, approved, first, last, story)
    absolute = single.prepare_output(editions, target)
    single.check(not absolute.parent.is_relative_to(shared_dir.resolve()),
                 "Malzeme raporu onaylı ortak kadraj klasörünün dışında hazırlanmalı.")
    with tempfile.TemporaryDirectory(prefix=".aura-portre-malzeme-", dir=absolute.parent) as temp:
        staging = Path(temp)
        profile = staging / "blender-profili"
        output = staging / "teslim"
        profile.mkdir()
        output.mkdir()
        sources = []
        for side, selected in zip(SIDES, editions, strict=True):
            copy = staging / f"{side}.glb"
            copy.write_bytes(selected.portable)
            sources.append(str(copy))
        single.blender_run(("--malzeme", *sources, shared["karakter"], str(output)),
                           engine, profile, 150, b"AURA_PORTRE_MALZEME_OK")
        compare_import(output, truth)
        values = content(shared, approved, collect_images(output, truth, rendering=True))
        raw, html = single.encode(values), render_index(values)
        single.check(len(raw) <= MAX_JSON and len(html) <= MAX_HTML, "Yerel malzeme raporu boyut sınırını aştı.")
        (output / RECEIPT).write_bytes(raw)
        (output / INDEX).write_bytes(html)
        single.check(same(verify_files(output, truth), values["alanlar"]), "Malzeme raporu üretim sonrası değişti.")
        for selected in editions:
            single.assert_source_preserved(selected)
        single.check(proof_inventory(shared_dir) == original, "Onaylı ortak kadraj dosyaları değişti.")
        single._new_output(output, absolute)
    return single.sha(raw)


def verify(root: Path, approved_report: str, shared_dir: Path, approved: str,
           first: Path, last: Path, story: Path):
    single.known_dir(root)
    raw = single.regular(root / RECEIPT, MAX_JSON)
    single.check(single.match_sha(approved_report) and single.sha(raw) == approved_report,
                 "Malzeme raporu onaylanan tam ize uymuyor.")
    shared, _, truth = prepare(shared_dir, approved, first, last, story)
    expected = content(shared, approved, verify_files(root, truth))
    single.check(same(single.decode(raw), expected),
                 "Malzeme raporu kaynak katsayıları veya gerçek numune ölçümleriyle eşleşmiyor.")
    single.check(single.regular(root / INDEX, MAX_HTML) == render_index(expected),
                 "Yerel malzeme inceleme sayfası doğrulanmış içerikle eşleşmiyor.")
    return expected


def add_commands(cmds):
    for keyword, message in (("uret", "Onaylı portre çiftinin PBR yüzeylerini aynı Blender ışığında numunele."),
                             ("dogrula", "Onaylı malzeme raporunu Blender olmadan kaynak ve numunelerle doğrula.")):
        command = cmds.add_parser(f"malzeme-{keyword}", help=message)
        command.add_argument("--cift", type=Path, required=True)
        command.add_argument("--cift-onayi", required=True)
        command.add_argument("--once-paket", type=Path, required=True)
        command.add_argument("--sonra-paket", type=Path, required=True)
        command.add_argument("--oyku", type=Path, required=True)
        if keyword == "uret":
            command.add_argument("--cikti", type=Path, required=True)
            command.add_argument("--blender", default="blender")
        else:
            command.add_argument("--inceleme", type=Path, required=True)
            command.add_argument("--rapor-onayi", required=True)


def run_command(args):
    signed = (args.cift, args.cift_onayi, args.once_paket, args.sonra_paket, args.oyku)
    if args.action == "malzeme-dogrula":
        verify(args.inceleme, args.rapor_onayi, *signed)
        print("Yerel portre malzeme raporu, kaynaklar ve numuneler Blender açılmadan doğrulandı.")
    else:
        engine = single.shutil.which(args.blender)
        single.check(engine is not None, "Kurulu yerel Blender çalıştırıcısını --blender ile seç.")
        result = publish(*signed, args.cikti, engine)
        print(f"Yerel portre malzeme makbuzu (SHA-256): {result}")
