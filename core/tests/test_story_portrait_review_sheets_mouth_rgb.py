"""Unique bounded RGB measurements and fully source-replayed portrait evidence."""
from __future__ import annotations

from pathlib import Path
import math
import os
import subprocess
import sys

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import story_portrait_review_sheets as single
import story_portrait_review_sheets_mouth_rgb as report
import story_portrait_review_sheets_mouth_pixels as pixels
from story_portrait_review_sheets_png import read_rgb, write_rgb
from test_story_portrait_review_sheets import digest, local
from test_story_portrait_review_sheets_mouth import artifact, editions, input_args


def projection(view=0.):
    return {"matris_q": [1_000_000, 0, 0, 0,
                         0, round(math.sin(view) * 1_000_000), -1_000_000, 0,
                         0, round(math.cos(view) * 1_000_000), 0, 0,
                         0, 0, 0, 1_000_000]}


def test_projected_roi_is_outward_rounded_limited_stable_and_uses_landscape_scale():
    focal = {"hedef_um": [0, 0, 0], "olcek_um": 112_000,
             "kutular_um": [[[-30_000, -18_100, -11_000], [30_000, 0, 11_000]],
                            [[-21_000, 0, -9000], [25_000, 13_150, 8000]]]}
    area = pixels.focus(focal, projection())
    assert area == {"odak": [49, 61, 175, 111], "cevre_disi": [41, 53, 183, 119]}
    assert pixels.focus({**focal, "kutular_um": list(reversed(focal["kutular_um"]))}, projection()) == area
    angled = pixels.focus(focal, projection(.17))
    assert angled["odak"][1] <= area["odak"][1] and angled["odak"][3] >= area["odak"][3]
    assert pixels.count_box(area["cevre_disi"]) - pixels.count_box(area["odak"]) == 3072


@pytest.mark.parametrize("scale", [10_000, 5_000_000])
def test_projection_refuses_clipped_or_nonusefully_small_roi(scale):
    focal = {"hedef_um": [0, 0, 0], "olcek_um": scale,
             "kutular_um": [[[-30_000, -18_100, -11_000], [30_000, 0, 11_000]],
                            [[-21_000, 0, -9000], [25_000, 13_150, 8000]]]}
    with pytest.raises(ValueError, match="kesilmeden"):
        pixels.focus(focal, projection())


def test_each_rgb_metric_uses_display_codes_and_signed_baseline():
    assert pixels.pixel_codes((100, 25, 30), (90, 43, 41), (0, 0, 0), (0, 0, 0)) == (18, 18)
    assert pixels.pixel_codes((10, 70, 20), (9, 87, 11), (20, 50, 25), (19, 67, 16)) == (17, 0)
    assert pixels.pixel_codes((255, 0, 0), (0, 0, 255), (0, 0, 255), (255, 0, 0)) == (255, 510)
    assert pixels.pixel_codes((0, 0, 0), (10, 0, 0), (0, 0, 0), (19, 0, 0)) == (10, 9)


def test_histogram_uses_exclusive_zone_counts_and_inclusive_threshold():
    data = [0] * 19 + [7] * 2 + [8] * 3 + [55] * 15 + [127]
    assert pixels.summary(data) == {"piksel": 40, "esik_ustu": 19, "tepe": 127,
                                    "yuzdelik95": 55, "ortalama_q": 24750}
    assert [pixels.shade(n) for n in (0, 8, 20, 45, 90)] == list(pixels.SHADES)


def fixture_frames():
    def source(base, edited, color):
        result = []
        for y in range(pixels.H):
            row = bytearray()
            for x in range(pixels.W):
                row.extend(color if edited(x, y) else base)
            result.append(bytes(row))
        return write_rgb(result, pixels.W, pixels.H)

    area = {"odak": [20, 35, 75, 96], "cevre_disi": [12, 27, 83, 104]}
    neutral_only = lambda x, y: 25 <= x < 42 and 45 <= y < 54
    change = lambda x, y: 35 <= x < 53 and 50 <= y < 58  # 144 inside focus
    adverse = lambda x, y: 16 <= x < 19 and 57 <= y < 65  # 24 in ring
    old0 = source((53, 30, 103), neutral_only, (50, 40, 100))
    new0 = source((63, 45, 113), neutral_only, (60, 55, 110))
    old = source((53, 30, 103), lambda x, y: change(x, y) or adverse(x, y), (92, 12, 40))
    new = source((63, 45, 113), lambda x, y: change(x, y) or adverse(x, y), (102, 27, 80))
    return area, old0, new0, old, new


def test_replay_does_not_count_existing_tint_as_pose_change_and_atlas_markers_are_correct():
    area, first0, last0, first, last = fixture_frames()
    result, board = pixels.measure_frames(first0, last0, first, last, area)
    assert result["ham"]["odak"]["esik_ustu"] == 55 * 61
    assert result["notre_gore"]["odak"]["esik_ustu"] == 144
    assert result["notre_gore"]["cevre"]["esik_ustu"] == 24
    assert result["notre_gore"]["odak"]["tepe"] == 30
    rows = read_rgb(board, pixels.ATLAS_W, pixels.ATLAS_H)

    def pix(x, y):
        return tuple(rows[y][x * 3:x * 3 + 3])

    assert pix(20, 35) == pixels.FRAME
    assert pix(12, 27) == pixels.RIM
    assert pix(22, 38) == (53, 30, 103)
    assert pix(pixels.W + pixels.GAP + 22, 38) == (63, 45, 113)
    assert pix(0, pixels.H + pixels.GAP) == pixels.VOID
    assert pix(36, pixels.H + pixels.GAP + 51) == pixels.SHADES[2]
    assert pix(pixels.W + pixels.GAP + 36, pixels.H + pixels.GAP + 51) == pixels.SHADES[2]
    assert pix(pixels.W + pixels.GAP + 21, pixels.H + pixels.GAP + 42) == pixels.SHADES[0]


def test_constant_exposure_offset_cancels_even_with_an_actual_pose_shift_in_both_editions():
    area, old0, new0, old, _ = fixture_frames()
    src = read_rgb(old, pixels.W, pixels.H)
    future = [bytes(val + (10, 15, 10)[i % 3] for i, val in enumerate(row)) for row in src]
    new = write_rgb(future, pixels.W, pixels.H)
    result, _ = pixels.measure_frames(old0, new0, old, new, area)
    assert all(result["ham"][zone]["esik_ustu"] for zone in pixels.ZONES)
    assert all(result["notre_gore"][zone]["tepe"] == 0 for zone in pixels.ZONES)


@pytest.fixture
def rgb_args(artifact, input_args):
    package, approval = artifact
    return package, approval, *input_args


@pytest.fixture
def packet(rgb_args, tmp_path, monkeypatch):
    destination = tmp_path / "atlas"
    def forbidden(*_):
        pytest.fail("RGB only replay must never start Blender")
    monkeypatch.setattr(single, "blender_run", forbidden)
    approval = report.publish(*rgb_args, destination)
    assert approval == digest(destination / report.RECEIPT)
    return destination, approval


def test_moved_rgb_report_is_exact_replay_without_blender(packet, rgb_args, tmp_path):
    made, approval = packet
    moved = made.rename(tmp_path / "rapor-tasindi")
    record = report.verify(moved, approval, *rgb_args)
    assert record["agiz_sha256"] == rgb_args[1] and record["cift_sha256"] == rgb_args[3]
    assert [(x["kimlik"], x["ham"]["odak"]["tepe"]) for x in record["bicimler"]] == [
        ("dinlen", 0), ("a", 0), ("e", 0), ("m", 0)]
    assert "renk" in (moved / report.INDEX).read_text()
    assert len(list(moved.iterdir())) == 6


@pytest.mark.parametrize("damage", ["panels", "numeric", "region", "origin", "remote", "index", "unexpected", "symlink"])
def test_changed_rehashed_report_must_still_recompute_exact_originals(packet, rgb_args, tmp_path, damage):
    made, _ = packet
    path = made / report.RECEIPT
    doc = single.decode(path.read_bytes())
    original = doc["bicimler"][1]
    atlas = made / original["levha"]["dosya"]
    if damage == "panels":
        raw = atlas.read_bytes()
        atlas.write_bytes(raw[:-1] + bytes([raw[-1] ^ 1]))
        original["levha"]["sha256"] = digest(atlas)
    elif damage == "numeric":
        original["ham"]["odak"]["esik_ustu"] = 1
    elif damage == "region":
        doc["bolgeler"]["odak"][1] += 1
    elif damage == "origin":
        original["once_kare_sha256"] = "0" * 64
    elif damage == "remote":
        original["levha"]["dosya"] = "https://not-allowed.test/a.png"
    elif damage == "index":
        (made / report.INDEX).write_text("<script>not a local trusted page</script>")
    elif damage == "unexpected":
        (made / "unapproved.png").write_bytes(b"not allowed")
    else:
        moving = atlas.rename(tmp_path / "outside.png")
        atlas.symlink_to(moving)
    path.write_bytes(single.encode(doc))
    with pytest.raises(ValueError):
        report.verify(made, digest(path), *rgb_args)


@pytest.mark.parametrize("approval", ["mouth", "pair", "changed-pixel", "swapped-edition"])
def test_publish_refuses_any_unapproved_parent_mouth_or_pair(rgb_args, tmp_path, approval):
    args = list(rgb_args)
    if approval == "mouth":
        args[1] = "d" * 64
    elif approval == "pair":
        args[3] = "e" * 64
    elif approval == "swapped-edition":
        args[4], args[5] = args[5], args[4]
    else:
        page = args[0] / "once-a.png"
        page.write_bytes((args[0] / "once-e.png").read_bytes())
    dest = tmp_path / "not-delivered"
    with pytest.raises(ValueError):
        report.publish(*args, dest)
    assert not dest.exists()


@pytest.mark.parametrize("parent", [0, 2, 4, 5])
def test_no_nested_output_inside_original_mouth_pair_or_asset_path(rgb_args, parent):
    dest = rgb_args[parent] / "not-allowed"
    with pytest.raises(ValueError, match="dışında"):
        report.publish(*rgb_args, dest)
    assert not dest.exists()


def test_explicit_real_blender_packets_through_replay_cli(tmp_path):
    raw = os.environ.get("AURA_PORTRE_RGB_BENCH_ROOT")
    if not raw:
        pytest.skip("Set AURA_PORTRE_RGB_BENCH_ROOT to the separately produced real Blender fixture root.")
    fixtures = Path(__file__).with_name("fixtures")
    story = fixtures / "son-seferin-isigi.json"
    root = Path(raw)
    for label in ("pigment", "sculpt"):
        p, m = root / f"{label}-pair", root / f"{label}-mouth"
        signed = ("--cift", p, "--cift-onayi", digest(p / report.pair.PAIR_RECEIPT),
                  "--agiz", m, "--agiz-onayi", digest(m / report.mouth.RECEIPT),
                  "--once-paket", root / "stock", "--sonra-paket", root / label, "--oyku", story)
        main = [sys.executable, single.__file__]
        deliver = tmp_path / f"{label}-rgb"
        subprocess.run([*main, "agiz-goruntu-uret", *signed, "--cikti", deliver], check=True, timeout=30)
        moved = deliver.rename(tmp_path / f"{label}-moved")
        approved = digest(moved / report.RECEIPT)
        subprocess.run([*main, "agiz-goruntu-dogrula", *signed, "--inceleme", moved, "--rapor-onayi", approved],
                       check=True, timeout=30)
        observed = single.decode((moved / report.RECEIPT).read_bytes())
        values = {row["kimlik"]: row["notre_gore"] for row in observed["bicimler"]}
        assert all(values["dinlen"][zone]["tepe"] == 0 for zone in pixels.ZONES)
        if label == "sculpt":
            assert values["e"]["odak"]["esik_ustu"] > 1000
            assert values["e"]["cevre"]["esik_ustu"] < 15
        else:
            assert max(values[kin]["odak"]["esik_ustu"] for kin in ("a", "e", "m")) < 40
