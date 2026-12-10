"""One real review entry point with adversarial and deterministic small frames."""
from __future__ import annotations

import hashlib
from pathlib import Path
import struct
import subprocess
import sys
import zlib

import pytest

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
sys.path.insert(0, str(SCRIPTS))
import story_actor_derin_tongue_attribution as tool
from story_actor_recipe_preflight import ACTOR, digest, encode

OLD, OFF, NEW = (36, 36, 36), (100, 100, 100), (66, 66, 66)
WIDTH, HEIGHT = 12, 8


def chunk(name, body):
    data = name + body
    return struct.pack(">I", len(body)) + data + struct.pack(">I", zlib.crc32(data))


def still(items=(), *, size=(WIDTH, HEIGHT), rgba=False, alpha=255, trailing=False):
    width, height = size
    items = dict(items)
    extra = (alpha,) if rgba else ()
    rows = (b"\x00" + bytes(channel for x in range(width)
                           for channel in (*items.get((x, y), OFF), *extra)) for y in range(height))
    raw = zlib.compress(b"".join(rows))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6 if rgba else 2, 0, 0, 0))
            + chunk(b"IDAT", raw + (b"ignored" if trailing else b"")) + chunk(b"IEND", b""))


def diagnostic(old, new, base=None):
    control = still() if base is None else base
    return tool.compare_four([old, control, new, control], width=WIDTH, height=HEIGHT)


def test_quadrants_are_disjoint_and_revealed_statistics_sample_control_not_tongue():
    highlights = (200, 190, 185)
    control = still({(1, 2): highlights, (5, 6): (160, 160, 160)})
    a = still({(1, 2): OLD, (5, 6): (160, 160, 160), (9, 2): OLD})
    b = still({(1, 2): highlights, (5, 6): NEW, (9, 2): NEW})
    row = diagnostic(a, b, control)
    assert row["once_dil_etkisi"]["piksel"] == row["sonra_dil_etkisi"]["piksel"] == 2
    assert row["iki_karede_de_dil_etkisi"]["cerceve"] == [9, 2, 10, 3]
    assert row["aciga_cikan_yuzey"] == {"piksel": 1, "cerceve": [1, 2, 2, 3], "parlak_piksel": 1,
                                       "min_rgb_parlakligi": 192, "max_rgb_parlakligi": 192,
                                       "yuzdelik95_rgb_parlakligi": 192}
    assert row["yeni_ortulen_yuzey"]["max_rgb_parlakligi"] == 160
    assert row["dile_baglanamayan_fark"]["piksel"] == 0


def test_one_code_values_still_break_exact_neutral_but_are_not_tongue_attribution():
    previous = still({(6, 2): (99, 100, 100)})
    candidate = still({(6, 2): (101, 100, 100)})
    result = diagnostic(previous, candidate)
    assert result["ham_rgb_farki"] == {"piksel": 1, "cerceve": [6, 2, 7, 3], "azami_kanal_farki": 2}
    assert result["once_dil_etkisi"]["cerceve"] is None
    assert result["dile_baglanamayan_fark"] == {"piksel": 1, "cerceve": [6, 2, 7, 3]}


def test_mixed_opaque_rgb_and_rgba_environment_only_difference():
    original = still({(5, 6): OLD})
    opaque = still(rgba=True)
    visible = still({(5, 6): NEW}, rgba=True)
    r = tool.compare_four([original, opaque, visible, still()], width=WIDTH, height=HEIGHT)
    assert r["iki_karede_de_dil_etkisi"]["piksel"] == 1
    assert r["aciga_cikan_yuzey"]["max_rgb_parlakligi"] is None


@pytest.mark.parametrize("reason,alt", [
    ("aynı boyutta", still(size=(12, 7))),
    ("Saydam", still(rgba=True, alpha=249)),
    ("gizliyken sahne", still({(1, 1): (0, 120, 0)})),
    ("boyut ve sonla", still(trailing=True)),
])
def test_unmatched_control_aborts_instead_of_claiming_effect(reason, alt):
    with pytest.raises(ValueError, match=reason):
        tool.compare_four([still(), still(), still(), alt], width=WIDTH, height=HEIGHT)


@pytest.fixture
def set_of_rendered_frames(tmp_path, monkeypatch):
    folder = tmp_path / "frames"
    folder.mkdir()
    manifest = {"surum": 1, "profil": tool.PROFILE, "karakter": ACTOR,
                "once_glb_sha256": tool.REFERENCE_GLB, "sonra_glb_sha256": "e" * 64, "kare_izleri": {}}
    img = still()
    for a in tool.ANGLES:
        for p in tool.POSES:
            loud = tool.key(a, p) == "quarter-speech"
            raw = (still({(2, 2): OLD,(3,3): OLD}) if loud else img, img,
                   still({(3,3): NEW}) if loud else img, img)
            pins = {s: digest(value) for s, value in zip(tool.STATES, raw, strict=True)}
            manifest["kare_izleri"][tool.key(a, p)] = pins
            for s, data in zip(tool.STATES, raw, strict=True):
                (folder / tool.frame_leaf(a,p,s)).write_bytes(data)
    def write():
        b = encode(manifest)
        (folder / tool.MANIFEST).write_bytes(b)
        return digest(b)
    native = tool.compare_four
    monkeypatch.setattr(tool, "compare_four", lambda r: native(r, width=WIDTH, height=HEIGHT))
    return folder, manifest, write


def test_selected_set_produces_deterministic_data_only_result(set_of_rendered_frames):
    directory, manifest, write = set_of_rendered_frames
    pin = write()
    before = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in directory.iterdir()}
    result = tool.diagnose(directory, pin)
    assert encode(result) == encode(tool.diagnose(directory, pin))
    assert result["inceleme_isaretleri"] == {"notr_tam_eslesme": True, "dil_disinda_rgb_farki_yok": True,
                                           "yeniden_goruntu_kontrolu_gerekli": True}
    assert result["kareler"]["quarter-speech"]["aciga_cikan_yuzey"]["piksel"] == 1
    assert result["beyan_edilen_glb_izleri"] == [tool.REFERENCE_GLB, manifest["sonra_glb_sha256"]]
    assert result["kamera_ve_model_dogrulanmadi"] and not result["gorsel_kalite_onayi"] and not result["yayin_yetkisi"]
    assert {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in directory.iterdir()} == before


def test_manifest_pins_require_both_models_explicitly_selected(set_of_rendered_frames):
    folder, m, write = set_of_rendered_frames
    m["once_glb_sha256"] = "d" * 64
    with pytest.raises(ValueError, match="sabit Derin"):
        tool.diagnose(folder, write())
    m["once_glb_sha256"] = tool.REFERENCE_GLB
    m["sonra_glb_sha256"] = tool.REFERENCE_GLB
    with pytest.raises(ValueError, match="ayrı bir iz"):
        tool.diagnose(folder, write())


def test_unexpected_content_and_stale_hash_yield_no_report(set_of_rendered_frames):
    directory, _, write = set_of_rendered_frames
    valid = write()
    other = directory / "notlar.txt"
    other.write_text("başka içerik")
    with pytest.raises(ValueError, match="yalnız sabit manifest"):
        tool.diagnose(directory, valid)
    other.unlink()
    with pytest.raises(ValueError, match="belgenin izi"):
        tool.diagnose(directory, "0" * 64)
    (directory / tool.frame_leaf("front", "open", "once-gizli")).write_bytes(still({(5, 1): OLD}))
    with pytest.raises(ValueError, match="karenin izi"):
        tool.diagnose(directory, valid)


def test_hardlink_rejected_and_size_limit_applies(set_of_rendered_frames, tmp_path):
    directory, _, write = set_of_rendered_frames
    valid = write()
    source = directory / tool.frame_leaf("front", "open", "once-gizli")
    clone = tmp_path / "clone"
    clone.hardlink_to(source)
    with pytest.raises(ValueError, match="tek bağlantılı"):
        tool.diagnose(directory, valid)


def test_uninformative_or_unselected_controls_refuse_to_produce_report(set_of_rendered_frames):
    directory, manifest, write = set_of_rendered_frames
    pins = manifest["kare_izleri"]["quarter-speech"]
    unnamed = tool.frame_leaf("quarter", "speech", "once-acik")
    (directory / unnamed).write_bytes(still())
    pins["once-acik"] = pins["once-gizli"]
    with pytest.raises(ValueError, match="bir açık pozda"):
        tool.diagnose(directory, write())


def test_entry_point_exit_does_not_create_outputs(set_of_rendered_frames):
    directory, _, write = set_of_rendered_frames
    write()
    before = sorted(e.name for e in directory.iterdir())
    proc = subprocess.run([sys.executable, "-B", str(SCRIPTS / "story_actor_derin_tongue_attribution.py"),
                           "--kareler", str(directory), "--liste-izi", "0" * 64],
                          text=True, capture_output=True, timeout=4)
    assert proc.returncode == 2 and not proc.stdout and "Derin tanısı üretilemedi" in proc.stderr
    assert sorted(e.name for e in directory.iterdir()) == before
