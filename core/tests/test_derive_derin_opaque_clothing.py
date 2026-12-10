"""Both exact offline clothing-only stamps are paired and separately defended."""
from __future__ import annotations

from copy import deepcopy
from dataclasses import replace
from pathlib import Path
import struct
import sys
import zlib

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import derive_derin_opaque_clothing as cloth
from story_actor_recipe_preflight import ACTOR, digest, encode


def chunk(kind, raw):
    body = kind + raw
    return struct.pack(">I", len(raw)) + body + struct.pack(">I", zlib.crc32(body))


def png(size, *, alpha=255, transparent_metadata=False):
    row = b"\0" + bytes([41, 58, 69, 255]) * size
    last = row[:-1] + bytes([alpha])
    rgba = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
            + (chunk(b"tRNS", b"\0\0\0\0\0\0") if transparent_metadata else b"")
            + chunk(b"IDAT", zlib.compress(row * (size - 1) + last, 1)) + chunk(b"IEND", b""))
    return rgba


class Case:
    def __init__(self):
        blocks = png(1024), png(2048)
        self.binary = b"".join(x + b"\0" * (-len(x) % 4) for x in blocks)
        self.doc = {"asset": {"version": "2.0"}, "materials": [], "nodes": [], "meshes": [],
                    "textures": [], "images": [], "bufferViews": [], "buffers": [{"byteLength": len(self.binary)}]}
        self.profiles = []
        offset = 0
        for i, (profile, data) in enumerate(zip(cloth.SURFACES, blocks, strict=True)):
            self.profiles.append(replace(profile, index=i, atlas=digest(data)))
            self.doc["materials"].append({"name": cloth.ROLE + "." + profile.mesh, "alphaMode": "BLEND",
                "doubleSided": True, "pbrMetallicRoughness": {"baseColorTexture": {"index": i}}})
            self.doc["nodes"].append({"name": "Kapsam " + str(i), "mesh": i})
            self.doc["meshes"].append({"name": profile.mesh, "primitives": [{"attributes": {"POSITION": 0}, "material": i}]})
            self.doc["textures"].append({"source": i})
            self.doc["images"].append({"mimeType": "image/png", "bufferView": i})
            self.doc["bufferViews"].append({"buffer": 0, "byteOffset": offset, "byteLength": len(data)})
            offset += len(data) + (-len(data) % 4)
        self.doc["materials"].extend([
            {"name": "Korunan saç", "alphaMode": "BLEND"}, {"name": "Korunan cilt", "alphaMode": "OPAQUE"},
            {"name": "Korunan kirpik", "alphaMode": "MASK", "alphaCutoff": .51},
            {"name": "Korunan diş", "alphaMode": "BLEND"}, {"name": "Korunan dil", "alphaMode": "BLEND"},
        ])

    def glb(self, revised=False, mutate=None):
        d = deepcopy(self.doc)
        raw = bytearray(self.binary)
        if revised:
            for profile in self.profiles:
                d["materials"][profile.index]["alphaMode"] = "OPAQUE"
        if mutate:
            mutate(d, raw)
        return cloth._compile(d, raw)

    def receipt(self, revised=False, actor=ACTOR):
        model = self.glb(revised)
        return encode({"surum": 1, "profil": "tek-karakter-yerel-teslim-1", "karakter": actor,
                       "oyku_sha256": "f" * 64,
                       "dosyalar": {"glb": {"dosya": cloth.FILE, "bayt": len(model), "sha256": digest(model)},
                                   "blend": {"dosya": "karakter.blend", "sha256": "a" * 64, "bayt": 3},
                                   "goruntu": {"dosya": "karakter.png", "sha256": "b" * 64, "bayt": 3,
                                               "genislik": 850, "yukseklik": 850}}})


@pytest.fixture
def case(monkeypatch):
    fx = Case()
    monkeypatch.setattr(cloth, "SURFACES", tuple(fx.profiles))
    monkeypatch.setattr(cloth, "linked_scene", lambda d, data: (len(d["nodes"]), len(data)))
    monkeypatch.setattr(cloth, "SOURCE_SHA", digest(fx.glb()))
    monkeypatch.setattr(cloth, "RESULT_SHA", digest(fx.glb(True)))
    monkeypatch.setattr(cloth, "LENGTH", len(fx.glb()))
    monkeypatch.setattr(cloth, "RESULT_LENGTH", len(fx.glb(True)))
    monkeypatch.setattr(cloth, "SOURCE_RECEIPT_SHA", digest(fx.receipt()))
    monkeypatch.setattr(cloth, "RESULT_RECEIPT_SHA", digest(fx.receipt(True)))
    return fx


def test_exact_glb_only_edits_two_material_modes(case):
    after, report = cloth.derive(case.glb())
    assert after == case.glb(True)
    assert report["degismeyen_ikili_bayt"] == len(case.binary)
    assert [r["opak_piksel"] for r in report["yuzeyler"]] == [1024**2, 2048**2]
    assert [r["yuzey"] for r in report["yuzeyler"]] == ["Ayakkabı", "Giysi"]
    assert report["uretim_yetkisi"] is False
    assert report["donanim_hizi_olculmedi"] is True
    assert report["blender_kaynagi_degismedi"] is True


@pytest.mark.parametrize("mutate", [
    lambda d, b: d["materials"][2].update(alphaMode="OPAQUE"),
    lambda d, b: d["materials"][4].update(alphaCutoff=.49),
    lambda d, b: d["materials"][0].update(doubleSided=False),
    lambda d, b: d["materials"][1].update(alphaMode="BLEND"),
    lambda d, b: d["materials"][0].update(alphaMode="MASK"),
    lambda d, b: d["materials"][0].update(extensions={"KHR_materials_transmission": {"transmissionFactor": 1}}),
    lambda d, b: d["materials"][0]["pbrMetallicRoughness"].update(baseColorFactor=[1, 1, 1, .9]),
    lambda d, b: d["materials"][0]["pbrMetallicRoughness"]["baseColorTexture"].update(textureExtension={}),
    lambda d, b: d["meshes"][0]["primitives"][0]["attributes"].update(COLOR_0=1),
    lambda d, b: d["meshes"][0]["primitives"][0].update(targets=[{"POSITION": 0}]),
    lambda d, b: d["meshes"][0]["primitives"].append({"attributes": {"NORMAL": 0}, "material": 1}),
    lambda d, b: d["nodes"].append(dict(d["nodes"][0])),
    lambda d, b: d["materials"].append(dict(d["materials"][0])),
    lambda d, b: d["textures"][0].update(extensions={"KHR_texture_basisu": {"source": 1}}),
    lambda d, b: d["images"][0].update(uri="outside.png"),
    lambda d, b: d["bufferViews"][0].update(byteOffset=-1),
    lambda d, b: d["bufferViews"][0].update(byteLength=len(b) + 1),
    lambda d, b: d["meshes"][0].update(name="Başka ağ"),
    lambda d, b: b.__setitem__(len(b) - 1, b[-1] ^ 1),
])
def test_witness_rejects_all_third_surface_geometry_and_alpha_changes(case, mutate, monkeypatch):
    # Wrong JSON outside the two properties should fail even if each selected
    # atlas is perfectly opaque; earlier real decode is tested separately.
    monkeypatch.setattr(cloth, "opaque_pixel_count", lambda _, width: width**2)
    with pytest.raises(ValueError):
        cloth.compare_clothing_change(case.glb(), case.glb(True, mutate))


@pytest.mark.parametrize("width", [1024, 2048])
def test_fully_opaque_atlas_still_rejects_single_last_pixel_transparency(width):
    assert cloth.opaque_pixel_count(png(width), width) == width**2
    with pytest.raises(ValueError, match="saydam"):
        cloth.opaque_pixel_count(png(width, alpha=254), width)
    with pytest.raises(ValueError):
        cloth.opaque_pixel_count(png(width, transparent_metadata=True), width)
    with pytest.raises(ValueError, match="ölçüsünde"):
        cloth.opaque_pixel_count(png(width), 2048 if width == 1024 else 1024)


def test_pins_are_enforced_before_output_is_published(case, monkeypatch):
    with pytest.raises(ValueError, match="Önce doğrulanmış"):
        cloth.derive(case.glb(True))
    monkeypatch.setattr(cloth, "RESULT_SHA", "c" * 64)
    with pytest.raises(ValueError, match="Çıktı denetlenen"):
        cloth.derive(case.glb())


def test_prevalidated_receipt_and_model_are_written_to_an_independent_folder(case, tmp_path):
    original, out = tmp_path / "original", tmp_path / "out"
    original.mkdir()
    out.mkdir()
    model, receipt = original / cloth.FILE, original / cloth.BROWSER_LEAF
    model.write_bytes(case.glb())
    receipt.write_bytes(case.receipt())
    result = cloth.save_new(model, out, receipt)
    assert model.read_bytes() == case.glb()
    assert receipt.read_bytes() == case.receipt()
    assert (out / cloth.FILE).read_bytes() == case.glb(True)
    assert (out / cloth.BROWSER_LEAF).read_bytes() == case.receipt(True)
    assert result["inceleme_belgesi_sha256"] == cloth.RESULT_RECEIPT_SHA
    assert {p.name for p in out.iterdir()} == {cloth.FILE, cloth.BROWSER_LEAF}
    with pytest.raises(ValueError, match="boş"):
        cloth.save_new(model, out, receipt)
    with pytest.raises(ValueError, match="ayrı"):
        cloth.save_new(model, original, receipt)


def test_wrong_or_out_of_scope_receipt_cannot_leave_either_output(case, tmp_path):
    original, out, separate = (tmp_path / name for name in ("in", "out", "aside"))
    for d in (original, out, separate):
        d.mkdir()
    model = original / cloth.FILE
    model.write_bytes(case.glb())
    outside = separate / cloth.BROWSER_LEAF
    outside.write_bytes(case.receipt())
    with pytest.raises(ValueError, match="aynı klasörde"):
        cloth.save_new(model, out, outside)
    bad = original / cloth.BROWSER_LEAF
    bad.write_bytes(case.receipt(actor="baska"))
    with pytest.raises(ValueError, match="izi eşleşmiyor"):
        cloth.save_new(model, out, bad)
    assert not list(out.iterdir())


def test_staged_file_can_never_overwrite_an_existing_name(tmp_path):
    dest = tmp_path / "karakter.glb"
    dest.write_bytes(b"keep this")
    with pytest.raises(FileExistsError):
        cloth.write_complete(tmp_path, dest.name, b"new", digest(b"new"))
    assert dest.read_bytes() == b"keep this"
    with pytest.raises(ValueError, match="tam izi"):
        cloth.write_complete(tmp_path, "second", b"new", "0" * 64)
    assert list(tmp_path.iterdir()) == [dest]
