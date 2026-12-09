"""Approved real morph target vectors, local close-up packets, and bounded review."""
from __future__ import annotations

from pathlib import Path
import shutil
import struct
import sys

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import story_portrait_review_sheets as single
import story_portrait_review_sheets_mouth as report
import story_portrait_review_sheets_mouth_values as values
from story_portrait_review_sheets_png import write_rgb
from test_story_portrait_review_sheets import digest, local, naked_glb
from test_story_portrait_review_sheets_silhouette import fake_proof

MAX = values.MAX_POINTS
SOURCE_ROLES = tuple(values.PARTS)
MEDIA = (224, 172)
BINARY_POINTS = 48


def sample_model(actor="duru", room="avlu", *, bias=0, change=lambda _: None):
    data = bytearray()

    def patch(model):
        model["meshes"] = [{}]
        model["nodes"][0]["children"] += [2, 3, 4]
        model["accessors"] = []
        model["bufferViews"] = []
        del model["buffers"][0]["byteLength"]

        def vector_set(rows):
            offset = len(data)
            data.extend(b"".join(struct.pack("<fff", *xyz) for xyz in rows))
            model["bufferViews"].append({"buffer": 0, "byteOffset": offset, "byteLength": len(rows) * 12})
            model["accessors"].append({"bufferView": len(model["bufferViews"]) - 1, "type": "VEC3",
                                        "componentType": 5126, "count": len(rows)})
            return len(model["accessors"]) - 1

        origin = vector_set([(0., 0., 0.)] * BINARY_POINTS)
        for part in SOURCE_ROLES:
            model["nodes"].append({"skin": 0, "mesh": len(model["meshes"]),
                                   "extras": {"aura_portrait_part": part, "aura_dialogue_part": part}})
            targets = [{"POSITION": vector_set([
                (.001 + (.0001 if i < 24 else 0), .0005 * (1 + j), -.001 - bias * .0001)
                for i in range(BINARY_POINTS)])} for j in range(len(values.POSES) + 1)]
            model["meshes"].append({"extras": {"targetNames": ["Gülümseme", *values.POSES.values()]},
                                    "primitives": [{"attributes": {"POSITION": origin}, "targets": targets}]})
        model["buffers"][0]["byteLength"] = len(data)
        change(model)

    carrier = naked_glb(actor, room, patch)
    json_size = struct.unpack_from("<I", carrier, 12)[0]
    body = carrier[20:20 + json_size]
    return (struct.pack("<4sIIII", b"glTF", 2, 28 + json_size + len(data), json_size, 0x4E4F534A) + body +
            struct.pack("<I4s", len(data), b"BIN\0") + data)


def test_portable_world_axis_conversion_source_value_not_accessor_metadata():
    data = sample_model(change=lambda d: d["accessors"][2].update(max=[9., 9., 9.], min=[9., 9., 9.]))
    got = values.source_values(data)
    assert set(got) == set(values.PARTS)
    assert got["lip-upper"]["a"] == [(11, 10, 10)] * 24 + [(10, 10, 10)] * 24
    assert got["lip-seam"]["m"][0] == (11, 10, 35)


@pytest.mark.parametrize(("alter", "message"), [
    (lambda d: d["nodes"][2]["extras"].update(aura_dialogue_part="foreign"), "doğru portre"),
    (lambda d: d["nodes"][3].update(skin=True), "doğru portre"),
    (lambda d: d["nodes"][4]["extras"].update(aura_portrait_part="face"), "doğru portre"),
    (lambda d: d["nodes"][4]["extras"].clear(), "diyalog ağı gerekli"),
    (lambda d: d["meshes"][1]["extras"]["targetNames"].reverse(), "ağız anahtarları"),
    (lambda d: d["meshes"][1]["primitives"].append({}), "tek ağ"),
    (lambda d: d["meshes"][1]["primitives"][0]["attributes"].update(POSITION=True), "köşeleri"),
    (lambda d: d["meshes"][1]["primitives"][0]["targets"][1].update(POSITION=-1), "yer değiştirme"),
    (lambda d: d["accessors"][0].update(count=MAX + 1), "bütçesi"),
    (lambda d: d["accessors"][2].update(componentType=5125), "f32 VEC3"),
    (lambda d: d["accessors"][2].update(count=BINARY_POINTS + 1), "f32 VEC3"),
    (lambda d: d["accessors"][2].update(byteOffset=3), "ikili bölümü"),
    (lambda d: d["bufferViews"][2].update(byteLength=3), "ikili bölümü"),
    (lambda d: d["bufferViews"][2].update(byteStride=16), "f32 VEC3"),
    (lambda d: d["bufferViews"][2].update(buffer=1), "f32 VEC3"),
])
def test_bad_sparse_or_unbound_morph_never_claims_geometry(alter, message):
    with pytest.raises(ValueError, match=message):
        values.source_values(sample_model(change=alter))


def test_measured_vectors_verify_each_signed_sample_not_just_magnitude():
    ready = [(5, 6, 8)] * 22 + [(0, 0, 0)] * 26
    origin = [(.0, .0, .0)] * len(ready)
    moved = [tuple(x / 10_000 for x in row) for row in ready]
    data = values.vector_blob(origin, moved)
    assert values.read_vectors(data) == ready
    assert values.vector_stats(data, ready) == {
        "nokta": 48, "hareketli": 22, "ortanca_q": 0, "tepe_q": 11,
        "en_az_q": [0, 0, 0], "en_cok_q": [5, 6, 8]}
    flipped = [(-x, y, z) for x, y, z in ready]
    assert [values.magnitude(row) for row in flipped] == [values.magnitude(row) for row in ready]
    with pytest.raises(ValueError, match="işaretli vektörleri"):
        values.vector_stats(b"".join(values.RECORD.pack(*v) for v in flipped), ready)
    changed = ready.copy()
    changed[0] = (5, 6, 9)
    assert values.vector_stats(data, changed)["tepe_q"] == 11  # float→int rounding
    changed[0] = (5, 6, 10)
    with pytest.raises(ValueError, match="işaretli vektörleri"):
        values.vector_stats(data, changed)
    with pytest.raises(ValueError, match="izinli eksen"):
        values.read_vectors(values.RECORD.pack(501, 0, 0) * len(ready))
    with pytest.raises(ValueError, match="izinli boyutta"):
        values.read_vectors(data[:-1])
    with pytest.raises(ValueError, match="yerel sınırların"):
        values.quantize_delta([float("nan"), 0, 0])


def fixed_boxes():
    return [[[-34_000, -112_000, 1_351_000], [33_000, -76_000, 1_382_000]],
            [[-35_500, -101_000, 1_349_000], [34_000, -70_000, 1_388_000]]]


def test_common_crop_preserves_shared_scale_and_refuses_fake_offset():
    boxes = fixed_boxes()
    settings = [0, -18000, 1_467_000]
    crop = values.crop_quantized(boxes, settings)
    assert crop["hedef_um"] == [-750, -91000, 1_368_500]
    assert crop["olcek_um"] == 117725
    assert values.crop_quantized(list(reversed(boxes)), settings) == crop
    boxes[1][0][2] = 149000
    with pytest.raises(ValueError, match="baş bölgesi"):
        values.crop_quantized(boxes, settings)


@pytest.fixture
def editions(local, tmp_path):
    package, story, actor, first = local
    alternate = tmp_path / "edition-alternate"
    shutil.copytree(package, alternate)
    result = []
    for root, item, bias in ((package, first, 0), (alternate, single.decode(single.encode(first)), 9)):
        selected = next(row for row in item["characters"] if row["id"] == actor["id"])
        raw = sample_model(actor["id"], actor["location"], bias=bias)
        (root / selected["files"]["glb"]["file"]).write_bytes(raw)
        selected["files"]["glb"].update(bytes=len(raw), sha256=single.sha(raw))
        manifest = root / "manifest.json"
        manifest.write_bytes(single.encode(item))
        result.append(single.select(root, actor["id"], digest(manifest), story))
    return result


def synthetic_frame(delta):
    w, h = MEDIA
    rows = [bytes(c for x in range(w) for c in ((x // 3 + delta) % 255, y % 255, 60)) for y in range(h)]
    return write_rgb(rows, w, h)


def fake_native(args, exe, profile, timeout, marker):
    flag, before, after, actor, proof, dest = args
    assert flag == "--agiz" and actor == "duru" and exe == "not-started"
    assert marker == b"AURA_PORTRE_AGIZ_OK" and timeout == 150
    dest = Path(dest)
    assert dest.parent == Path(before).parent == Path(after).parent == Path(proof).parent == profile.parent
    calibration = single.decode(Path(proof).read_bytes())
    bounds = fixed_boxes()
    crop = values.crop_quantized(bounds, calibration["hedef_um"])
    (dest / "olcum.json").write_bytes(single.encode({"kutular_um": bounds, **crop}))
    for side, path in zip(values.SIDES, (Path(before), Path(after)), strict=True):
        parsed = values.source_values(path.read_bytes())
        for i, pose in enumerate(values.POSE):
            (dest / values.image_name(side, pose)).write_bytes(synthetic_frame(i * 6))
            if pose != "dinlen":
                for role in SOURCE_ROLES:
                    raw = b"".join(values.RECORD.pack(*v) for v in parsed[role][pose])
                    (dest / values.vector_name(side, pose, role)).write_bytes(raw)


@pytest.fixture
def input_args(editions, tmp_path, monkeypatch):
    folder, approval, _ = fake_proof(tmp_path, editions, monkeypatch)
    first, last = editions
    args = (folder, approval, first.paths[0].parent, last.paths[0].parent, first.paths[1])
    monkeypatch.setattr(single, "blender_run", fake_native)
    return args


@pytest.fixture
def artifact(input_args, tmp_path):
    root = tmp_path / "artifacts"
    approval = report.publish(*input_args, root, "not-started")
    assert approval == digest(root / report.RECEIPT)
    return root, approval


def test_relocated_true_pose_verification_does_not_run_renderer(artifact, input_args, tmp_path, monkeypatch):
    target, approval = artifact
    moved = target.rename(tmp_path / "tasindi")
    monkeypatch.setattr(single, "blender_run", lambda *_: pytest.fail("offline renderer started"))
    output = report.verify(moved, approval, *input_args)
    assert [row["kimlik"] for row in output["bicimler"]] == ["dinlen", "a", "e", "m"]
    assert {side for side in values.SIDES if output["bicimler"][0][side]["aglar"]} == set()
    assert output["bicimler"][3]["once"]["aglar"]["lip-upper"]["nokta"] == BINARY_POINTS
    assert output["bicimler"][1]["once"]["aglar"]["lip-upper"]["tepe_q"] < output["bicimler"][1]["sonra"]["aglar"]["lip-upper"]["tepe_q"]
    html = (moved / report.INDEX).read_text()
    assert "default-src 'none'" in html and "dudak eşleme zamanlamasını" in html
    assert len(list(moved.iterdir())) == 28


@pytest.mark.parametrize("forge", ["source", "signed", "sample-count", "crop-transform", "wrong-index", "unsafe-file"])
def test_tampering_report_and_rehashing_does_not_attest_unsourced_result(artifact, input_args, forge):
    target, approval = artifact
    path = target / report.RECEIPT
    doc = single.decode(path.read_bytes())
    first = doc["bicimler"][1]["once"]["aglar"]["lip-upper"]
    if forge == "source":
        doc["once_glb_sha256"] = "0" * 64
    elif forge == "signed":
        rawpath = target / first["vektor"]["dosya"]
        vectors = values.read_vectors(rawpath.read_bytes())
        raw = b"".join(values.RECORD.pack(-x, y, z) for x, y, z in vectors)
        rawpath.write_bytes(raw)
        first["vektor"]["sha256"] = single.sha(raw)
    elif forge == "sample-count":
        first["hareketli"] += 1
    elif forge == "crop-transform":
        doc["kadraj"]["hedef_um"][0] += 12
    elif forge == "wrong-index":
        (target / report.INDEX).write_bytes(b"<script>alert(1)</script>")
    else:
        first["vektor"]["dosya"] = "../disk.i16"
    path.write_bytes(single.encode(doc))
    with pytest.raises(ValueError):
        report.verify(target, digest(path), *input_args)


@pytest.mark.parametrize("finding", ["same-edition", "missing-pair-approval", "target-inside-pair", "source-mutates"])
def test_publish_never_delivers_on_failed_exact_approval(input_args, tmp_path, monkeypatch, finding):
    params = list(input_args)
    target = tmp_path / "must-not-exist"
    if finding == "same-edition":
        params[3] = params[2]
    elif finding == "missing-pair-approval":
        params[1] = "d" * 64
    elif finding == "target-inside-pair":
        target = params[0] / "must-not-exist"
    else:
        def mutate(*args):
            fake_native(*args)
            p, = params[2].glob("karakter-*.blend")
            p.write_bytes(p.read_bytes() + b" unexpectedly modified")
        monkeypatch.setattr(single, "blender_run", mutate)
    with pytest.raises(ValueError):
        report.publish(*params, target, "not-started")
    assert not target.exists()


def test_real_approved_editable_blender_poses_when_enabled(tmp_path):
    import os
    from subprocess import run

    blender = shutil.which("blender")
    if os.environ.get("AURA_RUN_PORTRE_AGIZ_BLENDER") != "1" or not blender:
        pytest.skip("Set AURA_RUN_PORTRE_AGIZ_BLENDER=1 with local Blender installed.")
    scripts = Path(single.__file__).parent
    fixtures = Path(__file__).with_name("fixtures")
    story = fixtures / "son-seferin-isigi.json"
    dialogue = fixtures / "son-seferin-diyalogu.json"
    app = (sys.executable, single.__file__)
    initial = single.decode((fixtures / "son-seferin-portreleri.json").read_bytes())

    def cli(*args):
        execution = run([str(a) for a in args], capture_output=True, timeout=165)
        assert not execution.returncode, (execution.stderr + execution.stdout)[-5000:].decode(errors="replace")

    def author(label, **change):
        proof = tmp_path / f"{label}.json"
        request = single.decode(single.encode(initial))
        actor = next(a for a in request["portreler"] if a["karakter"] == "ipek")
        actor.update(change)
        proof.write_bytes(single.encode(request))
        target = tmp_path / label
        cli(blender, "-b", "-t", "2", "--factory-startup", "--disable-autoexec", "--python-exit-code", "1",
            "--python", scripts / "build_story_game_assets_blender.py", "--", "--brief", story,
            "--output", target, "--portre-plani", proof, "--portre-onayi", digest(proof),
            "--diyalog-plani", dialogue, "--diyalog-onayi", digest(dialogue))
        return target

    stock = author("stock")
    tracked = [story, dialogue, stock / "manifest.json", stock / "karakter-ipek.glb", stock / "karakter-ipek.blend"]
    baseline = {file: digest(file) for file in tracked}
    for control, changes in (("sculpt", {"yuz": "koseli"}), ("pigment", {"sac_rengi": "#9C2442"})):
        updated = author(control, **changes)
        pair = tmp_path / f"{control}-pair"
        cli(*app, "cift-uret", "--once-paket", stock, "--sonra-paket", updated, "--karakter", "ipek", "--oyku", story,
            "--once-bildirim-onayi", digest(stock / "manifest.json"),
            "--sonra-bildirim-onayi", digest(updated / "manifest.json"), "--cikti", pair)
        args = ("--cift", pair, "--cift-onayi", digest(pair / report.pair.PAIR_RECEIPT),
                "--once-paket", stock, "--sonra-paket", updated, "--oyku", story)
        produced = tmp_path / f"{control}-mouth"
        cli(*app, "agiz-uret", *args, "--cikti", produced)
        relocated = produced.rename(tmp_path / f"{control}-relocated")
        cli(*app, "agiz-dogrula", *args, "--inceleme", relocated, "--rapor-onayi", digest(relocated / report.RECEIPT))
        manifest = single.decode((relocated / report.RECEIPT).read_bytes())
        assert digest(relocated / "once-a.png") != digest(relocated / "once-m.png")
        for pose in manifest["bicimler"][1:]:
            before = pose["once"]["aglar"]
            after = pose["sonra"]["aglar"]
            for role in before:
                assert before[role]["hareketli"] > 0
                equivalent = before[role]["vektor"]["sha256"] == after[role]["vektor"]["sha256"]
                assert equivalent == (control == "pigment")
        if control == "sculpt":
            e_shape = next(pose for pose in manifest["bicimler"] if pose["kimlik"] == "e")
            assert e_shape["once"]["aglar"]["lip-upper"]["tepe_q"] > e_shape["sonra"]["aglar"]["lip-upper"]["tepe_q"]
    assert {file: digest(file) for file in tracked} == baseline
