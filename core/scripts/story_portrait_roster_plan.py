"""Portable order of explicitly selected single-actor portrait requests. Never dispatches."""
from __future__ import annotations

from dataclasses import dataclass
from html import escape
from pathlib import Path
import tempfile

from aura_core.providers import portrait_production_mcp as native
from build_story_game_assets_blender import CAST_PACKAGE_BUDGET, parse_story
from story_cast_project import _new_output, check_approval, encode, regular, sha
from story_godot_export import decode
from story_portrait_plan import MAX_BYTES, parse_portraits

STORY = "oyku.json"
PLAN = "aura-portre-isleri.json"
INDEX = "portre-isleri.html"
PROFILE = "yerel-portre-isleri-1"
MAX_SELECTION = 20_000
MAX_PLAN = 70_000
MAX_INDEX = 55_000
CHOICES = ("karakter", "cikti_adi", "secenekler")
FIELDS = ("karakter", "cikti_adi", "secenekler", "mekan", "portre_dosyasi", "portre_sha256", "izdusus_sha256")
NOTE_NAMES = {"iris": "Ayrıntılı iris", "bakis": "Yatay bakış", "kas": "Kaş mimikleri",
              "goz-acikligi": "Göz açıklığı", "yuz": "Yüz işçiliği"}
PORTRAIT_KEYS = ("karakter", "yuz", "sac", "kas", "sac_rengi", "iris_rengi", "sac_dokusu", "sac_ayrimi", "sac_hacmi")


def require(ok, why):
    if not ok:
        raise ValueError(why)


def closed(row, keys, label):
    require(type(row) is dict and set(row) == set(keys), f"{label}: yalnız bilinen alanlar gerekli.")
    return row


def valid_sha(value):
    native._stamp(value)
    return value


def stage_directory(path):
    require(path.is_dir() and not path.is_symlink() and not getattr(path, "is_junction", lambda: False)(),
            "Klasör doğrudan yerel bir dizin olmalı.")
    return path


def actor_file(actor):
    return f"portre-{actor}.json"


@dataclass(frozen=True)
class Draft:
    metadata: dict
    story_raw: bytes
    portraits: dict[str, bytes]

    def rows(self):
        return {entry["karakter"]: entry for entry in self.metadata["isler"]}

    def selection(self, actor):
        row = self.rows()[actor]
        return native.PortraitSelection(self.story_raw, self.portraits[actor], sha(self.story_raw),
                                        row["portre_sha256"], actor, row["cikti_adi"], tuple(row["secenekler"]))

    def manifest(self):
        return encode(self.metadata)

    def approved(self):
        return sha(self.manifest())


def normalize_jobs(rows):
    require(type(rows) is list and 1 <= len(rows) <= CAST_PACKAGE_BUDGET, "1–25 özgün yerel portre işi seç.")
    actors, jobs, result = set(), set(), []
    for row in rows:
        item = closed(row, CHOICES, "Yerel üretim seçimi")
        actor = native._id(item["karakter"], "Seçilen karakter kimliği geçersiz.")
        job = native._id(item["cikti_adi"], "Yerel çıktı adı geçersiz.")
        detail = native._valid_options(item["secenekler"], array=True)
        require(actor not in actors and job not in jobs, "Karakter ve yerel çıktı adı tekrar edemez.")
        actors.add(actor)
        jobs.add(job)
        result.append({"karakter": actor, "cikti_adi": job, "secenekler": list(detail)})
    return result


def selection_plan(raw):
    require(0 < len(raw) <= MAX_SELECTION, "Yerel iş seçimi boş veya boyut sınırını aşıyor.")
    row = closed(decode(raw), ("surum", "oyku_sha256", "portreler_sha256", "isler"), "Onaylanan iş seçimi")
    require(type(row["surum"]) is int and row["surum"] == 1, "Yerel iş seçimi sürümü 1 olmalı.")
    return {"surum": 1, "oyku_sha256": valid_sha(row["oyku_sha256"]),
            "portreler_sha256": valid_sha(row["portreler_sha256"]), "isler": normalize_jobs(row["isler"])}


def local_portrait(row):
    # Same key order and newline as the shipping browser projection. Turkish
    # enums and color codes are ASCII-only; there is no locale conversion.
    return encode({"surum": 2, "portreler": [{key: row[key] for key in PORTRAIT_KEYS}]})


def actor_entry(choice, raw_story, cast, raw_portrait):
    actor = choice["karakter"]
    require(actor in cast, "Bir istek onaylanan öykünün dışında karakter seçiyor.")
    staged = native.PortraitSelection(raw_story, raw_portrait, sha(raw_story), sha(raw_portrait), actor,
                                      choice["cikti_adi"], tuple(choice["secenekler"]))
    return {**choice, "mekan": cast[actor]["location"], "portre_dosyasi": actor_file(actor),
            "portre_sha256": staged.portrait_sha256, "izdusus_sha256": sha(native._preview_source(staged))}


def compile_draft(raw_story, raw_portraits, raw_selection, exact_selection):
    check_approval(raw_selection, exact_selection)
    chosen = selection_plan(raw_selection)
    require(sha(raw_story) == chosen["oyku_sha256"] and sha(raw_portraits) == chosen["portreler_sha256"],
            "Öykü veya portreler tam onaylı seçim izleriyle eşleşmiyor.")
    story = parse_story(raw_story)
    people = {actor["id"]: actor for actor in story["characters"]}
    plans = parse_portraits(raw_portraits, story["characters"])
    require(plans["surum"] == 2, "Güncel yerel üretim için sürüm 2 portre taslağı gerekli.")
    rows = {entry["karakter"]: entry for entry in plans["portreler"]}
    packages, jobs = {}, []
    for choice in chosen["isler"]:
        actor = choice["karakter"]
        require(actor in rows and actor in people, "Seçilen karakterin bu öyküde sürüm 2 portresi bulunmalı.")
        private = local_portrait(rows[actor])
        packages[actor] = private
        jobs.append(actor_entry(choice, raw_story, people, private))
    return Draft({"surum": 1, "profil": PROFILE, "secim_sha256": exact_selection, "oyku_sha256": sha(raw_story),
                  "portreler_sha256": sha(raw_portraits), "asama": "taslak", "kaynak_taslak_sha256": None,
                  "teslim_secimi_sha256": None, "isler": jobs}, raw_story, packages)


def render(draft):
    rows = []
    for n, item in enumerate(draft.metadata["isler"], start=1):
        actor, room, job = (escape(item[k]) for k in ("karakter", "mekan", "cikti_adi"))
        options = ", ".join(NOTE_NAMES[k] for k in item["secenekler"]) or "Temel portre, ek ayrıntı yok"
        filename = item["portre_dosyasi"]
        rows.append(f'<section><h2>{n}. {actor} · {room}</h2><p>Çıktı kısa adı: <code>{job}</code>.</p>'
                    f'<p>Onayda aynen seçilecek ayrıntılar: {options}.</p>'
                    f'<p>Tek karakter portre dosyası: <code>{filename}</code></p>'
                    f'<p>Portre izi: <code>{item["portre_sha256"]}</code></p></section>')
    title = "Kalan yerel portre işleri" if draft.metadata["asama"] == "kalan" else "Yerel portre iş sırası"
    return ("""<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>AURA yerel portre iş sırası</title>
<style>body{max-width:65rem;margin:auto;padding:1rem;background:#111720;color:#eef4fb;font:1rem system-ui;line-height:1.55}
section{padding:.75rem;border:1px solid #71859c;border-radius:.5rem;margin:.75rem 0}code{overflow-wrap:anywhere}
h2{font-size:1.15rem;margin:0}p{margin:.45rem 0}</style>""" +
            f'<h1>{title}</h1><p>Tam öykü dosyası: <code>{STORY}</code>. '
            f'İzi: <code>{draft.metadata["oyku_sha256"]}</code>.</p>' + """
<p>Her iş ayrı ayrı öykü ve tek portre dosyası seçimi, aynı çıktı kısa adı ve ayrı yetkili onayı gerektirir.
Bu dosyalar yalnız bir taslaktır; onay vermez, üretimi başlatmaz ve mevcut dosyaya dokunmaz.
Daha geniş bir proje ayrı öykü paketleriyle devam edebilir. Boş ek ayrıntı listesi eski tam tarif değildir.</p>
""" + f"<main>{''.join(rows)}</main></html>\n").encode()


def validate_manifest(raw):
    value = closed(decode(raw), ("surum", "profil", "secim_sha256", "oyku_sha256", "portreler_sha256", "asama",
                                 "kaynak_taslak_sha256", "teslim_secimi_sha256", "isler"), "Yerel portre işleri")
    stage = value["asama"]
    require(type(value["surum"]) is int and value["surum"] == 1 and value["profil"] == PROFILE and
            stage in ("taslak", "kalan"), "Portre iş sırası sürümü geçersiz.")
    for key in ("secim_sha256", "oyku_sha256", "portreler_sha256"):
        valid_sha(value[key])
    for key in ("kaynak_taslak_sha256", "teslim_secimi_sha256"):
        if stage == "kalan":
            valid_sha(value[key])
        else:
            require(value[key] is None, "Başlangıç taslağı bitmiş bir inceleme kaynağı taşımaz.")
    require(type(value["isler"]) is list and 1 <= len(value["isler"]) <= CAST_PACKAGE_BUDGET,
            "Yerel iş sırası boyut sınırını aşıyor.")
    details = []
    for row in value["isler"]:
        selected = closed(row, FIELDS, "Yerel iş girdisi")
        details.append({key: selected[key] for key in CHOICES})
    return value, normalize_jobs(details)


def verify(path, approval):
    stage_directory(path)
    raw = regular(path / PLAN, MAX_PLAN)
    check_approval(raw, approval)
    value, jobs = validate_manifest(raw)
    expected_names = {STORY, PLAN, INDEX, *(actor_file(row["karakter"]) for row in jobs)}
    require({item.name for item in path.iterdir()} == expected_names, "Taslak yalnız sabit yerel inceleme dosyalarını içermeli.")
    story_raw = regular(path / STORY, native.STORY_LIMIT)
    require(sha(story_raw) == value["oyku_sha256"], "Tam öykü taslak iziyle eşleşmiyor.")
    story = parse_story(story_raw)
    people = {actor["id"]: actor for actor in story["characters"]}
    portraits, reconstructed = {}, []
    for choice in jobs:
        actor = choice["karakter"]
        private = regular(path / actor_file(actor), native.PORTRAIT_LIMIT)
        parsed = parse_portraits(private, story["characters"])
        require(parsed["surum"] == 2 and [s["karakter"] for s in parsed["portreler"]] == [actor] and
                local_portrait(parsed["portreler"][0]) == private,
                "Her iş yalnız kendi kanonik tek karakter portresini taşımalı.")
        portraits[actor] = private
        reconstructed.append(actor_entry(choice, story_raw, people, private))
    result = Draft({**value, "isler": reconstructed}, story_raw, portraits)
    require(result.manifest() == raw and render(result) == regular(path / INDEX, MAX_INDEX),
            "Yerel iş sırası, gerçek dosyalara veya önizleme öyküsüne uymuyor.")
    return result


def new_output(path, excluded):
    target = path.absolute()
    parent = stage_directory(target.parent).resolve()
    suite = parent / target.name
    require(not suite.exists() and not suite.is_symlink(), "Yalnız yeni yerel çıktı klasörü kullanılabilir.")
    require(not any(parent.is_relative_to(folder.resolve()) for folder in excluded),
            "Yeni taslağı kaynak arşiv ve üretim klasörlerinin dışında hazırla.")
    return suite


def write_draft(draft, path, *, excluded=()):
    target = new_output(path, excluded)
    with tempfile.TemporaryDirectory(prefix=".aura-portre-isleri-", dir=target.parent) as temp:
        stage = Path(temp) / "taslak"
        stage.mkdir(mode=0o700)
        files = {PLAN: draft.manifest(), INDEX: render(draft), STORY: draft.story_raw,
                 **{actor_file(actor): raw for actor, raw in draft.portraits.items()}}
        for name, content in files.items():
            (stage / name).write_bytes(content)
        approval = draft.approved()
        require(verify(stage, approval) == draft, "Yayınlanmadan önce yerel taslak değişti.")
        _new_output(stage, target)
    return approval


def from_inputs(story, portraits, selected, exact_selection):
    return compile_draft(regular(story, native.STORY_LIMIT), regular(portraits, MAX_BYTES),
                         regular(selected, MAX_SELECTION), exact_selection)


def validate_original(draft, original):
    require(draft.metadata["asama"] == "taslak", "Kalan işin kökenini ilk taslağı kullanarak doğrula.")
    require(draft.manifest() == original.manifest() and draft.portraits == original.portraits and
            draft.story_raw == original.story_raw, "Taslak tam onaylı üç kaynak dosyadan gelmiyor.")
