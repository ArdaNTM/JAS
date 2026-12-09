"""Focus-only raster handoffs do not grant, imply or leak full source access."""
from __future__ import annotations

from pathlib import Path
import os
import subprocess
import sys

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import story_portrait_review_sheets as single
import story_portrait_review_sheets_mouth_excerpt as report
import story_portrait_review_sheets_mouth_excerpt_pixels as pixels
from story_portrait_review_sheets_png import chunk, read_rgb, write_rgb
from test_story_portrait_review_sheets import digest, local
from test_story_portrait_review_sheets_mouth import artifact, editions, input_args
from test_story_portrait_review_sheets_mouth_rgb import packet as rgb_packet, rgb_args

BOX = [41, 52, 141, 118]
REGION_INCLUDES = (70, 76)
OUTSIDE_DISCARD = (160, 76)


def test_crop_keeps_exact_pixel_codes_but_not_marked_private_surroundings():
    w, h = pixels.W, pixels.H
    base = bytearray((23, 45, 70) * w)
    rows = [bytes(base) for _ in range(h)]
    row = bytearray(rows[76])
    row[70 * 3:70 * 3 + 3] = bytes([119, 3, 112])
    row[160 * 3:160 * 3 + 3] = bytes([99, 222, 61])
    rows[76] = bytes(row)
    width, height = pixels.region(BOX)
    raw = pixels.crop(write_rgb(rows, w, h), BOX)
    decoded = read_rgb(raw, width, height)
    assert (width, height) == (100, 66)
    assert bytes([99, 222, 61]) not in b"".join(decoded)
    x, y = REGION_INCLUDES
    start = (x - BOX[0]) * 3
    assert tuple(decoded[y - BOX[1]][start:start + 3]) == (119, 3, 112)
    assert OUTSIDE_DISCARD[0] >= BOX[2]


@pytest.mark.parametrize("bad", [
    [], [40, 50, 60], [True, 52, 141, 118], [0, 0, 224, 172], [41, 52, 41, 118],
    [41, 52, 141, 189], [41, 52, 47, 118], [41, 58, 90, 62], "41,52,141,118",
])
def test_region_fails_closed_outside_fixed_native_bounds(bad):
    with pytest.raises(ValueError):
        pixels.region(bad)


def sample(box, values):
    w, h = pixels.region(box)
    return {name: pixels.stable_png([bytes(rgb) * w] * h, w, h)
            for name, rgb in zip(pixels.SHOTS, values, strict=True)}


def test_point_returns_accurate_zero_based_source_position_and_baseline_delta():
    source = sample(BOX, [(20, 85, 200), (35, 91, 135), (55, 73, 101), (83, 87, 130)])
    details = pixels.point(source, BOX, 15, 20)
    assert details == {"kesit_xy": [15, 20], "kare_xy": [56, 72],
                       "rgb": {"once-notr": [20, 85, 200], "sonra-notr": [35, 91, 135],
                               "once-bicim": [55, 73, 101], "sonra-bicim": [83, 87, 130]},
                       "ham": 29, "notre_gore": 94}
    stats, maps = pixels.replay(source, BOX)
    assert stats["ham"]["tepe"] == 29 and stats["notre-gore"]["tepe"] == 94
    assert all(stats[k]["esik_ustu"] == 6600 for k in pixels.MAPS)
    assert all(len(maps[k]) > 50 for k in pixels.MAPS)
    for x, y in ((-1, 0), (0, 66), (100, 1), (1024, 1024), (True, 0)):
        with pytest.raises(ValueError, match="piksel"):
            pixels.point(source, BOX, x, y)


@pytest.fixture
def share(rgb_packet, rgb_args, tmp_path):
    source, approval = rgb_packet
    path = tmp_path / "recipient"
    exact = report.publish(source, approval, rgb_args, "e", path)
    assert digest(path / report.RECEIPT) == exact
    return path, exact


def test_recipient_does_not_need_any_parent_files_or_native_blender(share, rgb_packet, rgb_args, tmp_path, monkeypatch):
    folder, exact = share
    proof, signed = rgb_packet
    recipient = folder.rename(tmp_path / "moved")
    body, media = report.verified(recipient, exact)
    assert report.source_match(recipient, exact, proof, signed, rgb_args) == body
    assert body["bicim"] == "e" and body["kaynak"]["rgb_sha256"] == signed
    assert len(list(recipient.iterdir())) == 8 and len(media) == 6
    assert all(p.suffix in (".png", ".html", ".json") for p in recipient.iterdir())
    w, h = pixels.region(body["odak"])
    assert all(len(read_rgb(image, w, h)) == h for image in media.values())
    private = rgb_args[-1]
    private.rename(tmp_path / "not-accessible.json")
    monkeypatch.setattr(single, "blender_run", lambda *_: pytest.fail("recipient started renderer"))
    assert report.verified(recipient, exact)[0] == body
    with pytest.raises((ValueError, OSError)):
        report.source_match(recipient, exact, proof, signed, rgb_args)


@pytest.mark.parametrize("mutation", ["outside", "metric", "gain", "label", "origins", "mime", "symlink", "frame-sha"])
def test_even_rehashed_unexpected_transport_content_fails(share, tmp_path, mutation):
    target, _ = share
    raw = target / report.RECEIPT
    doc = single.decode(raw.read_bytes())
    original = target / "once-bicim.png"
    if mutation == "outside":
        (target / "unapproved.blend").write_bytes(b"not allowed")
    elif mutation == "metric":
        doc["olcumler"]["ham"]["tepe"] = 173
    elif mutation == "gain":
        image = target / "ham.png"
        bytes_before = image.read_bytes()
        image.write_bytes(bytes_before[:-1] + bytes([bytes_before[-1] ^ 1]))
        doc["dosyalar"]["ham"]["sha256"] = digest(image)
    elif mutation == "label":
        doc["bicim"] = "örnek olmayan"
    elif mutation == "origins":
        doc["kaynak"]["agiz_sha256"] = doc["kaynak"]["rgb_sha256"]
    elif mutation == "mime":
        original_png = original.read_bytes()
        inject = chunk(b"tEXt", b"hidden\x00metadata")
        original.write_bytes(original_png[:33] + inject + original_png[33:])
        doc["dosyalar"]["once-bicim"] = report.asset("once-bicim.png", original.read_bytes())
    elif mutation == "frame-sha":
        doc["kare_izleri"]["sonra-bicim"] = "bad-sha"
    else:
        moved = original.rename(tmp_path / "outside.png")
        original.symlink_to(moved)
    raw.write_bytes(single.encode(doc))
    with pytest.raises(ValueError):
        report.verified(target, digest(raw))


def test_recipient_can_verify_consistent_own_bytes_but_not_see_forged_source_as_genuine(share, rgb_packet, rgb_args):
    folder, exact = share
    proof, signed = rgb_packet
    value, _ = report.verified(folder, exact)
    four = sample(value["odak"], [(5, 5, 5), (10, 10, 10), (40, 40, 40), (45, 45, 45)])
    counts, heat = pixels.replay(four, value["odak"])
    images = {**four, **heat}
    fake = report.content(value["karakter"], value["bicim"], value["kaynak"], value["odak"],
                          value["kare_izleri"], images, counts)
    for key, raw in images.items():
        (folder / report.filename(key)).write_bytes(raw)
    (folder / report.INDEX).write_bytes(report.render(fake))
    raw = folder / report.RECEIPT
    raw.write_bytes(single.encode(fake))
    assert report.verified(folder, digest(raw))[0] == fake
    with pytest.raises(ValueError, match="tam onaylı Blender"):
        report.source_match(folder, digest(raw), proof, signed, rgb_args)


@pytest.mark.parametrize("target", [0, 2, 4, 5, "rgb"])
def test_delivery_cannot_write_into_authoring_or_a_parent_archive(rgb_packet, rgb_args, target):
    folder, signed = rgb_packet
    out = (folder if target == "rgb" else rgb_args[target]) / "not-written"
    with pytest.raises(ValueError, match="dışında"):
        report.publish(folder, signed, rgb_args, "a", out)
    assert not out.exists()


def test_explicit_real_blender_packets_through_four_cli_actions(tmp_path):
    raw = os.environ.get("AURA_PORTRE_EXCERPT_BENCH_ROOT")
    if not raw:
        pytest.skip("Set AURA_PORTRE_EXCERPT_BENCH_ROOT to real separately produced scored fixture root.")
    story = Path(__file__).with_name("fixtures") / "son-seferin-isigi.json"
    root = Path(raw)
    for label in ("pigment", "sculpt"):
        p, m, r = (root / f"{label}-{kind}" for kind in ("pair", "mouth", "rgb"))
        signed = ("--cift", p, "--cift-onayi", digest(p / report.rgb.pair.PAIR_RECEIPT),
                  "--agiz", m, "--agiz-onayi", digest(m / report.rgb.mouth.RECEIPT),
                  "--rgb", r, "--rgb-onayi", digest(r / report.rgb.RECEIPT),
                  "--once-paket", root / "stock", "--sonra-paket", root / label, "--oyku", story)
        main = [sys.executable, single.__file__]
        deliver = tmp_path / f"{label}-excerpt"
        subprocess.run([*main, "agiz-kesit-uret", *signed, "--bicim", "e", "--cikti", deliver], check=True, timeout=60)
        moved = deliver.rename(tmp_path / f"{label}-moved")
        approved = ("--kesit", moved, "--kesit-onayi", digest(moved / report.RECEIPT))
        subprocess.run([*main, "agiz-kesit-kaynak", *signed, *approved], check=True, timeout=60)
        receiver = subprocess.run([*main, "agiz-kesit-dogrula", *approved], check=True, timeout=20, capture_output=True)
        assert "bu denetimde karşılaştırılmadı" in receiver.stdout.decode()
        picked = subprocess.run([*main, "agiz-kesit-konum", *approved, "--x", "75", "--y", "25"],
                                check=True, timeout=20, capture_output=True)
        detail = single.decode(picked.stdout)
        observed = single.decode((moved / report.RECEIPT).read_bytes())
        assert detail["kare_xy"] == [observed["odak"][0] + 75, observed["odak"][1] + 25]
        assert observed["genislik"] < 160 and observed["yukseklik"] < 85
        assert observed["olcumler"]["notre-gore"]["esik_ustu"] > 1000 if label == "sculpt" else             observed["olcumler"]["notre-gore"]["esik_ustu"] < 40


def test_neutral_state_cannot_attach_distinct_content_labeled_as_same_capture(tmp_path):
    four = sample(BOX, [(19, 40, 61), (42, 63, 84), (20, 42, 64), (43, 65, 87)])
    stats, heat = pixels.replay(four, BOX)
    images = {**four, **heat}
    roots = dict(zip(report.ORIGINS, ("1" * 64, "2" * 64, "3" * 64), strict=True))
    traces = {key: ("4" if key.startswith("once") else "5") * 64 for key in pixels.SHOTS}
    fake = report.content("ipek", "dinlen", roots, BOX, traces, images, stats)
    archive = tmp_path / "neutral"
    archive.mkdir()
    for key, raw in images.items():
        (archive / report.filename(key)).write_bytes(raw)
    (archive / report.INDEX).write_bytes(report.render(fake))
    receipt = archive / report.RECEIPT
    receipt.write_bytes(single.encode(fake))
    with pytest.raises(ValueError, match="Nötr kesitin"):
        report.verified(archive, digest(receipt))

def test_canonical_png_is_encoder_independent_across_fixed_stored_block_boundary(monkeypatch):
    width, height = 208, 156
    row = bytes(range(208)) * 3
    rows = [row] * height
    def forbidden(*_):
        pytest.fail("portable crop used host compression encoder")
    monkeypatch.setattr(pixels.zlib, "compress", forbidden)
    monkeypatch.setattr(pixels.zlib, "compressobj", forbidden)
    canonical = pixels.stable_png(rows, width, height)
    assert read_rgb(canonical, width, height) == rows
    assert len(canonical) == 97573
    assert canonical[41:43] == bytes([120, 1])
    assert canonical[43:48] == bytes([0, 255, 255, 0, 0])
