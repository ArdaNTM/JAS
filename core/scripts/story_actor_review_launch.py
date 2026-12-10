"""Manually open the exact detached Derin model in a first-party Godot reviewer."""
from __future__ import annotations

import argparse
from dataclasses import dataclass
import os
from pathlib import Path
import re
import subprocess
import tempfile

from story_actor_godot_preview import (
    ACTOR, ASSETS, OVERLAY_LEAF, PLAN_LIMIT, POLICY_SHA, PROFILE, PROJECT, RECEIPT_SHA, STORY_SHA, fixed_file,
)
from story_actor_recipe_preflight import MORPHS, check_entries, digest, directory, encode, equal_hash, identity, need, open_regular
from story_godot_export import StoryExportError, decode

MODEL = "karakter.glb"
STUB = "project.godot"
MOTOR_BYTES = 184_000_000
MOTOR_NAME = re.compile(r"godot[0-9A-Za-z._-]{0,80}\Z", re.I)
REVIEWER_SHA = "d0fde4b9e6c169eff73e012d6f27f470c1b962e4ed6fada49de8248c5bcea50b"
REVIEWER = Path(__file__).resolve().with_name("story_actor_review") / "review.gd"
POSE_MODULE = REVIEWER.with_name("pose_memory.gd")
POSE_SHA = "780b6539b69bd58f1636c17aa3281a20269693ab090b1cc0abd6e9d473668dca"
CLOSEUP_MODULE = REVIEWER.with_name("closeup_views.gd")
CLOSEUP_SHA = "9fe072d4fe65d0f62a4d3fd1f165189817407feed4f0bc90965591d2118b6a75"
IRIS_MODULE = REVIEWER.with_name("iris_trial.gd")
IRIS_SHA = "573405e012c58103f346b0e6b78efd37edd943ed9bbb5f4e0c2c71ca7f930521"
IRIS_LEAF = "derin-goz-denemesi.glb"
IRIS_BYTES = 31_377_704
IRIS_MODEL_SHA = "1564fa0b8f28a6a31dbbbfc6a520f7331418ec5fa7424b1a343b62737fa268d9"
MOUTH_MODULE = REVIEWER.with_name("mouth_trial.gd")
MOUTH_SHA = "87163a249d310150da034489cb83a223626e831c212fbb50c176c73daf00c686"
MOUTH_LEAF = "derin-dudak-denemesi.glb"
MOUTH_BYTES = 30_616_596
MOUTH_MODEL_SHA = "38797363b204d3fa0850128d94a2b44a863ac10734d978353c4eb5e9993e1984"
CENTRAL_MOUTH_LEAF = "derin-merkez-dudak-denemesi.glb"
CENTRAL_MOUTH_BYTES = 30_616_616
CENTRAL_MOUTH_MODEL_SHA = "d030426ee5a200977feac7e40583b4cd71eacc7066b784de0b5c9ff6c31454f5"
MOUTH_PROFILES = {
    MOUTH_LEAF: (MOUTH_BYTES, MOUTH_MODEL_SHA, "dudak-denemesi"),
    CENTRAL_MOUTH_LEAF: (CENTRAL_MOUTH_BYTES, CENTRAL_MOUTH_MODEL_SHA, "merkez-dudak-denemesi"),
}
HAIR_MODULE = REVIEWER.with_name("hair_trial.gd")
HAIR_MODULE_SHA = "5f2dedc3db2b02d3d294ace613c31223026937dfa982bca62e3a85384d3f11dc"
HAIR_LEAF = "derin-sac-cizgisi-denemesi.png"
HAIR_BYTES = 3_887_965
HAIR_SHA = "2535f2401c7d36535cfad4309e16bc407e52887bf44cf0d87d4518b1dcd514d5"
BROW_MODULE = REVIEWER.with_name("brow_trial.gd")
BROW_MODULE_SHA = "66ce97d7cd557ee07b2381ee2f73c61ea8dccc0706d44a55229119a38e82753c"
BROW_LEAF = "derin-kas-yuzeyi-denemesi.glb"
BROW_BYTES = 30_608_216
BROW_SHA = "acd8fdd682004b7e237d2bed421b348c3c808666678d74efba44120ac80730a0"
PROJECT_ROOT = {OVERLAY_LEAF, MODEL, STUB}
RUNTIME_PROJECT = b'config_version=5\n\n[application]\nconfig/name="AURA: Derin portre inceleme"\n\n[display]\nwindow/size/viewport_width=1100\nwindow/size/viewport_height=750\nwindow/stretch/mode="canvas_items"\n\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n'
# Do not pass account tokens, developer tool settings, active project
# arguments, or user plugin variables to the manually selected engine.
DISPLAY_ENV = ("DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "XDG_RUNTIME_DIR", "LANG", "LC_ALL",
               "WINDIR", "SYSTEMROOT", "SystemDrive")
PROFILE_PATHS = ("XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_CONFIG_HOME", "XDG_STATE_HOME", "HOME", "APPDATA", "LOCALAPPDATA")


@dataclass(frozen=True)
class Verified:
    root: Path
    plan: bytes
    plan_sha: str
    glb: bytes


def fields(actual, wanted):
    need(type(actual) is dict and set(actual) == set(wanted), "İnceleme bildiriminin kesin alanları eşleşmiyor.")


def stamp(raw):
    need(equal_hash(raw, raw), "İnceleme bildirimi beklenen SHA-256 izini taşımıyor.")


def check_plan(raw):
    doc = decode(raw)
    fields(doc, ("surum", "profil", "politika_sha256", "karakter", "oyku_sha256", "sanat_teslim_sha256",
                 "hedef_baglami", "glb", "inceleme", "orijinal_proje_degistirilir", "uretim_yetkisi"))
    model = {"dosya": MODEL, "bayt": ASSETS[MODEL][0], "sha256": ASSETS[MODEL][1]}
    inspection = {"ag_sayisi": 9, "kemik_sayisi": 53, "mimikler": sorted(MORPHS), "animasyon_klipleri": []}
    need(raw == encode(doc) and type(doc["surum"]) is int and doc["surum"] == 1
         and doc["profil"] == PROFILE and doc["politika_sha256"] == POLICY_SHA
         and doc["karakter"] == ACTOR and doc["oyku_sha256"] == STORY_SHA
         and doc["sanat_teslim_sha256"] == RECEIPT_SHA and doc["uretim_yetkisi"] is False
         and doc["orijinal_proje_degistirilir"] is False
         and encode(doc["glb"]) == encode(model) and encode(doc["inceleme"]) == encode(inspection),
         "Bu önizleme yalnız sabit yerel Derin teslimini ve yedi onaylı mimiği açar.")
    target = doc["hedef_baglami"]
    fields(target, ("mekan_kimligi","proje_paketi","proje_sha256","sahne_kimligi","teslim_sha256",
                    "var_olan_karakter","var_olan_sahne"))
    ordinal = target["proje_paketi"]
    need(type(ordinal) is int and 1 <= ordinal <= 9999 and target["mekan_kimligi"] == "hangar"
         and target["sahne_kimligi"] == f"p{ordinal:04d}-hangar",
         "Ayrık inceleme özgün Derin mekânının kapsamını değiştiremez.")
    stamp(target["proje_sha256"])
    stamp(target["teslim_sha256"])
    for key in ("var_olan_karakter", "var_olan_sahne"):
        metadata = target[key]
        fields(metadata, ("bayt", "sha256"))
        need(type(metadata["bayt"]) is int and 0 < metadata["bayt"] < 100_000_000, "Özgün kayıt dosyasının boyutu geçersiz.")
        stamp(metadata["sha256"])


def verify(package, approved):
    stamp(approved)
    root = directory(package)
    original = identity(root.stat())
    check_entries(root, PROJECT_ROOT)
    _, raw = fixed_file(root / OVERLAY_LEAF, PLAN_LIMIT, approved)
    check_plan(raw)
    _, stub = fixed_file(root / STUB, 1024, digest(PROJECT))
    need(stub == PROJECT, "Ayrık paket yalnız etkisiz ilk taraf proje dosyasını taşımalı.")
    box, glb = fixed_file(root / MODEL, ASSETS[MODEL][0], ASSETS[MODEL][1])
    need(box["bayt"] == ASSETS[MODEL][0], "Onaylı GLB boyutu değişti.")
    check_entries(root, PROJECT_ROOT)
    need(identity(root.stat()) == original, "Ayrık klasör okuma sırasında değişti.")
    return Verified(root, raw, approved, glb)


def read_trial(path, package):
    if path is None:
        return None
    parent = directory(path.parent)
    need(path.name == IRIS_LEAF and parent != package.root and package.root not in parent.parents,
         "İris denemesi ayrık proje paketinin dışında sabit adlı GLB olmalı.")
    box, raw = fixed_file(parent / IRIS_LEAF, IRIS_BYTES, IRIS_MODEL_SHA)
    need(box["bayt"] == IRIS_BYTES, "Seçilen kesin iris denemesinin boyutu değişti.")
    return raw


def read_mouth_trial(path, package):
    if path is None:
        return None
    parent = directory(path.parent)
    need(path.name in MOUTH_PROFILES and parent != package.root and package.root not in parent.parents,
         "Dudak denemesi ayrık proje paketinin dışında sabit adlı GLB olmalı.")
    expected_size, expected_hash, _ = MOUTH_PROFILES[path.name]
    box, raw = fixed_file(parent / path.name, expected_size, expected_hash)
    need(box["bayt"] == expected_size, "Seçilen kesin dudak denemesinin boyutu değişti.")
    return raw


def read_hair_trial(path, package):
    if path is None:
        return None
    parent = directory(path.parent)
    need(path.name == HAIR_LEAF and parent != package.root and package.root not in parent.parents,
         "Saç çizgisi denemesi ayrık proje paketinin dışında sabit adlı PNG olmalı.")
    box, raw = fixed_file(parent / HAIR_LEAF, HAIR_BYTES, HAIR_SHA)
    need(box["bayt"] == HAIR_BYTES, "Seçilen kesin saç çizgisi denemesinin boyutu değişti.")
    return raw


def read_brow_trial(path, package):
    if path is None:
        return None
    parent = directory(path.parent)
    need(path.name == BROW_LEAF and parent != package.root and package.root not in parent.parents,
         "Kaş denemesi ayrık proje paketinin dışında sabit adlı GLB olmalı.")
    box, raw = fixed_file(parent / BROW_LEAF, BROW_BYTES, BROW_SHA)
    need(box["bayt"] == BROW_BYTES, "Seçilen kesin kaş denemesinin boyutu değişti.")
    return raw


def stage(package, path, iris_trial=None, mouth_trial=None, mouth_leaf=MOUTH_LEAF, hair_trial=None, brow_trial=None):
    # The approved directory is never a Godot project root here. Its inert
    # stub, glTF import settings, and files cannot point to a script.
    _, reviewer = fixed_file(REVIEWER, 72_000, REVIEWER_SHA)
    _, poses = fixed_file(POSE_MODULE, 24_000, POSE_SHA)
    _, closeup = fixed_file(CLOSEUP_MODULE, 32_000, CLOSEUP_SHA)
    _, optics = fixed_file(IRIS_MODULE, 18_000, IRIS_SHA)
    _, mouth_code = fixed_file(MOUTH_MODULE, 18_000, MOUTH_SHA)
    _, hair_code = fixed_file(HAIR_MODULE, 10_000, HAIR_MODULE_SHA)
    _, brow_code = fixed_file(BROW_MODULE, 15_000, BROW_MODULE_SHA)
    need(sum(trial is not None for trial in (iris_trial, mouth_trial, hair_trial, brow_trial)) <= 1,
         "İki deneme aynı yerel oturumda birleştirilemez.")
    # Keep the optional asset outside the approved inert package. Only the
    # already verified bytes are staged, never a path for Godot to resolve.
    extra = ()
    if iris_trial is not None:
        need(type(iris_trial) is bytes and len(iris_trial) == IRIS_BYTES and
             equal_hash(IRIS_MODEL_SHA, digest(iris_trial)),
             "Yalnız doğrulanan iris denemesi motor alanına alınabilir.")
        extra = ((IRIS_LEAF, iris_trial),)
    if mouth_trial is not None:
        need(mouth_leaf in MOUTH_PROFILES, "Dudak denemesinin sabit dosya adı gerekli.")
        expected_size, expected_hash, _ = MOUTH_PROFILES[mouth_leaf]
        need(type(mouth_trial) is bytes and len(mouth_trial) == expected_size and
             equal_hash(expected_hash, digest(mouth_trial)),
             "Yalnız doğrulanan dudak denemesi motor alanına alınabilir.")
        extra = ((mouth_leaf, mouth_trial),)
    if hair_trial is not None:
        need(type(hair_trial) is bytes and len(hair_trial) == HAIR_BYTES and equal_hash(HAIR_SHA, digest(hair_trial)),
             "Yalnız doğrulanan saç çizgisi denemesi motor alanına alınabilir.")
        extra = ((HAIR_LEAF, hair_trial),)
    if brow_trial is not None:
        need(type(brow_trial) is bytes and len(brow_trial) == BROW_BYTES and equal_hash(BROW_SHA, digest(brow_trial)),
             "Yalnız doğrulanan kaş denemesi motor alanına alınabilir.")
        extra = ((BROW_LEAF, brow_trial),)
    for key, raw in (
        (STUB, RUNTIME_PROJECT), (OVERLAY_LEAF, package.plan), (MODEL, package.glb), ("review.gd", reviewer), ("pose_memory.gd", poses),
        ("closeup_views.gd", closeup), ("iris_trial.gd", optics), ("mouth_trial.gd", mouth_code), ("hair_trial.gd", hair_code), ("brow_trial.gd", brow_code), *extra,
    ):
        with (path / key).open("xb") as stream:
            stream.write(raw)


def checked_engine(path, approved):
    stamp(approved)
    need(path.is_absolute() and MOTOR_NAME.fullmatch(path.name),
         "Godot motoru için açık, mutlak yerel çalıştırılabilir dosya yolunu seç.")
    root = directory(path.parent)
    exact = root / path.name
    before = identity(exact.lstat())
    observed, header, _ = open_regular(exact, MOTOR_BYTES)
    native = (b"\x7fELF", b"MZ", bytes.fromhex("cffaedfe"), bytes.fromhex("feedfacf"), bytes.fromhex("cafebabe"))
    need(header.startswith(native) and os.access(exact, os.X_OK) and equal_hash(approved, observed["sha256"])
         and identity(exact.lstat()) == before,
         "Godot ikilisi, biçimi veya kesin yerel motor izi eşleşmiyor.")
    return exact, before


def temporary_parent(source):
    def outside(candidate):
        path = candidate.resolve()
        need(source != path and source not in path.parents,
             "Motorun geçici klasörü onaylı ayrık paketin içine yerleştirilemez.")
        return path

    # tempfile.gettempdir() probes candidate folders by writing files. Reject
    # a misplaced user TEMP before anything can touch the chosen three leaves
    # or their directory. POSIX uses its standard temp area without probing.
    for key in ("TMPDIR", "TEMP", "TMP"):
        if os.environ.get(key):
            outside(Path(os.environ[key]))
    default = Path(os.environ.get("TEMP", "")) if os.name == "nt" else Path("/tmp")
    need(default.is_absolute(), "Ayrık inceleme için var olan bir yerel sistem geçici klasörü gerekli.")
    return directory(outside(default))


def run(package, engine, engine_pin, proof=False, iris_path=None, mouth_path=None, hair_path=None, brow_path=None):
    need(sum(path is not None for path in (iris_path, mouth_path, hair_path, brow_path)) <= 1,
         "İki deneme aynı yerel oturumda birleştirilemez.")
    executable, fingerprint = checked_engine(engine, engine_pin)
    iris_trial = read_trial(iris_path, package)
    mouth_trial = read_mouth_trial(mouth_path, package)
    hair_trial = read_hair_trial(hair_path, package)
    brow_trial = read_brow_trial(brow_path, package)
    parent = temporary_parent(package.root)
    with tempfile.TemporaryDirectory(prefix="aura-tek-derin-inceleme-", dir=parent) as work:
        root = Path(work)
        staged = root / "inceleme"
        staged.mkdir(mode=0o700)
        stage(package, staged, iris_trial, mouth_trial, mouth_path.name if mouth_trial is not None else MOUTH_LEAF, hair_trial, brow_trial)
        env = {key: os.environ[key] for key in DISPLAY_ENV if key in os.environ}
        for key in PROFILE_PATHS:
            own = root / key
            own.mkdir(mode=0o700)
            env[key] = str(own)
        argv = [str(executable), "--path", str(staged), "--script", "res://review.gd", "--audio-driver", "Dummy"]
        if proof:
            argv += ["--headless"]
        argv += ["--", package.plan_sha, "kanit" if proof else "incele"]
        if iris_trial is not None:
            argv += ["iris-denemesi"]
        if mouth_trial is not None:
            argv += [MOUTH_PROFILES[mouth_path.name][2]]
        if hair_trial is not None:
            argv += ["sac-denemesi"]
        if brow_trial is not None:
            argv += ["kas-denemesi"]
        need(identity(executable.lstat()) == fingerprint, "Sabit yerel motor çalıştırmadan önce değişti.")
        return subprocess.run(argv, stdin=subprocess.DEVNULL, env=env, timeout=100 if proof else None,
                              check=False).returncode


class PickTrialOnce(argparse.Action):
    def __call__(self, parser, namespace, values, option_string=None):
        if getattr(namespace, self.dest) is not None:
            parser.error("Bir oturum için yalnız tek deneme dosyası seç.")
        setattr(namespace, self.dest, values)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ayrik", required=True, type=Path, help="Hazırlanmış üç etkisiz yerel dosya.")
    parser.add_argument("--onay", required=True, help="İncelenen kesin planın SHA-256 izi.")
    parser.add_argument("--godot", required=True, type=Path, help="Açıkça seçilen kurulu Godot ikilisinin mutlak yolu.")
    parser.add_argument("--motor-onayi", required=True, help="Açıkça seçilen Godot ikilisinin SHA-256 izi.")
    parser.add_argument("--kanit", action="store_true", help="Yerel Godot denetiminde arayüz sinyallerini sınayıp çık.")
    trials = parser.add_mutually_exclusive_group()
    trials.add_argument("--optik-deneme", type=Path, help="İsteğe bağlı, ayrı ve kesin Derin iris denemesi. Özgün göz varsayılan kalır.")
    trials.add_argument("--dudak-deneme", type=Path, action=PickTrialOnce, help="İki sabit Derin dudak dosyasından birini seç; özgün ağız varsayılan kalır.")
    trials.add_argument("--sac-deneme", type=Path, action=PickTrialOnce, help="İsteğe bağlı, ayrı ve kesin Derin şakak PNG’si. Özgün saç varsayılan kalır.")
    trials.add_argument("--kas-deneme", type=Path, action=PickTrialOnce, help="İsteğe bağlı, ayrı ve kesin Derin kaş GLB’si. Özgün kaşlar varsayılan kalır.")
    args = parser.parse_args()
    try:
        result = run(verify(args.ayrik, args.onay), args.godot, args.motor_onayi, args.kanit, args.optik_deneme, args.dudak_deneme, args.sac_deneme, args.kas_deneme)
        if result:
            parser.exit(2, "Sabit yerel Godot incelemesi tamamlanmadı. Kaynak dosyalar değiştirilmedi.\n")
    except (OSError, ValueError, TypeError, KeyError, RecursionError, StoryExportError, subprocess.TimeoutExpired) as error:
        parser.exit(1, f"Yalıtılmış Godot portre incelemesi açılamadı: {error}\n")


if __name__ == "__main__":
    main()
