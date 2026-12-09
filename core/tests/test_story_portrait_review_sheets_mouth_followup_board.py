"""Exact sampled 12× B-C evidence, signed distance codes, and portable replay."""
from __future__ import annotations

from pathlib import Path
import os
import subprocess
import sys

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import story_portrait_review_sheets as single
import story_portrait_review_sheets_mouth_followup_board as report
import story_portrait_review_sheets_mouth_followup_board_pixels as pixels
from story_portrait_review_sheets_png import read_rgb
from test_story_portrait_review_sheets import digest
from test_story_portrait_review_sheets_mouth_followup import (
    ANCHOR, ANCHOR_NEUTRAL, C_NEUTRAL, C_STOCK, E_NEUTRAL, E_STOCK, chain, handoff, pix,
)


def test_zoom_repeats_each_exact_source_color_144_times_without_interpolation():
    tile = [(x, y, (x * 3 + y * 5) % 255) for y in range(9) for x in range(9)]
    result = pixels.stretch(tile)
    assert len(result) == 108
    for y in range(9):
        for x in range(9):
            c = bytes(tile[y * 9 + x])
            start = x * pixels.ZOOM * 3
            for line in result[y * pixels.ZOOM:(y + 1) * pixels.ZOOM]:
                assert line[start:start + pixels.ZOOM * 3] == c * pixels.ZOOM
    assert len(set(result)) == 9  # no interpolation creates a tenth color row


def test_exact_board_panel_positions_colors_and_signed_input_little_endian():
    first = pix([ANCHOR_NEUTRAL, E_NEUTRAL, ANCHOR, E_STOCK])
    after = pix([ANCHOR_NEUTRAL, C_NEUTRAL, ANCHOR, C_STOCK])
    image, raw = pixels.build(first, after)
    assert len(raw) == 648
    assert pixels.decode(raw) == [(80, 78, -71, -69)] * 81
    assert raw[:8] == b"\x50\x00\x4e\x00\xb9\xff\xbb\xff"
    visual = read_rgb(image, pixels.WIDTH, pixels.HEIGHT)
    def at(x, y):
        return tuple(visual[y][x * 3:x * 3 + 3])
    pitch = 108 + 8
    for x, y, chosen in ((0, 0, E_STOCK), (pitch, 0, C_STOCK),
                          (0, pitch, pixels.shade(80)), (pitch, pitch, pixels.shade(78)),
                          (0, 2 * pitch, pixels.signed_shade(-71)),
                          (pitch, 2 * pitch, pixels.signed_shade(-69))):
        assert at(x, y) == chosen and at(x + 107, y + 107) == chosen
    assert bytes(at(109, 20)) == pixels.VOID
    assert bytes(at(20, 109)) == pixels.VOID
    assert pixels.signed_shade(-2) == pixels.signed_shade(2) == pixels.NEUTRAL
    assert pixels.signed_shade(-3) == pixels.TOWARD[0] and pixels.signed_shade(3) == pixels.AWAY[0]
    assert pixels.signed_shade(-510) == pixels.TOWARD[-1] and pixels.signed_shade(510) == pixels.AWAY[-1]


@pytest.mark.parametrize("bad", [(-1, 0, 0, 0), (256, 0, 0, 0), (1, 511, 0, 0),
                                 (1, 1, -256, 0), (1, 1, 0, -511), (1, 1, True, 0)])
def test_wrong_code_fails_closed_even_when_packable_as_i16(bad):
    with pytest.raises(ValueError, match="aralığın"):
        pixels.encode([bad] * 81)
    with pytest.raises(ValueError, match="sabit 648"):
        pixels.decode(bytes(647))


def test_changed_exact_before_pixel_blocks_visuals_even_if_two_cards_parse():
    a = pix([ANCHOR_NEUTRAL, E_NEUTRAL, ANCHOR, E_STOCK])
    b = pix([ANCHOR_NEUTRAL, C_NEUTRAL, (31, 78, 162), C_STOCK])
    with pytest.raises(ValueError, match="başlangıç pikselleri"):
        pixels.build(a, b)


@pytest.fixture
def artifact(chain, handoff, tmp_path, monkeypatch):
    parent, approval = handoff
    dest = tmp_path / "boards"
    monkeypatch.setattr(single, "blender_run", lambda *_: pytest.fail("Renderer started by pure portable report."))
    approved = report.publish(parent, approval, *chain, dest)
    return dest, approved


def test_archive_relocation_reconstructs_entire_visual_and_each_precise_sample(artifact, handoff, chain, tmp_path):
    root, approval = artifact
    folder = root.rename(tmp_path / "moved")
    result = report.verify(folder, approval, *handoff, *chain)
    assert result["buyutme"] == 12 and result["ayirici"] == 8
    assert len(list(folder.iterdir())) == 6 and len(result["isaretler"]) == 2
    assert result["izlem_sha256"] == handoff[1]
    near = report.pixel(folder, result, 2, 0, 8)
    base = result["isaretler"][1]["kare_xy"]
    assert near == {"isaret": 2, "ornek_xy": [0, 8], "kare_xy": [base[0] - 4, base[1] + 4],
                    "ham": 80, "notre_gore": 78, "ham_yon": -71, "notre_gore_yon": -69}
    for xyz in [(0, 4, 4), (3, 4, 4), (1, -1, 4), (1, 4, 9), (True, 4, 4)]:
        with pytest.raises(ValueError, match="9×9"):
            report.pixel(folder, result, *xyz)


@pytest.mark.parametrize("tamper", ["off-center-code", "image-pixel", "manifest-center", "source-origin",
                                    "index", "foreign", "symlink", "hash", "swapped"])
def test_verify_rejects_rehashed_wrong_pictures_numerics_and_transport_injection(artifact, handoff, chain,
                                                                                 tmp_path, tamper):
    folder, approve = artifact
    path = folder / report.RECEIPT
    doc = single.decode(path.read_bytes())
    first = doc["isaretler"][0]
    code_file = folder / first["kodlar"]["dosya"]
    image = folder / first["levha"]["dosya"]
    if tamper == "off-center-code":
        raw = code_file.read_bytes()
        code_file.write_bytes(bytes([raw[0] ^ 1]) + raw[1:])
        first["kodlar"]["sha256"] = digest(code_file)
    elif tamper == "image-pixel":
        raw = image.read_bytes()
        image.write_bytes(raw[:-1] + bytes([raw[-1] ^ 1]))
        first["levha"]["sha256"] = digest(image)
    elif tamper == "manifest-center":
        first["merkez"]["ham"] += 1
    elif tamper == "source-origin":
        first["yeni_levha_sha256"] = "9" * 64
    elif tamper == "index":
        (folder / report.INDEX).write_text("<script>bad</script>")
    elif tamper == "foreign":
        (folder / "extra-camera.png").write_bytes(b"bad")
    elif tamper == "symlink":
        bare = image.rename(tmp_path / "elsewhere.png")
        image.symlink_to(bare)
    elif tamper == "swapped":
        chain = tuple(reversed(chain))
    path.write_bytes(single.encode(doc))
    with pytest.raises(ValueError):
        report.verify(folder, "0" * 64 if tamper == "hash" else digest(path), *handoff, *chain)


@pytest.mark.parametrize("wrong", ["parent", "docket", "root-hash", "truth-changed"])
def test_no_delivery_is_published_without_exact_preapproved_parent_archives(handoff, chain, tmp_path, wrong):
    parent, approval = handoff
    destination = tmp_path / "blocked"
    if wrong == "parent":
        destination = parent / "blocked"
    elif wrong == "docket":
        destination = chain[1].dossier / "blocked"
    elif wrong == "root-hash":
        approval = digest(parent / report.follow.INDEX)
    else:
        source = parent / report.follow.RECEIPT
        changed = single.decode(source.read_bytes())
        changed["onceki"]["rgb_sha256"] = "3" * 64
        source.write_bytes(single.encode(changed))
        approval = digest(source)
    with pytest.raises(ValueError):
        report.publish(parent, approval, *chain, destination)
    assert not destination.exists()


def test_actual_two_native_blender_revision_dossiers_through_board_cli(tmp_path):
    value = os.environ.get("AURA_PORTRE_IZLEM_LEVHA_BENCH_ROOT")
    if not value:
        pytest.skip("Set AURA_PORTRE_IZLEM_LEVHA_BENCH_ROOT to real separately produced owner-approved Blender fixtures.")
    root = Path(value)
    keys = ("lip-color", "pigment")
    parents = []
    for side, key in zip(("onceki", "yeni"), keys, strict=True):
        folder = root / f"{key}-marks"
        parents.extend((f"--{side}-isaretler", folder, f"--{side}-onayi", digest(folder / report.marks.RECEIPT),
                        f"--{side}-rgb-makbuzu", root / f"{key}-rgb" / report.follow.rgb.RECEIPT))
    parent = root / "izlem"
    parents.extend(("--izlem", parent, "--izlem-onayi", digest(parent / report.follow.RECEIPT)))
    app = (sys.executable, single.__file__)
    output = tmp_path / "native-board"
    subprocess.run([*app, "agiz-izlem-levha-uret", *parents, "--cikti", output], check=True, timeout=30)
    moved = output.rename(tmp_path / "moved-board")
    value = moved / report.RECEIPT
    approved = ("--levhalar", moved, "--levha-onayi", digest(value))
    subprocess.run([*app, "agiz-izlem-levha-dogrula", *parents, *approved], check=True, timeout=30)
    point = subprocess.run([*app, "agiz-izlem-levha-nokta", *parents, *approved, "--isaret", "1",
                            "--x", "4", "--y", "4"], check=True, capture_output=True, timeout=30)
    measured = single.decode(point.stdout)
    assert measured["kare_xy"] == [68, 87]
    assert measured["ham"] > 100 and measured["notre_gore_yon"] < -100
    src = single.decode(value.read_bytes())
    assert len(src["isaretler"]) == 2
    atlas = read_rgb((moved / src["isaretler"][0]["levha"]["dosya"]).read_bytes(), pixels.WIDTH, pixels.HEIGHT)
    assert len(atlas) == pixels.HEIGHT


def test_integrated_atlas_must_agree_with_parent_counts_even_away_from_center(handoff, chain, monkeypatch):
    known, inputs = report.origins(*handoff, *chain)
    original = report.build
    def changed(*chosen):
        image, native = original(*chosen)
        altered = pixels.decode(native)
        raw, relative, raw_y, relative_y = altered[-1]
        altered[-1] = (raw ^ 3, relative, raw_y, relative_y)
        return image, pixels.encode(altered)
    monkeypatch.setattr(report, "build", changed)
    with pytest.raises(ValueError, match="tüm 81 noktasının"):
        list(report.build_cards(known, inputs))
