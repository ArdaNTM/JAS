"""Small annotated image regions, exact owner's choices and independent offline recount."""
from __future__ import annotations

from pathlib import Path
import os
import subprocess
import sys

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import story_portrait_review_sheets as single
import story_portrait_review_sheets_mouth_marks as report
import story_portrait_review_sheets_mouth_marks_pixels as pixels
from story_portrait_review_sheets_mouth_excerpt_pixels import SHOTS, stable_png
from story_portrait_review_sheets_png import chunk, read_rgb, write_rgb
from test_story_portrait_review_sheets import digest, local
from test_story_portrait_review_sheets_mouth import artifact, editions, input_args
from test_story_portrait_review_sheets_mouth_rgb import packet as rgb_packet, rgb_args

BOX = [41, 52, 141, 118]
RECT = (100, 66)
SELECTED = [
    {"bicim": "a", "konu": "kenar", "konum": [37, 32]},
    {"bicim": "e", "konu": "malzeme", "konum": [25, 33]},
    {"bicim": "m", "konu": "kapanis", "konum": [67, 31]},
    {"bicim": "dinlen", "konu": "golge", "konum": [74, 45]},
]


def source(values):
    return {key: [bytes(rgb) * pixels.TILE] * pixels.TILE
            for key, rgb in zip(SHOTS, values, strict=True)}


def selection(proof="a" * 64, marks=None, who="ipek"):
    return {"surum": 1, "karakter": who, "rgb_sha256": proof, "isaretler": list(
        SELECTED if marks is None else marks)}


def test_point_is_zero_based_and_nine_by_nine_always_inside_calibrated_focus():
    assert pixels.valid_point([4, 4], BOX) == [45, 56]
    assert pixels.valid_point([95, 61], BOX) == [136, 113]
    for wrong in ([3, 5], [4, 3], [96, 61], [95, 62], [1, True], [6.0, 9.0]):
        with pytest.raises(ValueError, match="dokuz piksellik"):
            pixels.valid_point(wrong, BOX)


def test_clip_exports_exact_nine_by_nine_pixels_and_nothing_in_distant_frame():
    w, h = pixels.W, pixels.H
    rows = [bytearray((19, 9, 3) * w) for _ in range(h)]
    row = rows[70]
    row[69 * 3:69 * 3 + 3] = bytes((12, 72, 81))  # exact center
    row[65 * 3:65 * 3 + 3] = bytes((25, 58, 95))  # accepted edge of selected area
    row[74 * 3:74 * 3 + 3] = bytes((174, 5, 28))  # personal region sentinel excluded
    row[67 * 3:67 * 3 + 3] = bytes((22, 61, 93))
    full = write_rgb([bytes(a) for a in rows], w, h)
    observed = pixels.clip_window(full, [69, 70])
    assert len(observed) == 9 and all(len(line) == 27 for line in observed)
    assert observed[4][:3] == bytes((25, 58, 95))
    assert observed[4][12:15] == bytes((12, 72, 81))
    assert bytes((174, 5, 28)) not in b"".join(observed)
    assert observed[4][6:9] == bytes((22, 61, 93))


def test_closed_board_and_center_counts_reject_gutter_metadata_channels():
    tiles = source([(0, 19, 30), (100, 6, 8), (250, 90, 90), (50, 90, 70)])
    binary = pixels.build_board(tiles)
    assert len(binary) == 1288
    assert pixels.read_board(binary) == tiles
    center, around = pixels.measurements(tiles)
    assert center["ham"] == 200 and center["notre_gore"] == 300
    assert around["ham"] == {"piksel": 81, "esik_ustu": 81, "tepe": 200,
                             "yuzdelik95": 200, "ortalama_q": 200000}
    assert around["notre_gore"]["tepe"] == 300
    board = read_rgb(binary, 20, 20)
    board[10] = b"hidden" + board[10][6:]
    for injected in (binary[:33] + chunk(b"tEXt", b"private\x00metadata") + binary[33:],
                     stable_png(board, 20, 20)):
        with pytest.raises(ValueError, match="kanonik RGB"):
            pixels.read_board(injected)


@pytest.mark.parametrize(("alter", "message"), [
    (lambda x: x.update(surum=True), "altı ağız işareti"),
    (lambda x: x.update(rgb_sha256="outside"), "altı ağız işareti"),
    (lambda x: x.update(note="not an authority"), "tanınmayan alan"),
    (lambda x: x.update(isaretler=[]), "altı ağız işareti"),
    (lambda x: x.update(isaretler=x["isaretler"] * 2), "altı ağız işareti"),
    (lambda x: x["isaretler"].append(x["isaretler"][0]), "yinelenemez"),
    (lambda x: x["isaretler"][0].update(konu="read other files"), "sabit ağız biçimi"),
    (lambda x: x["isaretler"][0].update(konu=["kenar"]), "sabit ağız biçimi"),
    (lambda x: x["isaretler"][0].update(bicim="other"), "sabit ağız biçimi"),
    (lambda x: x["isaretler"][0].update(konum=[30, True]), "piksel koordinatı"),
    (lambda x: x["isaretler"][0].update(konum=[30, -1]), "piksel koordinatı"),
    (lambda x: x["isaretler"][0].update(path="../arbitrary"), "tanınmayan alan"),
])
def test_selection_cannot_choose_arbitrary_files_labels_or_unbounded_points(alter, message):
    chosen = single.decode(single.encode(selection()))
    alter(chosen)
    with pytest.raises(ValueError, match=message):
        report.parse_selection(chosen)


def test_identical_ordered_choice_recovers_canonical_model_but_requires_exact_raw_file_approval(tmp_path):
    a = selection()
    b = dict(reversed(list(a.items())))
    b["isaretler"] = [dict(reversed(list(row.items()))) for row in a["isaretler"]]
    pa, pb = tmp_path / "source-a.json", tmp_path / "source-b.json"
    pa.write_bytes(single.encode(a))
    pb.write_bytes(single.encode(b))
    assert digest(pa) != digest(pb)
    assert report.read_selection(pa, digest(pa)) == report.read_selection(pb, digest(pb))
    assert single.encode(report.read_selection(pa, digest(pa))) == single.encode(report.read_selection(pb, digest(pb)))
    with pytest.raises(ValueError, match="tam dosya izi"):
        report.read_selection(pb, digest(pa))


@pytest.fixture
def request_file(rgb_packet, tmp_path):
    _, parent_hash = rgb_packet
    path = tmp_path / "owner-approved-choice.json"
    path.write_bytes(single.encode(selection(parent_hash, who="duru")))
    return path, digest(path)


@pytest.fixture
def docket(rgb_packet, rgb_args, request_file, tmp_path, monkeypatch):
    folder, approval = rgb_packet
    selected, selected_approval = request_file
    output = tmp_path / "reviewer"
    monkeypatch.setattr(single, "blender_run", lambda *_: pytest.fail("renderer started"))
    result = report.publish(folder, approval, rgb_args, selected, selected_approval, output)
    return output, result


def test_several_poses_actual_receipt_can_be_read_without_native_sources(docket, rgb_packet, rgb_args,
                                                                      request_file, tmp_path):
    folder, approval = docket
    parent, parent_approval = rgb_packet
    choice, choice_approval = request_file
    moved = folder.rename(tmp_path / "relocated")
    verified, _ = report.verified(moved, approval)
    assert report.source_match(moved, approval, parent, parent_approval, rgb_args, choice, choice_approval) == verified
    assert [row["bicim"] for row in verified["isaretler"]] == ["a", "e", "m", "dinlen"]
    assert verified["secim_dosya_sha256"] == choice_approval
    assert str(choice) not in (moved / report.RECEIPT).read_text()
    assert len(list(moved.iterdir())) == 6
    assert {path.suffix for path in moved.iterdir()} == {".png", ".html", ".json"}
    assert all(row["cevre"]["ham"]["piksel"] == 81 for row in verified["isaretler"])
    choice.rename(tmp_path / "privately-held-original.json")
    assert report.verified(moved, approval)[0] == verified
    with pytest.raises((ValueError, OSError)):
        report.source_match(moved, approval, parent, parent_approval, rgb_args, choice, choice_approval)


@pytest.mark.parametrize("damage", ["count", "coords", "outer", "illegal", "atlas", "receipt", "topic", "symlink"])
def test_bounded_report_cannot_self_assert_forged_counts_files_or_extra_authority(docket, tmp_path, damage):
    folder, _ = docket
    digest_path = folder / report.RECEIPT
    data = single.decode(digest_path.read_bytes())
    point = data["isaretler"][0]
    if damage == "count":
        point["cevre"]["ham"]["tepe"] += 1
    elif damage == "coords":
        point["kare_xy"][0] += 1
    elif damage == "outer":
        (folder / "private.glb").write_bytes(b"must not include")
    elif damage == "illegal":
        (folder / report.INDEX).write_bytes(b'<script>outside capability</script>')
    elif damage == "atlas":
        board = folder / point["levha"]["dosya"]
        board.write_bytes(board.read_bytes() + b"hidden")
        point["levha"]["sha256"] = digest(board)
    elif damage == "receipt":
        data["secim_icerik_sha256"] = "0" * 64
    elif damage == "topic":
        point["konu"] = "<img onerror=hidden>"
    else:
        board = folder / point["levha"]["dosya"]
        bare = board.rename(tmp_path / "foreign.png")
        board.symlink_to(bare)
    digest_path.write_bytes(single.encode(data))
    with pytest.raises(ValueError):
        report.verified(folder, digest(digest_path))


def test_local_card_replay_does_not_grant_false_blender_lineage(docket, rgb_packet, rgb_args, request_file):
    folder, approval = docket
    parent, parent_approval = rgb_packet
    choice, choice_approval = request_file
    original, _ = report.verified(folder, approval)
    fake_board = pixels.build_board(source([(16, 15, 17), (21, 21, 23), (112, 62, 70), (96, 70, 56)]))
    row = original["isaretler"][0]
    fake = report.record(1, dict((n, row[n]) for n in report.PICK_KEYS), original["odak"], row["kare_izleri"], fake_board)
    original["isaretler"][0] = fake
    (folder / report.filename(1)).write_bytes(fake_board)
    (folder / report.INDEX).write_bytes(report.render(original))
    p = folder / report.RECEIPT
    p.write_bytes(single.encode(original))
    assert report.verified(folder, digest(p))[0] == original
    with pytest.raises(ValueError, match="tam onaylı Blender"):
        report.source_match(folder, digest(p), parent, parent_approval, rgb_args, choice, choice_approval)


def test_wrong_actor_wrong_rgb_and_outside_bbox_cannot_export(rgb_packet, rgb_args, request_file, tmp_path):
    folder, approval = rgb_packet
    selected, old = request_file
    untouched = selected.read_bytes()
    target = tmp_path / "will-not-exist"
    for actor, rgb_sha, marks in (("ipek", approval, None), ("duru", "c" * 64, None),
                                  ("duru", approval, [{"bicim": "e", "konu": "genel", "konum": [0, 0]}])):
        selected.write_bytes(single.encode(selection(rgb_sha, marks=marks, who=actor)))
        with pytest.raises(ValueError):
            report.publish(folder, approval, rgb_args, selected, digest(selected), target)
        assert not target.exists()
    selected.write_bytes(untouched)
    assert digest(selected) == old


def test_real_approved_blender_annotated_controls_through_actual_entrypoint(tmp_path):
    value = os.environ.get("AURA_PORTRE_ISARET_BENCH_ROOT")
    if not value:
        pytest.skip("Set AURA_PORTRE_ISARET_BENCH_ROOT to real separately produced owner-approved Blender fixtures.")
    root = Path(value)
    story = Path(__file__).with_name("fixtures") / "son-seferin-isigi.json"
    cases = {}
    for label in ("lip-color", "sculpt"):
        p, m, r = (root / f"{label}-{name}" for name in ("pair", "mouth", "rgb"))
        source_approval = digest(r / report.rgb.RECEIPT)
        choice = tmp_path / f"{label}-pick.json"
        choice.write_bytes(single.encode(selection(source_approval)))
        pins = ("--cift", p, "--cift-onayi", digest(p / report.rgb.pair.PAIR_RECEIPT),
                "--agiz", m, "--agiz-onayi", digest(m / report.rgb.mouth.RECEIPT),
                "--rgb", r, "--rgb-onayi", source_approval, "--once-paket", root / "stock",
                "--sonra-paket", root / label, "--oyku", story, "--secim", choice, "--secim-onayi", digest(choice))
        app = (sys.executable, single.__file__)
        new = tmp_path / f"{label}-notes"
        subprocess.run([*app, "agiz-isaret-uret", *pins, "--cikti", new], check=True, timeout=60)
        moved = new.rename(tmp_path / f"{label}-moved")
        approved = ("--isaretler", moved, "--makbuz-onayi", digest(moved / report.RECEIPT))
        local_run = subprocess.run([*app, "agiz-isaret-dogrula", *approved], check=True, timeout=20,
                                   capture_output=True)
        assert "tam Blender kaynaklarını okumadı" in local_run.stdout.decode()
        subprocess.run([*app, "agiz-isaret-kaynak", *pins, *approved], check=True, timeout=60)
        cards = single.decode((moved / report.RECEIPT).read_bytes())["isaretler"]
        cases[label] = cards[1]
        assert all(card["levha"]["bayt"] == 1288 for card in cards)
        assert sum(file.stat().st_size for file in moved.iterdir() if file.suffix == ".png") < 6000
    assert cases["lip-color"]["merkez"]["notre_gore"] >= 100
    assert cases["sculpt"]["merkez"]["notre_gore"] < cases["lip-color"]["merkez"]["notre_gore"]
