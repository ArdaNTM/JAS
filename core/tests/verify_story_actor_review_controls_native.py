"""Exercise the actual detached Derin review entry, Godot signals and mesh vertices."""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

CORE = Path(__file__).resolve().parents[1]
SCRIPT = CORE / "scripts" / "story_actor_review_launch.py"
sys.path.insert(0, str(SCRIPT.parent))
from story_actor_godot_preview import ASSETS, OVERLAY_LEAF, encode
from story_actor_recipe_preflight import MORPHS
from story_actor_review_launch import (
    CENTRAL_MOUTH_LEAF, HAIR_BYTES, HAIR_LEAF, HAIR_SHA, IRIS_LEAF, IRIS_MODEL_SHA, MODEL, MOUTH_LEAF, MOUTH_PROFILES, PROJECT_ROOT,
    BROW_BYTES, BROW_LEAF, BROW_SHA, checked_engine, read_brow_trial, read_hair_trial, stage, verify,
)

RUNTIME_LEAVES = {"review.gd", "pose_memory.gd", "closeup_views.gd", "iris_trial.gd", "mouth_trial.gd", "hair_trial.gd", "brow_trial.gd"}

MARK = "AURA_DERIN_GODOT_KONTROL "


def sha(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def inventory(root):
    assert set(p.name for p in root.iterdir()) == PROJECT_ROOT
    return {p.name: (p.stat().st_size, p.stat().st_ino, p.stat().st_mtime_ns, sha(p)) for p in root.iterdir()}


def call(args, result_root, tag, expect=0, message=None, env=None):
    outcome = subprocess.run(args, stdin=subprocess.DEVNULL, capture_output=True, encoding="utf-8", timeout=115, env=env)
    (result_root / (tag + ".log")).write_text(outcome.stdout + outcome.stderr, encoding="utf-8")
    assert outcome.returncode == expect, (tag, outcome.returncode, outcome.stdout, outcome.stderr)
    assert "SCRIPT ERROR:" not in outcome.stderr + outcome.stdout, tag
    if message:
        assert message in outcome.stdout + outcome.stderr, (tag, outcome.stdout, outcome.stderr)
    if expect:
        assert MARK not in outcome.stdout
        if expect == 1:
            assert "Godot Engine" not in outcome.stdout, f"{tag}: verifier should refuse before starting engine"
    return outcome.stdout


def analyze(stdout, approval):
    rows = [line.removeprefix(MARK) for line in stdout.splitlines() if line.startswith(MARK)]
    assert len(rows) == 1
    record = json.loads(rows[0])
    assert record["plan_sha256"] == approval
    assert record["glb_sha256"] == ASSETS[MODEL][1]
    history=record["poz_gecmisi"]
    assert history["a"] == [0,0,30,0,20,0,0]
    assert history["b"] == [0,18,0,0,0,24,0]
    assert history["orta"] == [0,9,15,0,10,12,0]
    assert history["kaydirma_adimi"] == 1 and history["kose_sayisi"] == 10256
    assert 0. <= history["en_buyuk_orta_hata_metre"] < .000001
    for flag in ("gecmis_yazmayan_onizleme","gecmis_dallanmasi","notre_dondu","kadraj_degismedi"):
        assert history[flag] is True
    mouse=history["yerel_isaretci"]
    assert mouse["cozulen_gecmis_adimi"] == 1 and mouse["sinyaller"] >= 2 and 10 <= mouse["son_yuzde"] <= 45
    closeups=record["esli_yakin_plan"]
    for property_name in ("ortak_dunya","tek_ag_kontrolu","notr_ve_iki_poz","kaydirici_ve_gecmis_degismedi",
                          "ilk_kadraj_geri_geldi","sonraki_adim_korundu"):
        assert closeups[property_name] is True
    regions=closeups["bolgeler"]
    assert set(regions)=={"yuz","goz","agiz"}
    assert regions["goz"]["merkez_y"]>regions["agiz"]["merkez_y"]+.035
    assert regions["goz"]["yukseklik_metre"]<regions["yuz"]["yukseklik_metre"]*.80
    assert regions["agiz"]["yukseklik_metre"]<regions["yuz"]["yukseklik_metre"]*.80
    assert regions["yuz"]["referans_kose"]>regions["goz"]["referans_kose"]>200
    assert 400<regions["agiz"]["referans_kose"]<regions["yuz"]["referans_kose"]
    for region in regions.values():
        front, angled = region["on"], region["uc_ceyrek"]
        assert len(front)==len(angled)==8
        assert min(point[0] for point in angled)>.05 and max(point[0] for point in angled)<.95
        for bounded in (front,angled):
            assert all(len(point)==2 and all(.05<value<.95 for value in point) for point in bounded)
            assert max(point[0] for point in bounded)-min(point[0] for point in bounded)>.40
        assert sum(abs(a[0]-b[0]) for a,b in zip(front,angled))>.35
    parts=closeups["bagli_mimikler"]
    assert set(parts)=={"_teeth_base","_tongue01","_eyelashes01"}
    tooth=parts["_teeth_base"]
    assert 1000<tooth["a_degisen_kose"]<tooth["toplam_kose"] and tooth["b_degisen_kose"]==0
    assert .001<tooth["a_en_buyuk_metre"]<.015
    tongue=parts["_tongue01"]
    assert tongue["a_degisen_kose"]==tongue["toplam_kose"] and tongue["b_degisen_kose"]==0
    lash=parts["_eyelashes01"]
    assert lash["a_degisen_kose"]==lash["b_degisen_kose"]>20 and lash["a_x"]*lash["b_x"]<0.
    before_size, after_size=closeups["ortak_yeniden_boyut"]
    assert before_size!=after_size and all(value>100 for size in (before_size,after_size) for value in size)
    assert record["yerel_onizleme"] is True and record["sahne_kaydi"] is False
    assert record["sinyaller"] == 11 and record["notr_koseler"] == 10256
    assert set(record["kontroller"]) == MORPHS
    assert record["yuz_merkezi"][2] > record["beden_merkezi"][2]
    cameras = record["onceki_kadraj"], record["uc_ceyrek_kadraj"]
    assert abs(cameras[0][0]) < 0.0001 and cameras[1][0] < -0.1
    for where in cameras:
        assert where[2] > record["yuz_merkezi"][2] + 0.3
    projected = record["yuz_izdusumu_on"], record["yuz_izdusumu_sol"]
    assert projected[0] != projected[1]
    for view in projected:
        assert len(view) == 8
        assert all(len(point) == 2 and all(math.isfinite(value) and 0.1 < value < 0.9 for value in point) for point in view)
        # Native projected facial area isn't a single screen point.
        xs, ys = zip(*view)
        assert max(xs) - min(xs) > .20 and max(ys) - min(ys) > .19
    assert sum(abs(a[0] - b[0]) for a,b in zip(*projected)) > .2
    for morph, change in record["kontroller"].items():
        assert type(change["degisen_kose"]) is int and 500 < change["degisen_kose"] < 3000, (morph, change)
        assert .001 < change["en_buyuk_metre"] < .015, (morph, change)
    for pair in ("cheekSquint","eyeBlink","mouthSmile"):
        sides = [record["kontroller"][pair+direction]["etki_merkezi_x"] for direction in ("Left", "Right")]
        assert sides[0] * sides[1] < 0 and abs(sides[0] - sides[1]) > .015, (pair, sides)
    return record


def assert_mouth(record, original, leaf):
    report = record.pop("dudak_deneme")
    assert record == original, "optional default retained the exact prior signals, camera and report"
    assert set(report) == {
        "glb_sha256", "ilk_gorunum_ozgun", "geri_donus_ayni_ag", "ayni_iskelet_malzeme", "ayni_iki_kamera",
        "ayni_mimik_ve_gecmis", "gorsel_kabul", "notr_degisen_kose", "notr_en_buyuk_metre",
        "acilista_degisen_kose", "acikta_degisen_kose", "gulumsemede_degisen_kose", "mimikler",
    }
    assert report["glb_sha256"] == MOUTH_PROFILES[leaf][1]
    assert report["gorsel_kabul"] is False
    for invariant in ("ilk_gorunum_ozgun", "geri_donus_ayni_ag", "ayni_iskelet_malzeme",
                      "ayni_iki_kamera", "ayni_mimik_ve_gecmis"):
        assert report[invariant] is True
    assert 180 <= report["notr_degisen_kose"] <= 230
    assert 170 <= report["acilista_degisen_kose"] <= report["notr_degisen_kose"]
    lower, upper = (.00082, .00086) if leaf == CENTRAL_MOUTH_LEAF else (.00060, .00065)
    assert lower <= report["notr_en_buyuk_metre"] <= upper
    assert report["acikta_degisen_kose"] == report["gulumsemede_degisen_kose"] == 0
    assert set(report["mimikler"]) == MORPHS
    for key, wanted in zip(sorted(MORPHS), [.07,.12,.18,.23,.02,.04,.06], strict=True):
        before_after = report["mimikler"][key]
        assert set(before_after) == {"once", "deneme", "geri"}
        assert all(type(actual) is float and math.isclose(actual, wanted, abs_tol=1e-6)
                   for actual in before_after.values()), (key, before_after, wanted)
    return report


def local_stamp(path):
    stat = path.stat()
    return (stat.st_size, stat.st_ino, stat.st_mtime_ns, sha(path))


def mouth_failures(mouth, baseline, chosen, approved, engine, base, out, sandbox, other=None):
    leaf = mouth.name
    size, exact_sha, token = MOUTH_PROFILES[leaf]
    ending = "-merkez" if leaf == CENTRAL_MOUTH_LEAF else ""
    sandbox = sandbox / ("dudak" + ending)
    sandbox.mkdir(mode=0o700)
    from story_actor_review_launch import read_mouth_trial
    picked = sandbox / "dudak-kaynagi"
    picked.mkdir(mode=0o700)

    def invoke(leaf, tag, message):
        return call([*base, "--ayrik", str(chosen), "--onay", approved, "--dudak-deneme", str(leaf)],
                    out, tag + ending, expect=1, message=message)

    alternate_name = picked / MODEL
    shutil.copyfile(mouth, alternate_name)
    invoke(alternate_name, "ret-dudak-farkli-ad", "sabit adlı")
    substitute = picked / leaf
    substitute.symlink_to(mouth)
    invoke(substitute, "ret-dudak-baglanti", "normal")
    substitute.unlink()
    substitute.write_bytes(b"glTF" + bytes(8))
    invoke(substitute, "ret-dudak-kisa", "kesin yerel dosya izi")
    with substitute.open("r+b") as candidate:
        candidate.truncate(size+1)
    invoke(substitute, "ret-dudak-uzun", "izinli boyutta")
    if other is not None:
        shutil.copyfile(other, substitute)
        rejection = "kesin yerel dosya izi" if other.stat().st_size <= size else "izinli boyutta"
        invoke(substitute, "ret-dudak-yanlis-profil", rejection)
    shutil.copyfile(mouth, substitute)
    with substitute.open("r+b") as candidate:
        candidate.seek(-100, os.SEEK_END)
        byte = candidate.read(1)
        candidate.seek(-100, os.SEEK_END)
        candidate.write(bytes([byte[0]^1]))
    assert substitute.stat().st_size == size and sha(substitute) != exact_sha
    invoke(substitute, "ret-dudak-degisen-kimlik", "kesin yerel dosya izi")
    invoke(chosen / leaf, "ret-dudak-paket-ici", "paketinin dışında")

    staged = sandbox / "dogrulanmis-dudak"
    staged.mkdir(mode=0o700)
    verified = verify(chosen, approved)
    stage(verified, staged, mouth_trial=read_mouth_trial(mouth, verified), mouth_leaf=leaf)
    assert set(p.name for p in staged.iterdir()) == PROJECT_ROOT | RUNTIME_LEAVES | {leaf}
    assert sha(staged / leaf) == exact_sha
    guard = sandbox / "dudak-motor-verisi"
    guard.mkdir(mode=0o700)
    env = {**os.environ, **dict.fromkeys(("XDG_DATA_HOME","XDG_CACHE_HOME","XDG_CONFIG_HOME",
                                          "HOME","APPDATA","LOCALAPPDATA"), str(guard))}
    native = [str(engine), "--headless", "--audio-driver", "Dummy", "--path", str(staged),
              "--script", "res://review.gd", "--", approved, "kanit"]
    shutil.copyfile(substitute, staged / leaf)
    call([*native, token], out, "motor-ret-degisen-dudak" + ending, expect=2,
         message="sabit Derin dudak denemesi", env=env)
    # A bad staged optional file has no authority if no option was selected.
    assert analyze(call(native, out, "motor-ozgun-dudak-tamponu-yok-saydi" + ending, env=env), approved) == baseline
    call([*native, "izinsiz-deneme"], out, "motor-ret-bilinmeyen-kip" + ending, expect=2,
         message="inceleme kipi", env=env)
    (staged / leaf).unlink()
    call([*native, token], out, "motor-ret-eksik-dudak" + ending, expect=2,
         message="sabit Derin dudak denemesi", env=env)


def exercise_hair(chosen, out, approved, engine, base, candidate, baseline):
    before = local_stamp(candidate)
    assert candidate.name == HAIR_LEAF and before[0] == HAIR_BYTES and before[-1] == HAIR_SHA
    flags = [*base, "--ayrik", str(chosen), "--onay", approved, "--sac-deneme"]
    first = analyze(call([*flags, str(candidate)], out, "08-ayni-poz-ayri-sac"), approved)
    second = analyze(call([*flags, str(candidate)], out, "09-tekrar-ayni-poz-ayri-sac"), approved)
    assert first == second
    evidence = first.pop("sac_deneme")
    assert first == baseline
    assert evidence == {
        "ayni_ag_ve_iskelet": True, "ayni_iki_kamera": True, "ayni_mimik_ve_gecmis": True,
        "geri_donus_ayni_malzeme": True, "gorsel_kabul": False, "ilk_gorunum_ozgun": True,
        "png_sha256": HAIR_SHA,
    }
    call([*flags, str(candidate), "--dudak-deneme", str(candidate)], out, "ret-sac-dudak-birlikte", expect=2)
    call([*flags, str(candidate), "--sac-deneme", str(candidate)], out, "ret-iki-sac-secimi", expect=2)
    with tempfile.TemporaryDirectory(prefix="sac-secimi-", dir=out) as isolated:
        tmp = Path(isolated)
        wrong = tmp / "baska-ad.png"
        shutil.copyfile(candidate, wrong)
        call([*flags, str(wrong)], out, "ret-sac-yanlis-ad", expect=1, message="sabit adlı PNG")
        variant = tmp / HAIR_LEAF
        shutil.copyfile(candidate, variant)
        with variant.open("r+b") as file:
            file.seek(-100, os.SEEK_END)
            value = file.read(1)
            file.seek(-100, os.SEEK_END)
            file.write(bytes([value[0] ^ 1]))
        call([*flags, str(variant)], out, "ret-sac-degisen-kimlik", expect=1, message="kesin yerel dosya izi")
        call([*flags, str(chosen / HAIR_LEAF)], out, "ret-sac-paket-ici", expect=1, message="paketinin dışında")

        checked = verify(chosen, approved)
        stage_root = tmp / "motor"
        stage_root.mkdir(mode=0o700)
        stage(checked, stage_root, hair_trial=read_hair_trial(candidate, checked))
        assert set(p.name for p in stage_root.iterdir()) == PROJECT_ROOT | RUNTIME_LEAVES | {HAIR_LEAF}
        assert sha(stage_root / HAIR_LEAF) == HAIR_SHA
        own = tmp / "ortam"
        own.mkdir(mode=0o700)
        env = {**os.environ, **dict.fromkeys(("XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_CONFIG_HOME",
                                             "HOME", "APPDATA", "LOCALAPPDATA"), str(own))}
        native_flags = [str(engine), "--headless", "--audio-driver", "Dummy", "--path", str(stage_root),
                        "--script", "res://review.gd", "--", approved, "kanit"]
        shutil.copyfile(variant, stage_root / HAIR_LEAF)
        call([*native_flags, "sac-denemesi"], out, "motor-ret-degisen-sac", expect=2,
             message="sabit Derin saç çizgisi denemesi", env=env)
        assert analyze(call(native_flags, out, "motor-sac-varsayilanda-haric", env=env), approved) == baseline
        (stage_root / HAIR_LEAF).unlink()
        call([*native_flags, "sac-denemesi"], out, "motor-ret-eksik-sac", expect=2,
             message="sabit Derin saç çizgisi denemesi", env=env)
    assert before == local_stamp(candidate)
    out.joinpath("godot-sac-cizgisi-gecisi.json").write_bytes(encode(evidence))
    print("AURA_DERIN_HAIR_SWITCH_OK:", HAIR_SHA, "aynı rig, iki açı, yedi mimik ve geçmiş")


def exercise_brow(chosen, out, approved, engine, base, candidate, baseline):
    stamp = local_stamp(candidate)
    assert candidate.name == BROW_LEAF and stamp[0] == BROW_BYTES and stamp[-1] == BROW_SHA
    flags = [*base, "--ayrik", str(chosen), "--onay", approved, "--kas-deneme"]
    first = analyze(call([*flags, str(candidate)], out, "10-ayni-poz-ayri-kas"), approved)
    second = analyze(call([*flags, str(candidate)], out, "11-tekrar-ayni-poz-ayri-kas"), approved)
    assert first == second
    evidence = first.pop("kas_deneme")
    assert first == baseline
    assert evidence == {
        "ayni_ana_mimik_ve_gecmis": True, "ayni_bes_kas_mimigi": True, "ayni_iki_kamera": True,
        "geri_donus_ayni_ag": True, "glb_sha256": BROW_SHA, "gorsel_kabul": False, "ilk_gorunum_ozgun": True,
    }
    call([*flags, str(candidate), "--kas-deneme", str(candidate)], out, "ret-iki-kas-secimi", expect=2)
    call([*flags, str(candidate), "--sac-deneme", str(candidate)], out, "ret-kas-sac-birlikte", expect=2)
    call([*flags, str(chosen / BROW_LEAF)], out, "ret-kas-paket-ici", expect=1, message="paketinin dışında")
    with tempfile.TemporaryDirectory(prefix="kas-secimi-", dir=out) as isolated:
        tmp=Path(isolated)
        bad=tmp / "yanlis-ad.glb"
        shutil.copyfile(candidate,bad)
        call([*flags, str(bad)], out, "ret-kas-yanlis-ad", expect=1, message="sabit adlı GLB")
        bad.rename(tmp / BROW_LEAF)
        bad=tmp / BROW_LEAF
        with bad.open("r+b") as handle:
            handle.seek(-1,os.SEEK_END)
            old=handle.read(1)
            handle.seek(-1,os.SEEK_END)
            handle.write(bytes((old[0]^1,)))
        call([*flags, str(bad)], out, "ret-kas-degisen-kimlik", expect=1, message="kesin yerel dosya izi")
        checked=verify(chosen,approved)
        staged=tmp/"motor"
        staged.mkdir(mode=0o700)
        stage(checked,staged,brow_trial=read_brow_trial(candidate,checked))
        assert set(p.name for p in staged.iterdir())==PROJECT_ROOT|RUNTIME_LEAVES|{BROW_LEAF}
        assert sha(staged / BROW_LEAF)==BROW_SHA
        own=tmp/"ortam"
        own.mkdir(mode=0o700)
        env={**os.environ,**dict.fromkeys(("XDG_DATA_HOME","XDG_CACHE_HOME","XDG_CONFIG_HOME","HOME"),str(own))}
        native=[str(engine),"--headless","--audio-driver","Dummy","--path",str(staged),
                "--script","res://review.gd","--",approved,"kanit"]
        shutil.copyfile(bad,staged / BROW_LEAF)
        call([*native,"kas-denemesi"],out,"motor-ret-degisen-kas",expect=2,message="sabit Derin kaş denemesi",env=env)
        assert analyze(call(native,out,"motor-kas-varsayilanda-haric",env=env),approved)==baseline
        (staged / BROW_LEAF).unlink()
        call([*native,"kas-denemesi"],out,"motor-ret-eksik-kas",expect=2,message="sabit Derin kaş denemesi",env=env)
    assert stamp == local_stamp(candidate)
    out.joinpath("godot-kas-yuzeyi-gecisi.json").write_bytes(encode(evidence))
    print("AURA_DERIN_BROW_SWITCH_OK:",BROW_SHA,"aynı iki açı, iskelet, mimik ve geçmiş")


def verify_cases(args):
    chosen = args.ayrik.absolute()
    out = args.cikti.absolute()
    assert chosen != out and chosen not in out.parents and out not in chosen.parents
    out.mkdir(mode=0o700, exist_ok=False)
    initial = inventory(chosen)
    directory_before = chosen.stat()
    approved = sha(chosen / OVERLAY_LEAF)
    engine, _ = checked_engine(args.godot, args.motor_onayi)
    python = [sys.executable, "-B", str(SCRIPT)]
    read_flags = ["--godot", str(engine), "--motor-onayi", args.motor_onayi, "--kanit"]
    base = [*python, *read_flags]
    def invoke(path, pin, tag, **options):
        return call([*base, "--ayrik", str(path), "--onay", pin], out, tag, **options)

    first = analyze(invoke(chosen, approved, "01-yerel-sinyaller"), approved)
    second = analyze(invoke(chosen, approved, "02-ayni-sinyaller"), approved)
    assert first == second, "two engine launches from the same three leaves must not persist a pose"
    assert not {"optik_deneme", "dudak_deneme", "sac_deneme"} & first.keys(), "original launch must not load optional assets"
    if args.sac_deneme is not None:
        exercise_hair(chosen, out, approved, engine, base, args.sac_deneme.absolute(), first)
    if args.kas_deneme:
        exercise_brow(chosen, out, approved, engine, base, args.kas_deneme.absolute(), first)
    mouths = {}
    for pick, leaf in ((args.dudak_deneme, MOUTH_LEAF), (args.merkez_dudak_deneme, CENTRAL_MOUTH_LEAF)):
        if pick is None:
            continue
        mouth = pick.absolute()
        before_mouth = local_stamp(mouth)
        size, exact_sha, _ = MOUTH_PROFILES[leaf]
        assert before_mouth[0] == size and before_mouth[-1] == exact_sha and mouth.name == leaf
        experiment = [*base, "--ayrik", str(chosen), "--onay", approved, "--dudak-deneme", str(mouth)]
        suffix = "-merkez" if leaf == CENTRAL_MOUTH_LEAF else ""
        first_trial = analyze(call(experiment, out, "06-ayni-poz-ayri-dudak" + suffix), approved)
        repeat_trial = analyze(call(experiment, out, "07-tekrar-ayni-poz-ayri-dudak" + suffix), approved)
        assert first_trial == repeat_trial
        mouth_proof = assert_mouth(first_trial, first, leaf)
        assert before_mouth == local_stamp(mouth)
        assert "Godot Engine" not in call([*experiment, "--optik-deneme", str(mouth)], out,
                                          "ret-iki-deneme" + suffix, expect=2)
        assert "Godot Engine" not in call([*experiment, "--dudak-deneme", str(mouth)], out,
                                          "ret-tekrarlanan-dudak-secimi" + suffix, expect=2)
        mouths[leaf] = (mouth, before_mouth, mouth_proof)
    optic_proof = None
    if args.optik_deneme is not None:
        optic = args.optik_deneme.absolute()
        before_optic = (optic.stat().st_ino, optic.stat().st_mtime_ns, sha(optic))
        assert before_optic[-1] == IRIS_MODEL_SHA
        opt_cmd = [*base, "--ayrik", str(chosen), "--onay", approved, "--optik-deneme", str(optic)]
        shown = analyze(call(opt_cmd, out, "04-ayni-poz-ayri-goz"), approved)
        repeated = analyze(call(opt_cmd, out, "05-tekrar-ayni-poz-ayri-goz"), approved)
        assert shown == repeated
        optic_proof = shown.pop("optik_deneme")
        assert shown == first, "loading a chosen inactive variant must not change the original control witness"
        assert optic_proof == {"onceki_yuzey":1,"deneme_yuzeyi":2,"ilk_gorunum_ozgun":True,
                              "geri_donus_ayni_ag":True,"ayni_iskelet":True,"ayni_iki_kamera":True,
                              "ayni_mimik_ve_gecmis":True,"kornea_pasif":True,"glb_sha256":IRIS_MODEL_SHA,
                              "gorsel_kabul":False}
        assert (optic.stat().st_ino, optic.stat().st_mtime_ns, sha(optic)) == before_optic

    assert inventory(chosen) == initial

    # The fixture directory is separate and disposable. The approved inputs
    # are not mutated even for invalid-case testing.
    with tempfile.TemporaryDirectory(prefix="yerel-deneme-", dir=out) as isolated:
        sandbox = Path(isolated)
        staging = sandbox / "paket"
        shutil.copytree(chosen, staging)
        original = (staging / OVERLAY_LEAF).read_bytes()
        invoke(staging, "0" * 64, "ret-plan-izi", expect=1, message="kesin yerel dosya izi")
        wrong = json.loads(original)
        for tag, edit in (
            ("farkli-rol", lambda data: data.update(karakter="gece-ardic")),
            ("farkli-profil", lambda data: data.update(politika_sha256="1" * 64)),
            ("uretim-yetkisi", lambda data: data.update(uretim_yetkisi=True)),
            ("ek-kamera", lambda data: data.update(kamera="kanit-disi")),
            ("ek-mimik", lambda data: data["inceleme"]["mimikler"].append("differentMorph")),
            ("baska-dilim", lambda data: data["hedef_baglami"].update(sahne_kimligi="p0001-cati")),
            ("degisen-olcu", lambda data: data["glb"].update(bayt=1)),
        ):
            edited = copy.deepcopy(wrong)
            edit(edited)
            (staging / OVERLAY_LEAF).write_bytes(encode(edited))
            invoke(staging, sha(staging / OVERLAY_LEAF), "ret-" + tag, expect=1)
        (staging / OVERLAY_LEAF).write_bytes(original)
        extra = staging / "fazladan.gd"
        extra.write_text("extends SceneTree\n")
        invoke(staging, approved, "ret-ek-proje-icerigi", expect=1, message="izin listesi")
        extra.unlink()
        (staging / "project.godot").write_bytes((chosen / "project.godot").read_bytes() + b"\n")
        invoke(staging, approved, "ret-degisen-yapi", expect=1, message="kesin yerel dosya izi")
        shutil.copyfile(chosen / "project.godot", staging / "project.godot")
        (staging / MODEL).unlink()
        (staging / MODEL).symlink_to(chosen / MODEL)
        invoke(staging, approved, "ret-baglanti", expect=1, message="normal")
        (staging / MODEL).unlink()
        shutil.copyfile(chosen / MODEL, staging / MODEL)
        with (staging / MODEL).open("r+b") as candidate:
            candidate.seek(-1, os.SEEK_END)
            value = candidate.read(1)
            candidate.seek(-1, os.SEEK_END)
            candidate.write(bytes([value[0] ^ 1]))
        invoke(staging, approved, "ret-degisen-model", expect=1, message="kesin yerel dosya izi")

        # Wrong explicit binary pin/unsafe named non-native script never
        # becomes executable from a detached package.
        call([*python, "--godot", str(engine), "--motor-onayi", "2" * 64, "--kanit",
              "--ayrik", str(chosen), "--onay", approved], out, "ret-motor-izi", expect=1, message="motor izi")
        call([*python, *read_flags, "--ayrik", str(chosen), "--onay", approved],
             out, "ret-yazilamaz-paket-konumu", expect=1, message="ayrık paketin içine",
             env={**os.environ,"TMPDIR":str(chosen),"TEMP":str(chosen),"TMP":str(chosen)})
        not_engine = sandbox / "godot-sahte"
        not_engine.write_text("#!/bin/sh\nexit 0\n")
        not_engine.chmod(0o700)
        call([*python, "--godot", str(not_engine), "--motor-onayi", sha(not_engine), "--kanit",
              "--ayrik", str(chosen), "--onay", approved], out, "ret-motor-bicimi", expect=1, message="motor izi")
        # Fault injected after Python verification, in a disposable runtime
        # stage only. Godot itself must reject the changed model buffer or plan
        # without opening a viewport and without emitting a successful report.
        broken = sandbox / "calisma"
        broken.mkdir()
        import story_actor_review_launch as launch_scope
        legitimate_script = launch_scope.REVIEWER
        untrusted_script = sandbox / "degistirilen-review.gd"
        untrusted_script.write_bytes(legitimate_script.read_bytes() + b" ")
        try:
            launch_scope.REVIEWER = untrusted_script
            try:
                stage(verify(chosen, approved), broken)
            except ValueError as exc:
                assert "kesin yerel dosya izi" in str(exc)
            else:
                raise AssertionError("değiştirilmiş ilk taraf inceleyici başlamamalı")
            assert not list(broken.iterdir())
        finally:
            launch_scope.REVIEWER = legitimate_script
        legitimate_motion = launch_scope.POSE_MODULE
        changed_motion = sandbox / "degistirilen-pose-memory.gd"
        changed_motion.write_bytes(legitimate_motion.read_bytes() + bytes([10]))
        try:
            launch_scope.POSE_MODULE = changed_motion
            try:
                stage(verify(chosen, approved), broken)
            except ValueError as exc:
                assert "kesin yerel dosya izi" in str(exc)
            else:
                raise AssertionError("değiştirilmiş poz geçmişi inceleyiciye giremez")
            assert not list(broken.iterdir())
        finally:
            launch_scope.POSE_MODULE = legitimate_motion
        legitimate_closeup=launch_scope.CLOSEUP_MODULE
        changed_closeup=sandbox / "degistirilen-closeup.gd"
        changed_closeup.write_bytes(legitimate_closeup.read_bytes() + bytes([10]))
        try:
            launch_scope.CLOSEUP_MODULE=changed_closeup
            try:
                stage(verify(chosen,approved),broken)
            except ValueError as exc:
                assert "kesin yerel dosya izi" in str(exc)
            else:
                raise AssertionError("değiştirilmiş ilk taraf kadraj modülü başlayamaz")
            assert not list(broken.iterdir())
        finally:
            launch_scope.CLOSEUP_MODULE=legitimate_closeup
        inspected_iris = launch_scope.IRIS_MODULE
        changed_iris = sandbox / "degistirilen-iris.gd"
        changed_iris.write_bytes(inspected_iris.read_bytes() + bytes([10]))
        try:
            launch_scope.IRIS_MODULE = changed_iris
            try:
                stage(verify(chosen, approved), broken)
            except ValueError as exc:
                assert "kesin yerel dosya izi" in str(exc)
            else:
                raise AssertionError("değiştirilmiş ilk taraf iris modülü başlayamaz")
            assert not list(broken.iterdir())
        finally:
            launch_scope.IRIS_MODULE = inspected_iris
        genuine_mouth_code = launch_scope.MOUTH_MODULE
        changed_mouth_code = sandbox / "degistirilen-mouth.gd"
        changed_mouth_code.write_bytes(genuine_mouth_code.read_bytes() + b"\n")
        try:
            launch_scope.MOUTH_MODULE = changed_mouth_code
            try:
                stage(verify(chosen, approved), broken)
            except ValueError as exc:
                assert "kesin yerel dosya izi" in str(exc)
            else:
                raise AssertionError("değiştirilmiş dudak denemesi modülü başlayamaz")
            assert not list(broken.iterdir())
        finally:
            launch_scope.MOUTH_MODULE = genuine_mouth_code
        for key, (mouth, _, _) in mouths.items():
            other = next((entry[0] for leaf, entry in mouths.items() if leaf != key), None)
            mouth_failures(mouth, first, chosen, approved, engine, base, out, sandbox, other)
        if args.optik_deneme is not None:
            picked = sandbox / "optics"
            picked.mkdir()
            illicit = picked / IRIS_LEAF
            illicit.symlink_to(args.optik_deneme.absolute())
            commands = [*base,"--ayrik",str(chosen),"--onay",approved,"--optik-deneme",str(illicit)]
            call(commands, out, "ret-optik-baglanti", expect=1, message="normal")
            illicit.unlink()
            shutil.copyfile(args.optik_deneme, illicit)
            with illicit.open("r+b") as candidate:
                candidate.seek(-100, os.SEEK_END)
                current = candidate.read(1)
                candidate.seek(-100, os.SEEK_END)
                candidate.write(bytes([current[0] ^ 1]))
            call(commands, out, "ret-optik-degisen-kimlik", expect=1, message="kesin yerel dosya izi")
            shortcut = sandbox / MODEL
            shorthand = [*base,"--ayrik",str(chosen),"--onay",approved,"--optik-deneme",str(shortcut)]
            call(shorthand, out, "ret-optik-farkli-ad", expect=1, message="sabit adlı")
            optical_stage = sandbox / "dogrulanmis-optik"
            optical_stage.mkdir()
            verified_trial = launch_scope.read_trial(args.optik_deneme.absolute(), verify(chosen, approved))
            stage(verify(chosen, approved), optical_stage, verified_trial)
            assert sha(optical_stage / IRIS_LEAF) == IRIS_MODEL_SHA
            shutil.copyfile(illicit, optical_stage / IRIS_LEAF)
            fixed_optical = [str(engine), "--headless", "--audio-driver", "Dummy",
                 "--path",str(optical_stage), "--script","res://review.gd","--",approved,"kanit","iris-denemesi"]
            guard = sandbox / "motor-verisi"
            guard.mkdir()
            env = {**os.environ,"XDG_DATA_HOME":str(guard),"XDG_CACHE_HOME":str(guard),
                   "XDG_CONFIG_HOME":str(guard),"HOME":str(guard),"APPDATA":str(guard),"LOCALAPPDATA":str(guard)}
            call(fixed_optical, out, "motor-ret-degisen-optik", expect=2, message="Derin iris denemesi", env=env)
        # The standalone history validator uses the same pinned runtime
        # module, with a separate approved local test entry and no I/O.
        memory_root = sandbox / "poz-denetimi"
        memory_root.mkdir(mode=0o700)
        stage(verify(chosen, approved), memory_root)
        shutil.copyfile(CORE / "tests" / "probe_story_actor_pose_memory.gd", memory_root / "poz-denetimi.gd")
        flags=[str(engine), "--headless", "--audio-driver", "Dummy", "--path", str(memory_root),
               "--script", "res://poz-denetimi.gd"]
        call(flags,out,"03-poz-yuvasi-ve-gecmis",message="AURA_DERIN_POSE_MEMORY_OK")
        stage(verify(chosen, approved), broken)
        fixed = [str(engine), "--headless", "--audio-driver", "Dummy", "--path", str(broken),
                 "--script", "res://review.gd", "--", approved, "kanit"]
        path = broken / MODEL
        with path.open("r+b") as payload:
            payload.seek(-100, os.SEEK_END)
            last = payload.read(1)
            payload.seek(-100, os.SEEK_END)
            payload.write(bytes([last[0] ^ 1]))
        call(fixed, out, "motor-ret-degisen-tampon", expect=2, message="Kesin Derin paketi")
        shutil.copyfile(chosen / MODEL, path)
        (broken / OVERLAY_LEAF).write_bytes(original+b"\n")
        call(fixed, out, "motor-ret-degisen-plan", expect=2, message="Kesin Derin paketi")
        assert set(p.name for p in broken.iterdir())==PROJECT_ROOT|RUNTIME_LEAVES

    assert inventory(chosen) == initial
    directory_after = chosen.stat()
    assert (directory_before.st_ino,directory_before.st_mtime_ns)==(directory_after.st_ino,directory_after.st_mtime_ns)
    out.joinpath("godot-mimik-kontrolu.json").write_bytes(encode(first))
    if optic_proof is not None:
        out.joinpath("godot-iris-gecisi.json").write_bytes(encode(optic_proof))
        print("AURA_DERIN_IRIS_SWITCH_OK:", IRIS_MODEL_SHA, "aynı rig, iki açı, mimik ve geçmiş; kornea pasif")
    for leaf, (mouth, before_mouth, mouth_proof) in mouths.items():
        assert before_mouth == local_stamp(mouth)
        proof_leaf = "godot-merkez-dudak-gecisi.json" if leaf == CENTRAL_MOUTH_LEAF else "godot-dudak-gecisi.json"
        out.joinpath(proof_leaf).write_bytes(encode(mouth_proof))
        print("AURA_DERIN_MOUTH_SWITCH_OK:", MOUTH_PROFILES[leaf][1], "aynı rig, iki açı, yedi mimik ve geçmiş")
    print("AURA_ONE_REVIEW_CONTROLS_NATIVE_OK:", approved, first["glb_sha256"], "7 mimik, A/B geçmişi, 3 eşlenmiş çift kadraj, 3 bağlı ağız/göz yüzeyi, kaynak değişmedi")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--ayrik", required=True, type=Path)
    cli.add_argument("--godot", required=True, type=Path)
    cli.add_argument("--motor-onayi", required=True)
    cli.add_argument("--cikti", required=True, type=Path)
    cli.add_argument("--optik-deneme", type=Path)
    cli.add_argument("--dudak-deneme", type=Path)
    cli.add_argument("--merkez-dudak-deneme", type=Path)
    cli.add_argument("--sac-deneme", type=Path)
    cli.add_argument("--kas-deneme", type=Path)
    verify_cases(cli.parse_args())
