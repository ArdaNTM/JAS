"""Approval fences and actual common-baseline before/after raster change recounts."""
from __future__ import annotations

from pathlib import Path
import os
import subprocess
import sys

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import story_portrait_review_sheets as single
import story_portrait_review_sheets_mouth_followup as report
import story_portrait_review_sheets_mouth_followup_pixels as values
from story_portrait_review_sheets_mouth_marks import asset
from story_portrait_review_sheets_mouth_marks_pixels import TILE, build_board
from story_portrait_review_sheets_mouth_excerpt_pixels import SHOTS
from story_portrait_review_sheets_mouth_pixels import RING, count_box
from test_story_portrait_review_sheets import digest
from test_story_portrait_review_sheets_mouth_marks import source

FOCUS = [41, 52, 141, 118]
POSES = report.POSE
EARLIER = [{"bicim": "a", "konu": "kenar", "konum": [37, 32]}, {"bicim": "e", "konu": "malzeme", "konum": [25, 33]}]
ANCHOR = (30, 78, 162)
ANCHOR_NEUTRAL = (30, 78, 151)
E_STOCK = (60, 169, 162)
E_NEUTRAL = (30, 80, 146)
C_STOCK = (50, 89, 169)
C_NEUTRAL = (30, 78, 152)


def pix(values4):
    return build_board(source(values4))


def test_keeps_earlier_new_center_signed_distance_and_direct_revision_change_separate():
    older = pix([ANCHOR_NEUTRAL, E_NEUTRAL, ANCHOR, E_STOCK])
    newer = pix([ANCHOR_NEUTRAL, C_NEUTRAL, ANCHOR, C_STOCK])
    out = values.followup(older, newer)
    assert out["ham"]["merkez"] == {"onceki_uzaklik": 91, "yeni_uzaklik": 20, "fark": -71, "iki_aday_farki": 80}
    assert out["notre_gore"]["merkez"] == {"onceki_uzaklik": 89, "yeni_uzaklik": 20, "fark": -69, "iki_aday_farki": 78}
    assert out["ham"]["odaga_uzaklik_degisimi"] == {
        "piksel": 81, "yaklasan": 81, "uzaklasan": 0, "esige_gore_ayni": 0,
        "ortalama_degisimi_q": -71000, "en_az": -71, "en_cok": -71}
    assert out["notre_gore"]["iki_aday_dogrudan"]["tepe"] == 78
    reverse = values.followup(newer, older)
    assert reverse["ham"]["odaga_uzaklik_degisimi"]["uzaklasan"] == 81
    assert reverse["ham"]["merkez"]["fark"] == 71


def test_threshold_and_mixed_candidates_count_all_81_not_only_center():
    baseline = source([(0, 0, 0)] * 4)
    previous = {**baseline, "sonra-bicim": [bytes((40, 4, 12)) * TILE] * TILE}
    rows = [bytes((36, 4, 12)) * 3 + bytes((38, 4, 12)) * 3 + bytes((43, 4, 12)) * 3] * TILE
    candidate = {**baseline, "sonra-bicim": rows}
    counts = values.followup(build_board(previous), build_board(candidate))["ham"]["odaga_uzaklik_degisimi"]
    assert counts["piksel"] == 81 and counts["yaklasan"] == 27 and counts["uzaklasan"] == 27
    assert counts["esige_gore_ayni"] == 27 and counts["ortalama_degisimi_q"] == -1000


@pytest.mark.parametrize("old_input", [0, 2])
def test_same_baseline_hash_label_never_substitutes_for_exact_before_9x9_pixels(old_input):
    normal = [ANCHOR_NEUTRAL, E_NEUTRAL, ANCHOR, E_STOCK]
    forged = normal.copy()
    forged[old_input] = (1, 1, 1)
    with pytest.raises(ValueError, match="pikselleri birebir"):
        values.followup(pix(normal), pix(forged))


def token(key):
    return single.sha(key.encode())


def build_case(root, label, *, who="ipek", base="anchor", bound=FOCUS, points=EARLIER,
               parent_frame="A", original=None, mutate=lambda _: None):
    place = root / label
    place.mkdir()
    folder = place / "marks"
    folder.mkdir()
    parent = place / report.rgb.RECEIPT
    origins = {"agiz_sha256": token(f"{label} mouth"), "cift_sha256": token(f"{label} pair")}
    left, top, right, bottom = bound
    sections = {"odak": bound, "cevre_disi": [left - RING, top - RING, right + RING, bottom + RING]}
    n_focus = count_box(bound)
    n_ring = count_box(sections["cevre_disi"]) - n_focus
    zero = {k: {"piksel": v, "esik_ustu": 0, "tepe": 0, "yuzdelik95": 0, "ortalama_q": 0}
            for k, v in (("odak", n_focus), ("cevre", n_ring))}
    poses = [{"kimlik": key, "once_kare_sha256": token(f"{parent_frame} frame {key}"),
              "sonra_kare_sha256": token(f"{label} frame {key}"), "ham": dict(zero),
              "notre_gore": dict(zero), "levha": asset(report.rgb.atlas_name(key), b"already approved archive")} for key in POSES]
    parent_rgb = report.rgb.content({"karakter": who, "oyku_sha256": token("story"), "once_glb_sha256": token(base),
                                     "sonra_glb_sha256": token(label), "cift_sha256": origins["cift_sha256"]},
                                    origins["agiz_sha256"], sections, poses)
    mutate(parent_rgb)
    parent.write_bytes(single.encode(parent_rgb))
    origins["rgb_sha256"] = digest(parent)
    ordered = report.marks.parse_selection({"surum": 1, "karakter": who, "rgb_sha256": origins["rgb_sha256"],
                                            "isaretler": points})
    cards = []
    for i, point in enumerate(ordered["isaretler"], start=1):
        poster = poses[POSES.index(point["bicim"])]
        base_neutral, base_pose = original or (ANCHOR_NEUTRAL, ANCHOR)
        current_neutral, current_pose = (E_NEUTRAL, E_STOCK) if label == "before" else (C_NEUTRAL, C_STOCK)
        board = pix([base_neutral, current_neutral, base_pose, current_pose])
        proof = {f"{side}-{key}": item[f"{side}_kare_sha256"]
                 for key, item in (("notr", poses[0]), ("bicim", poster)) for side in ("once", "sonra")}
        (folder / report.marks.filename(i)).write_bytes(board)
        cards.append(report.marks.record(i, point, bound, proof, board))
    dossier = report.marks.content(ordered, token(label + " signed selection"), origins, bound, cards)
    (folder / report.marks.INDEX).write_bytes(report.marks.render(dossier))
    receipt = folder / report.marks.RECEIPT
    receipt.write_bytes(single.encode(dossier))
    return report.Case(folder, digest(receipt), parent)


@pytest.fixture
def chain(tmp_path):
    return build_case(tmp_path, "before"), build_case(tmp_path, "after", points=list(reversed(EARLIER)))


@pytest.fixture
def handoff(tmp_path, chain):
    out = tmp_path / "followup"
    return out, report.publish(*chain, out)


def test_same_point_selection_reorder_still_exact_and_no_media_are_copied(handoff, chain, tmp_path, monkeypatch):
    folder, approve = handoff
    moved = folder.rename(tmp_path / "named-differently")
    monkeypatch.setattr(single, "blender_run", lambda *_: pytest.fail("native renderer started for follow-up"))
    report_out = report.verify(moved, approve, *chain)
    assert [point["bicim"] for point in report_out["isaretler"]] == ["a", "e"]
    assert all(point["notre_gore"]["merkez"]["fark"] == -69 for point in report_out["isaretler"])
    assert report_out["onceki"]["isaret_sha256"] == chain[0].approval
    assert report_out["yeni"]["isaret_sha256"] == chain[1].approval
    assert len(list(moved.iterdir())) == 2 and not list(moved.glob("*.png"))
    assert "Yaklaşmak iyileşme" in (moved / report.INDEX).read_text()


@pytest.mark.parametrize("problem", (
    "same-case", "different-baseline", "different-camera", "different-pixel", "different-point",
    "different-topic", "same-label-different-raster", "bad-sha", "wrong-actor", "wrong-story",
    "changed-parent", "nested", "nonstandard-path",
))
def test_retains_approval_and_never_uses_unrelated_or_mislabeled_pair(tmp_path, problem):
    older = build_case(tmp_path, "before")
    kwargs = {}
    if problem == "different-baseline":
        kwargs["base"] = "elsewhere"
    elif problem == "different-camera":
        kwargs["bound"] = [42, 52, 142, 118]
    elif problem in ("different-pixel", "same-label-different-raster"):
        kwargs["original"] = ((30, 80, 30) if problem == "different-pixel" else ANCHOR_NEUTRAL, (31, 78, 162))
    elif problem == "different-point":
        kwargs["points"] = EARLIER[:1]
    elif problem == "different-topic":
        kwargs["points"] = [EARLIER[0], {**EARLIER[1], "konu": "golge"}]
    elif problem == "wrong-actor":
        kwargs["who"] = "alican"
    elif problem == "wrong-story":
        kwargs["mutate"] = lambda data: data.update(oyku_sha256=token("different story"))
    latest = build_case(tmp_path, "after", **kwargs)
    destination = tmp_path / "premature"
    if problem == "same-case":
        latest = older
    elif problem == "changed-parent":
        latest.rgb_json.write_bytes(latest.rgb_json.read_bytes() + b" ")
    elif problem == "bad-sha":
        latest = report.Case(latest.dossier, token("not the approved"), latest.rgb_json)
    elif problem == "nested":
        destination = older.dossier / "would-mutate-old-docket"
    elif problem == "nonstandard-path":
        relocated = latest.rgb_json.rename(latest.rgb_json.with_name("arbitrary.json"))
        latest = report.Case(latest.dossier, latest.approval, relocated)
    with pytest.raises(ValueError):
        report.publish(older, latest, destination)
    assert not destination.exists()


@pytest.mark.parametrize("damage", ["target", "metric", "coordinate", "new-adds-file", "html", "topic", "sha", "symlink"])
def test_verify_replays_exact_case_data_and_refuses_forged_receipt(handoff, chain, damage, tmp_path):
    folder, value = handoff
    raw = folder / report.RECEIPT
    spoof = single.decode(raw.read_bytes())
    if damage == "target":
        spoof["yeni"]["aday_glb_sha256"] = token("foreign")
    elif damage == "metric":
        spoof["isaretler"][0]["ham"]["odaga_uzaklik_degisimi"]["yaklasan"] = 2
    elif damage == "coordinate":
        spoof["isaretler"][0]["kare_xy"][0] += 1
    elif damage == "new-adds-file":
        (folder / "full-source.png").write_bytes(b"should not be shipped")
    elif damage == "html":
        (folder / report.INDEX).write_bytes(b"<script>alert(1)</script>")
    elif damage == "topic":
        spoof["isaretler"][0]["konu"] = "<img onerror=wrong>"
    elif damage == "symlink":
        link = (folder / report.INDEX).rename(tmp_path / "elsewhere.html")
        (folder / report.INDEX).symlink_to(link)
    raw.write_bytes(single.encode(spoof))
    approved = token("elsewhere") if damage == "sha" else digest(raw)
    with pytest.raises(ValueError):
        report.verify(folder, approved, *chain)


def test_exact_producer_and_receiver_cli_on_two_native_blender_revision_dossiers(tmp_path):
    value = os.environ.get("AURA_PORTRE_IZLEM_BENCH_ROOT")
    if not value:
        pytest.skip("Set AURA_PORTRE_IZLEM_BENCH_ROOT to real separately produced owner-approved Blender fixtures.")
    root = Path(value)
    keys = ("lip-color", "pigment")
    parents = []
    for side, key in zip(("onceki", "yeni"), keys, strict=True):
        folder = root / f"{key}-marks"
        parents.extend((f"--{side}-isaretler", folder, f"--{side}-onayi", digest(folder / report.marks.RECEIPT),
                        f"--{side}-rgb-makbuzu", root / f"{key}-rgb" / report.rgb.RECEIPT))
    app = (sys.executable, single.__file__)
    output = tmp_path / "published-review"
    subprocess.run([*app, "agiz-izlem-uret", *parents, "--cikti", output], check=True, timeout=30)
    moved = output.rename(tmp_path / "new-place")
    value = moved / report.RECEIPT
    receiver = subprocess.run([*app, "agiz-izlem-dogrula", *parents, "--izlem", moved,
                               "--makbuz-onayi", digest(value)], check=True, timeout=30, capture_output=True)
    assert "Tam Blender kaynakları bu denetimde açılmadı" in receiver.stdout.decode()
    check = single.decode(value.read_bytes())
    assert len(check["isaretler"]) == 2
    e, a = check["isaretler"]
    assert e["bicim"] == "e" and e["kare_xy"] == [68, 87]
    assert e["notre_gore"]["merkez"]["onceki_uzaklik"] >= 100
    assert e["notre_gore"]["merkez"]["yeni_uzaklik"] < 5
    assert e["notre_gore"]["odaga_uzaklik_degisimi"]["yaklasan"] > 60
    assert a["notre_gore"]["merkez"]["onceki_uzaklik"] > a["notre_gore"]["merkez"]["yeni_uzaklik"]
