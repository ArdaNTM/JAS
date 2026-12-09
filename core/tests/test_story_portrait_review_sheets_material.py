"""Portable material evidence, exact provenance and native swatch approval fences."""
from __future__ import annotations

from pathlib import Path
import shutil
import sys

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import story_portrait_review_sheets as single
import story_portrait_review_sheets_material as material
import story_portrait_review_sheets_material_values as values
from story_portrait_review_sheets_png import read_rgb, write_rgb
from test_story_portrait_review_sheets import digest, local, naked_glb
from test_story_portrait_review_sheets_silhouette import fake_proof


def add_roles(doc, *, hue=.6):
    rig = doc["nodes"][0]
    rig["children"] = list(range(1, len(values.ROLE_LABELS) + 1))
    doc["nodes"] = [rig]
    doc["meshes"] = []
    doc["materials"] = []
    for i, region in enumerate(values.ROLE_LABELS):
        doc["nodes"].append({"skin": 0, "mesh": i, "extras": {"aura_portrait_part": region}})
        doc["meshes"].append({"primitives": [{"material": i, "attributes": {"POSITION": 0}}]})
        doc["materials"].append({"name": "Names are not used to match editions",
                                 "pbrMetallicRoughness": {"baseColorFactor": [hue if region == "hair" else .23, .2, .4, 1],
                                                          "roughnessFactor": .5, "metallicFactor": .28}})


def model(edit=lambda _: None, *, hue=.6):
    def make(doc):
        add_roles(doc, hue=hue)
        edit(doc)
    return naked_glb("duru", "avlu", make)


def test_portable_factor_inspection_defaults_scalar_and_exact_change_scope():
    parent = values.portable_values(model())
    child = values.portable_values(model(lambda doc: doc["materials"][0].clear(), hue=.14))
    assert tuple(parent) == tuple(values.ROLE_LABELS)
    assert parent["hair"] == {"renk_q": [600000, 200000, 400000], "puruz_q": 500000, "metalik_q": 280000}
    assert child["face"] == {"renk_q": [1000000] * 3, "puruz_q": 1000000, "metalik_q": 1000000}
    assert values.changed_factors(parent["hair"], child["hair"]) == ["renk_q"]
    assert values.changed_factors(parent["face"], child["face"]) == list(values.FACTORS)
    assert parent["lip-upper"] == child["lip-upper"]


@pytest.mark.parametrize(("alter", "message"), [
    (lambda x: x["nodes"][3].update(skin=-1), "iskeletine bağlı"),
    (lambda x: x["nodes"][3].update(skin=True), "iskeletine bağlı"),
    (lambda x: x["nodes"][3].update(mesh=True), "iskeletine bağlı"),
    (lambda x: x["nodes"][3]["extras"].clear(), "tek ve açık"),
    (lambda x: x["materials"][0].update(alphaMode="BLEND"), "Saydam"),
    (lambda x: x["materials"][0].update(emissiveFactor=[.2] * 3), "doku, ışıma"),
    (lambda x: x["materials"][0].update(pbrMetallicRoughness={"roughnessFactor": True}), "0–1"),
    (lambda x: x["materials"][0].update(pbrMetallicRoughness={"baseColorFactor": [1, 1, 1, .9999998]}), "opak"),
    (lambda x: x["materials"][0].update(pbrMetallicRoughness={"baseColorTexture": {"index": 0}}), "PBR"),
    (lambda x: x["meshes"][1]["primitives"][0]["attributes"].update(COLOR_0=0), "Tepe rengi"),
    (lambda x: x["meshes"][1]["primitives"].append(x["meshes"][0]["primitives"][0]), "tek ve açık"),
    (lambda x: x["meshes"][1]["primitives"][0].update(material=-1), "açık bir malzemeye"),
    (lambda x: x["meshes"][1]["primitives"].append(5), "bölümü geçersiz"),
])
def test_unshown_or_dynamic_materials_are_not_silently_reported(alter, message):
    with pytest.raises(ValueError, match=message):
        values.portable_values(model(alter))


def test_import_may_round_one_millionth_but_not_changed_factor_or_boolean():
    src = values.source_material({"pbrMetallicRoughness": {"baseColorFactor": [.6, .2, 0, 1]}})
    assert values.same_parameters(src, {**src, "renk_q": [599999, 200001, 0]})
    for rgb in ([600002, 200000, 0], [600000, 200000, True], [], .2):
        assert not values.same_parameters(src, {**src, "renk_q": rgb})


W, H = values.WIDTH, values.HEIGHT


def tile(number, *, gain=0):
    data = []
    for y in range(H):
        row = bytearray()
        for x in range(W):
            if 24 <= y < 104 and 24 <= x < 104:
                row.extend((number + x // 8 + gain, 80 + y // 9, 41))
            else:
                row.extend((19, 28, 36))
        data.append(bytes(row))
    return write_rgb(data, W, H)


def test_pixel_central_sampling_exact_counts_and_rounding():
    before, last = tile(28), tile(28, gain=5)
    assert values.pixel_evidence(before, last) == {
        "ornek": 4096, "esik_ustu": 4096, "tepe": 5, "ortalama_q": 5000,
        "once_rgb": [36, 87, 41], "sonra_rgb": [40, 87, 41]}
    assert values.pixel_evidence(before, tile(28, gain=2))["esik_ustu"] == 0
    assert values.pixel_evidence(before, tile(28, gain=3))["esik_ustu"] == 4096
    rows = read_rgb(last, W, H)
    rows[0] = bytes(W * 3)  # outer margin not counted as appearance
    assert values.pixel_evidence(before, write_rgb(rows, W, H)) == values.pixel_evidence(before, last)
    values.validate_swatch(before)
    with pytest.raises(ValueError, match="aydınlatılan yüzey"):
        values.validate_swatch(write_rgb([bytes(W * 3)] * H, W, H))


@pytest.fixture
def editions(local, tmp_path):
    package, story, actor, first = local
    alternate = tmp_path / "edition-alternate"
    shutil.copytree(package, alternate)
    result = []
    for root, item, hue in ((package, first, .6), (alternate, single.decode(single.encode(first)), .34)):
        selected = next(row for row in item["characters"] if row["id"] == actor["id"])
        raw = naked_glb(actor["id"], actor["location"], lambda doc: add_roles(doc, hue=hue))
        (root / selected["files"]["glb"]["file"]).write_bytes(raw)
        selected["files"]["glb"].update(bytes=len(raw), sha256=single.sha(raw))
        manifest = root / "manifest.json"
        manifest.write_bytes(single.encode(item))
        result.append(single.select(root, actor["id"], digest(manifest), story))
    return result


def fake_native(args, exe, profile, timeout, marker):
    flag, before, after, actor, dest = args
    assert flag == "--malzeme" and actor == "duru" and exe == "not-started"
    assert marker == b"AURA_PORTRE_MALZEME_OK" and timeout == 150
    dest = Path(dest)
    assert Path(before).parent == Path(after).parent == profile.parent == dest.parent
    for side, source in zip(values.SIDES, (Path(before), Path(after)), strict=True):
        parsed = values.portable_values(source.read_bytes())
        (dest / f"{side}.json").write_bytes(single.encode(parsed))
        for i, role in enumerate(values.ROLE_LABELS, start=1):
            rgb = parsed[role]["renk_q"]
            (dest / values.filename(i, side)).write_bytes(tile(rgb[0] // 10000))


@pytest.fixture
def prep(editions, tmp_path, monkeypatch):
    folder, approval, _ = fake_proof(tmp_path, editions, monkeypatch)
    first, last = editions
    args = (folder, approval, first.paths[0].parent, last.paths[0].parent, first.paths[1])
    monkeypatch.setattr(single, "blender_run", fake_native)
    return args


@pytest.fixture
def packet(prep, tmp_path):
    target = tmp_path / "archive"
    approved = material.publish(*prep, target, "not-started")
    assert approved == digest(target / material.RECEIPT)
    return target, approved


def test_relocated_report_correlates_exact_native_pixels_and_source_factors(packet, prep, tmp_path, monkeypatch):
    target, approved = packet
    moved = target.rename(tmp_path / "tasindi")
    monkeypatch.setattr(single, "blender_run", lambda *_: pytest.fail("offline renderer started"))
    report = material.verify(moved, approved, *prep)
    assert [row["kimlik"] for row in report["alanlar"]] == list(values.ROLE_LABELS)
    assert [row["kimlik"] for row in report["alanlar"] if row["degisen"]] == ["hair"]
    chosen = report["alanlar"][1]
    assert chosen["degisen"] == ["renk_q"] and chosen["numune_farki"]["tepe"] == 26
    assert all(r["numune_farki"]["tepe"] == 0 for r in report["alanlar"] if r is not chosen)
    assert report["cift_sha256"] == prep[1]
    assert "\x00" not in (moved / material.INDEX).read_text()
    assert "default-src 'none'" in (moved / material.INDEX).read_text()


@pytest.mark.parametrize("forge", ["source-pbr", "missing-field", "candidate-bool", "fake-count", "remote-image", "other-pair"])
def test_rehashing_false_report_does_not_make_it_match_archived_evidence(packet, prep, forge):
    target, _ = packet
    receipt = target / material.RECEIPT
    report = single.decode(receipt.read_bytes())
    hair = report["alanlar"][1]
    if forge == "source-pbr":
        hair["sonra"]["pbr"]["renk_q"][0] += 1
    elif forge == "missing-field":
        del hair["sonra"]
    elif forge == "candidate-bool":
        report["surum"] = True
    elif forge == "fake-count":
        hair["numune_farki"]["esik_ustu"] -= 1
    elif forge == "remote-image":
        hair["once"]["numune"]["dosya"] = "https://not-allowed.test/01.png"
    else:
        report["cift_sha256"] = "a" * 64
    receipt.write_bytes(single.encode(report))
    with pytest.raises(ValueError, match="kaynak katsayıları"):
        material.verify(target, digest(receipt), *prep)


@pytest.mark.parametrize("which", ["source", "pixels", "index", "extra", "symlink", "not-approved"])
def test_archived_evidence_refuses_mutation_and_unknown_files(packet, prep, tmp_path, which):
    target, approved = packet
    image = target / values.filename(2, "sonra")
    params = list(prep)
    if which == "source":
        (prep[3] / "manifest.json").write_bytes((prep[3] / "manifest.json").read_bytes() + b"\n")
    elif which == "pixels":
        image.write_bytes(tile(75))
    elif which == "index":
        (target / material.INDEX).write_bytes(b"<script>alert(1)</script>")
    elif which == "extra":
        (target / "other.html").write_bytes(b"bad")
    elif which == "symlink":
        relative = image.rename(tmp_path / "sidecar.png")
        image.symlink_to(relative)
    else:
        params[1] = "b" * 64
    with pytest.raises(ValueError):
        material.verify(target, approved, *params)


def test_publish_validates_pose_approval_and_never_uses_source_or_pair_destination(prep, monkeypatch):
    def never(*_):
        pytest.fail("renderer executed despite failure prior to render")
    monkeypatch.setattr(single, "blender_run", never)
    for root in (prep[0], prep[2], prep[3]):
        with pytest.raises(ValueError, match="dışında"):
            material.publish(*prep, root / "not-written", "not-started")
        assert not (root / "not-written").exists()
    distinct = prep[:2] + (prep[3], prep[2], prep[4])
    with pytest.raises(ValueError):
        material.publish(*distinct, prep[0].parent / "wrong-edition", "not-started")


@pytest.mark.parametrize("drift", ["corpus", "imported", "unchanged-swatch"])
def test_publish_never_delivers_on_failed_native_reconciliation(prep, tmp_path, monkeypatch, drift):
    def changed(*args):
        fake_native(*args)
        outputs = Path(args[0][-1])
        if drift == "corpus":
            first_actor, = prep[2].glob("karakter-*.glb")
            first_actor.write_bytes(first_actor.read_bytes() + b" changed")
        elif drift == "imported":
            audit = outputs / "once.json"
            edited = single.decode(audit.read_bytes())
            edited["hair"]["puruz_q"] += 5000
            audit.write_bytes(single.encode(edited))
        else:
            (outputs / "01-sonra.png").write_bytes(tile(21, gain=4))
    monkeypatch.setattr(single, "blender_run", changed)
    target = tmp_path / "must-not-exist"
    with pytest.raises(ValueError):
        material.publish(*prep, target, "not-started")
    assert not target.exists()


def test_real_local_blender_when_enabled(tmp_path):
    """Optional integration verifies actual fictional editions and actual Blender pixels."""
    import os
    from subprocess import run

    blender = shutil.which("blender")
    if os.environ.get("AURA_RUN_PORTRE_MALZEME_BLENDER") != "1" or not blender:
        pytest.skip("Set AURA_RUN_PORTRE_MALZEME_BLENDER=1 with local Blender installed.")
    scripts = Path(single.__file__).parent
    fixtures = Path(__file__).with_name("fixtures")
    story = fixtures / "son-seferin-isigi.json"
    initial = single.decode((fixtures / "son-seferin-portreleri.json").read_bytes())

    def command(*args):
        execution = run([str(a) for a in args], capture_output=True, timeout=165)
        assert not execution.returncode, (execution.stderr + execution.stdout)[-4000:].decode(errors="replace")

    def pack(label, **change):
        proof = tmp_path / f"{label}.json"
        plan = single.decode(single.encode(initial))
        role = next(a for a in plan["portreler"] if a["karakter"] == "ipek")
        role.update(change)
        proof.write_bytes(single.encode(plan))
        target = tmp_path / label
        command(blender, "-b", "-t", "2", "--factory-startup", "--disable-autoexec", "--python-exit-code", "1",
                "--python", scripts / "build_story_game_assets_blender.py", "--", "--brief", story,
                "--output", target, "--portre-plani", proof, "--portre-onayi", digest(proof))
        return target

    stock = pack("stock")
    tracked = [story, stock / "manifest.json", stock / "karakter-ipek.glb", stock / "karakter-ipek.blend"]
    baseline = {file: digest(file) for file in tracked}
    app = (sys.executable, single.__file__)
    for label, change in (
        ("pigment", {"sac_rengi": "#9C2442"}),
        ("sculpt", {"yuz": "koseli"}),
    ):
        other = pack(label, **change)
        shared = tmp_path / f"{label}-shared"
        command(*app, "cift-uret", "--once-paket", stock, "--sonra-paket", other, "--karakter", "ipek",
                "--oyku", story, "--once-bildirim-onayi", digest(stock / "manifest.json"),
                "--sonra-bildirim-onayi", digest(other / "manifest.json"), "--cikti", shared)
        common = ("--cift", shared, "--cift-onayi", digest(shared / material.pair.PAIR_RECEIPT),
                  "--once-paket", stock, "--sonra-paket", other, "--oyku", story)
        report = tmp_path / f"{label}-report"
        command(*app, "malzeme-uret", *common, "--cikti", report)
        moved = report.rename(tmp_path / f"{label}-moved")
        approved_report = digest(moved / material.RECEIPT)
        command(*app, "malzeme-dogrula", *common, "--inceleme", moved, "--rapor-onayi", approved_report)
        manifest = single.decode((moved / material.RECEIPT).read_bytes())
        changed = {row["kimlik"]: row for row in manifest["alanlar"] if row["degisen"]}
        if label == "sculpt":
            assert not changed
            assert not any(row["numune_farki"]["tepe"] for row in manifest["alanlar"])
            assert digest(shared / "once" / "01-on.png") != digest(shared / "sonra" / "01-on.png")
        else:
            assert set(changed) == {"hair", "brow"}
            assert all(row["degisen"] == ["renk_q"] and row["numune_farki"]["esik_ustu"] > 3900
                       for row in changed.values())
            assert changed["hair"]["numune_farki"]["once_rgb"][0] < changed["hair"]["numune_farki"]["sonra_rgb"][0]
    assert {file: digest(file) for file in tracked} == baseline
