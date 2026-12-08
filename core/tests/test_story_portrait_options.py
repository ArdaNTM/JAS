"""Exact browser-side selections remain separate from portre plan and runtime approval."""
from pathlib import Path
import hashlib
import json
import subprocess
import sys

import pytest

from story_narrative_review import bake
from story_portrait_options import read_portrait_options
from story_portrait_plan import read_portraits
from build_story_game_assets_blender import parse_story


CORE = Path(__file__).resolve().parents[1]
SCRIPT = CORE / "scripts" / "story_narrative_review.py"
FIXTURES = CORE / "tests" / "fixtures"
STORY = FIXTURES / "son-seferin-isigi.json"
PORTRAIT = FIXTURES / "son-seferin-sac-isciligi.json"
STORY_SHA = hashlib.sha256(STORY.read_bytes()).hexdigest()
CAST = parse_story(STORY.read_bytes())["characters"]
PLAN, _, PORTRAIT_SHA = read_portraits(PORTRAIT, CAST)


def make_options(**changes):
    return {"surum": 1, "oyku_sha256": STORY_SHA, "portre_sha256": PORTRAIT_SHA,
            "ayrintili_iris": ["ipek"], "yatay_bakis": ["jale"],
            "kas_mimigi": ["jale", "ipek"], **changes}


def write_options(path, value):
    body = (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode()
    path.write_bytes(body)
    return hashlib.sha256(body).hexdigest()


def read(path, approved=None):
    return read_portrait_options(path, PLAN, story_sha=STORY_SHA, portrait_sha=PORTRAIT_SHA, approved_sha=approved)


def test_cli_can_review_selections_without_blender_or_output(tmp_path):
    options = tmp_path / "secenekler.json"
    digest = write_options(options, make_options())
    result = subprocess.run([sys.executable, str(SCRIPT), "goster", "--plan", str(STORY),
        "--portre-plani", str(PORTRAIT), "--portre-secenekleri", str(options)],
        capture_output=True, encoding="utf-8", timeout=10)
    assert result.returncode == 0, result.stderr
    assert "Portre seçenekleri onay izi: " + digest in result.stdout
    assert "Kaş" not in result.stderr
    summary, actual = read(options, digest)
    assert actual == digest
    assert summary["kas_mimigi"] == tuple(item["karakter"] for item in PLAN["portreler"]
        if item["karakter"] in {"ipek", "jale"})
    assert summary["ayrintili_iris"] == ("ipek",)
    assert list(tmp_path.iterdir()) == [options]


@pytest.mark.parametrize("changes,hint", [
    ({"surum": True}, "Sürüm 1"),
    ({"komut": "--baska"}, "Sürüm 1"),
    ({"oyku_sha256": "0"*64}, "başka bir öyküye"),
    ({"portre_sha256": "0"*64}, "başka bir öyküye"),
    ({"kas_mimigi": ["ipek","ipek"]}, "farklı karakterler"),
    ({"kas_mimigi": ["arda"]}, "farklı karakterler"),
    ({"kas_mimigi": [{"id":"ipek"}]}, "farklı karakterler"),
    ({"kas_mimigi": ["ipek\n"]}, "farklı karakterler"),
    ({"kas_mimigi": ["--ipek"]}, "farklı karakterler"),
    ({"ayrintili_iris": [], "yatay_bakis": [], "kas_mimigi": []}, "en az bir karakter"),
])
def test_bad_options_are_not_interpreted_as_an_approved_render(tmp_path, changes, hint):
    options = tmp_path / "secenekler.json"
    digest = write_options(options, make_options(**changes))
    with pytest.raises(ValueError, match=hint):
        read(options, digest)


def test_legacy_portrait_can_select_brows_but_never_detail_iris(tmp_path):
    old, _, sha = read_portraits(FIXTURES / "son-seferin-portreleri.json", CAST)
    path = tmp_path / "secenekler.json"
    digest = write_options(path, make_options(portre_sha256=sha))
    with pytest.raises(ValueError, match="Sürüm 2"):
        read_portrait_options(path, old, story_sha=STORY_SHA, portrait_sha=sha, approved_sha=digest)
    digest = write_options(path, make_options(portre_sha256=sha, ayrintili_iris=[]))
    options, _ = read_portrait_options(path, old, story_sha=STORY_SHA, portrait_sha=sha, approved_sha=digest)
    assert set(options["kas_mimigi"]) == {"ipek", "jale"}


def test_bake_refuses_edits_missing_approvals_or_conflicting_flags_before_launch(tmp_path, monkeypatch):
    def forbidden(*args, **kwargs):
        pytest.fail("unapproved options must not reach an external process")

    monkeypatch.setattr("story_narrative_review.shutil.which", forbidden)
    path = tmp_path / "secenekler.json"
    original = write_options(path, make_options())
    output = tmp_path / "never"
    common = dict(portrait_file=PORTRAIT, portrait_sha=PORTRAIT_SHA, portrait_options_file=path)
    for arguments, expected in [
        ({}, "ayrı onay izi"),
        ({"portrait_options_sha": original, "gaze_actors": ("ipek",)}, "birlikte kullanma"),
        ({"portrait_options_sha": "0"*64}, "onay izi dosyayla eşleşmiyor"),
        ({"portrait_options_sha": original, "portrait_sha": "0"*64}, "Portre onay izi"),
    ]:
        with pytest.raises(ValueError, match=expected):
            bake(STORY, STORY_SHA, output, "blender", **{**common, **arguments})
        assert not output.exists()
    path.write_bytes(path.read_bytes()+b" ")
    with pytest.raises(ValueError, match="onay izi dosyayla eşleşmiyor"):
        bake(STORY, STORY_SHA, output, "blender", portrait_options_sha=original, **common)
    assert not output.exists()


@pytest.mark.parametrize("bad", [
    b"",
    b" "*4097,
    (b'{"surum":1,"surum":1}'),
    b"\xC0\xAF",
])
def test_bad_decoding_is_bounded_and_fails_closed(tmp_path, bad):
    path = tmp_path / "secenekler.json"
    path.write_bytes(bad)
    with pytest.raises(ValueError):
        read(path)


def test_v2_lids_are_separate_and_returned_in_stable_story_order(tmp_path):
    options = tmp_path / "goz-secenekleri.json"
    values = make_options(surum=2, goz_ifadesi=["jale", "ipek"])
    digest = write_options(options, values)
    selected, actual = read(options, digest)
    assert selected == {
        "surum": 2, "oyku_sha256": STORY_SHA, "portre_sha256": PORTRAIT_SHA,
        "ayrintili_iris": ("ipek",), "yatay_bakis": ("jale",),
        "kas_mimigi": ("ipek", "jale"), "goz_ifadesi": ("ipek", "jale"),
    }
    assert actual == digest

    report = subprocess.run([sys.executable, str(SCRIPT), "goster", "--plan", str(STORY),
        "--portre-plani", str(PORTRAIT), "--portre-secenekleri", str(options)],
        capture_output=True, encoding="utf-8", timeout=10)
    assert report.returncode == 0, report.stderr
    assert '"goz_ifadesi": [' in report.stdout
    assert "Portre seçenekleri onay izi: " + digest in report.stdout
    assert list(tmp_path.iterdir()) == [options]


@pytest.mark.parametrize("changes,extra,hint", [
    ({"surum": 1},{"goz_ifadesi": ["ipek"]}, "alanlarını"),
    ({"surum": 2},{}, "alanlarını"),
    ({"surum": 3},{"goz_ifadesi": ["ipek"]}, "Sürüm 1 veya Sürüm 2"),
    ({"surum": 2.0},{"goz_ifadesi": ["ipek"]}, "Sürüm 1 veya Sürüm 2"),
    ({"surum": 2},{"goz_ifadesi": []}, "en az bir karakter"),
    ({"surum": 2},{"goz_ifadesi": ["ipek", "ipek"]}, "farklı karakterler"),
    ({"surum": 2},{"goz_ifadesi": ["ipek", "mavi-not"]}, "farklı karakterler"),
    ({"surum": 2},{"goz_ifadesi": ["--ipek"]}, "farklı karakterler"),
    ({"surum": 2},{"goz_ifadesi": {"ipek": .8}}, "farklı karakterler"),
    ({"surum": 2},{"goz_ifadesi": ["ipek"], "deneme_pozu": [-60, 75]}, "alanlarını"),
])
def test_v2_passes_only_explicit_reviewed_actor_selection(tmp_path, changes, extra, hint):
    options = tmp_path / "goz-secenekleri.json"
    sha = write_options(options, make_options(**changes, **extra))
    with pytest.raises(ValueError, match=hint):
        read(options, sha)


def test_lids_can_be_selected_for_an_approved_v1_portrait_without_rewriting_it(tmp_path):
    source = FIXTURES / "son-seferin-portreleri.json"
    original = source.read_bytes()
    old, _, sha = read_portraits(source, CAST)
    path = tmp_path / "goz-secenekleri.json"
    digest = write_options(path, make_options(surum=2, portre_sha256=sha, ayrintili_iris=[],
        yatay_bakis=[], kas_mimigi=[], goz_ifadesi=["ipek"]))
    values, actual = read_portrait_options(path, old, story_sha=STORY_SHA, portrait_sha=sha, approved_sha=digest)
    assert values["goz_ifadesi"] == ("ipek",)
    assert actual == digest and source.read_bytes() == original


def test_receipt_requires_fresh_approval_and_never_combines_with_direct_lid_flags(tmp_path, monkeypatch):
    path = tmp_path / "goz-secenekleri.json"
    original = write_options(path, make_options(surum=2, goz_ifadesi=["ipek"]))
    output = tmp_path / "never"
    common = dict(portrait_file=PORTRAIT, portrait_sha=PORTRAIT_SHA, portrait_options_file=path)
    monkeypatch.setattr("story_narrative_review.shutil.which",
        lambda *_: pytest.fail("unapproved options must not reach Blender"))
    with pytest.raises(ValueError, match="birlikte kullanma"):
        bake(STORY, STORY_SHA, output, "blender",
            portrait_options_sha=original, lid_actors=("jale",), **common)
    write_options(path, make_options(surum=2, goz_ifadesi=["jale"]))
    with pytest.raises(ValueError, match="onay izi dosyayla eşleşmiyor"):
        bake(STORY, STORY_SHA, output, "blender", portrait_options_sha=original, **common)
    assert not output.exists()


def test_only_approved_lid_cast_reaches_blender_command(tmp_path, monkeypatch):
    path = tmp_path / "goz-secenekleri.json"
    original = write_options(path, make_options(surum=2, goz_ifadesi=["jale", "ipek"]))
    output = tmp_path / "local-output"
    monkeypatch.setattr("story_narrative_review.shutil.which", lambda name: name)
    launched = []

    class CaughtProcess(Exception):
        pass

    def capture(command, **_):
        launched.append(command)
        # Exact reviewed evidence, not the original editable source.
        pinned_portrait = command[command.index("--portre-plani")+1]
        assert Path(pinned_portrait).read_bytes() == PORTRAIT.read_bytes()
        assert pinned_portrait != str(PORTRAIT)
        raise CaughtProcess

    monkeypatch.setattr("story_narrative_review.subprocess.run", capture)
    with pytest.raises(CaughtProcess):
        bake(STORY, STORY_SHA, output, "blender",
            portrait_file=PORTRAIT, portrait_sha=PORTRAIT_SHA,
            portrait_options_file=path, portrait_options_sha=original)
    args = launched[0]
    assert [args[i+1] for i, arg in enumerate(args) if arg == "--goz-ifadesi"] == ["ipek", "jale"]
    assert [args[i+1] for i, arg in enumerate(args) if arg == "--bakis"] == ["jale"]
    assert [args[i+1] for i, arg in enumerate(args) if arg == "--ayrintili-iris"] == ["ipek"]
    assert str(path) not in args and original not in args
    assert not output.exists()
