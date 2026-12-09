"""Synthetic binary mutations cover the invariant; real Derin is exercised offline too."""
import copy
import json
from pathlib import Path
import struct
import sys
from unittest.mock import patch

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import story_actor_recipe_preflight as prior
import story_actor_hair_revision_evidence as art
from test_story_actor_recipe_review_handoff import NARRATIVE, png_bytes


def pairs(points):
    return [min(p[axis] for p in points) for axis in range(3)], [
        max(p[axis] for p in points) for axis in range(3)
    ]


def mock_glb(doc, binary):
    body = json.dumps(doc, separators=(",", ":"), ensure_ascii=False).encode()
    body += b" " * (-len(body) % 4)
    binary += b"\0" * (-len(binary) % 4)
    return (struct.pack("<4sIIII", b"glTF", 2, 28 + len(body) + len(binary), len(body), 0x4e4f534a)
            + body + struct.pack("<II", len(binary), 0x004e4942) + binary)


class Sample:
    def __init__(self):
        self.items = [(x / 20, x / 27, x / 34) for x in range(10)]
        self.doc = {
            "asset": {"version": "2.0"}, "nodes": [{"name": art.HAIR_NODE, "mesh": 0}],
            "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1}, "indices": 2}]}],
            "accessors": [], "bufferViews": [
                {"buffer": 0, "byteOffset": 8, "byteLength": 120, "target": 34962},
                {"buffer": 0, "byteOffset": 136, "byteLength": 24, "target": 34962},
                {"buffer": 0, "byteOffset": 164, "byteLength": 12, "target": 34963},
            ], "buffers": [{"byteLength": 200}], "images": [], "skins": [], "samplers": [],
            "materials": [{"name": "Özgün malzeme"}],
        }

    def encode(self, moves=(), change=None, outside=None):
        data = bytearray(b"b" * 200)
        for x, point in enumerate(self.items):
            struct.pack_into("<fff", data, x * 12 + 8, *point)
        for number, displacement in moves:
            offset = 8 + 12 * number
            x, y, z = struct.unpack_from("<fff", data, offset)
            struct.pack_into("<fff", data, offset, x + displacement, y, z)
        if outside is not None:
            data[outside] ^= 1
        doc = copy.deepcopy(self.doc)
        low, high = pairs(list(struct.iter_unpack("<fff", data[8:128])))
        doc["accessors"] = [
            {"count": 10, "componentType": 5126, "type": "VEC3", "bufferView": 0, "min": low, "max": high},
            {"count": 2, "componentType": 5126, "type": "VEC3", "bufferView": 1},
            {"count": 6, "componentType": 5123, "type": "SCALAR", "bufferView": 2},
        ]
        if change:
            change(doc)
        return mock_glb(doc, bytes(data))


@pytest.fixture
def sample(monkeypatch):
    s = Sample()
    # Full-scene structural policy is separately covered by the pinned
    # native fixture. The pair logic below sees real glTF framing and bytes.
    monkeypatch.setattr(art, "linked_scene", lambda doc, body: {"same": True})
    return s


def test_exact_position_only_edit_preserves_remaining_bytes(sample):
    first = sample.encode()
    changed = sample.encode(moves=[(0, .001), (6, -.0015)])
    result = art.compare_embedded_positions(first, changed)
    assert result == {"konum_erisim_indisi": 0, "konumlar": 10, "korunan_ikili_bayt": 80,
                      "tasinan_konumlar": 2, "azami_hareket_mm": pytest.approx(1.5, abs=.0001)}
    backwards = art.compare_embedded_positions(changed, first)
    assert result == backwards


@pytest.mark.parametrize("index", [0, 7, 128, 132, 139, 165, 195, 199])
def test_rejects_all_unrelated_binary_changes(sample, index):
    with pytest.raises(ValueError, match="dışındaki ikili GLB"):
        art.compare_embedded_positions(sample.encode(), sample.encode(moves=[(2, .001)], outside=index))


@pytest.mark.parametrize(("changes", "message"), [
    ([], "Hiç nokta"),
    ([(2, .0031)], "üç milimetre"),
    ([(2, 100)], "yerel karakter ölçeğinde"),
    ([(x, .0001) for x in range(4)], "düzeltmesi sınırı"),
])
def test_limits_final_geometry(sample, changes, message):
    with pytest.raises(ValueError, match=message):
        art.compare_embedded_positions(sample.encode(), sample.encode(moves=changes))


@pytest.mark.parametrize(("change", "message"), [
    (lambda d: d["materials"][0].update(name="Başka"), "sahne bildirimi"),
    (lambda d: d["nodes"][0].update(extras={"note": "new"}), "sahne bildirimi"),
    (lambda d: d["accessors"][0].update(max=[9, 9, 9]), "gerçek noktalardan"),
    (lambda d: d["accessors"][0].update(byteOffset=4), "32 bit üçlü"),
    (lambda d: d["bufferViews"][1].update(byteOffset=124), "örtüşemez"),
    (lambda d: d["bufferViews"][0].update(byteLength=124), "ayrılmış tek ikili alanı"),
    (lambda d: d["accessors"][1].update(bufferView=0), "başka erişim"),
    (lambda d: d["accessors"][1].update(sparse={"values": {"bufferView": 0}}), "başka erişim"),
    (lambda d: d["images"].append({"bufferView": 0, "mimeType": "image/png"}), "doku bağlanamaz"),
    (lambda d: d["skins"].append({"inverseBindMatrices": 0}), "kemik matrisi"),
    (lambda d: d["meshes"][0]["primitives"][0]["attributes"].update(NORMAL=0), "başka bir yüzey kanalı"),
    (lambda d: d["meshes"][0]["primitives"][0].update(indices=0), "indis veya mimik"),
    (lambda d: d["meshes"][0]["primitives"][0].update(targets=[{"POSITION": 0}]), "indis veya mimik"),
])
def test_rejects_aliases_bounds_changes_and_other_tables(sample, change, message):
    with pytest.raises(ValueError, match=message):
        art.compare_embedded_positions(sample.encode(), sample.encode(moves=[(2, .001)], change=change))


def make_bundle(path, glb, png, *, story=NARRATIVE, change=None):
    path.mkdir()
    entries = {}
    for key, leaf, body in (
        ("blend", "karakter.blend", b"synthetic shape"),
        ("glb", "karakter.glb", glb),
        ("goruntu", "karakter.png", png),
    ):
        (path / leaf).write_bytes(body)
        entries[key] = {"dosya": leaf, "bayt": len(body), "sha256": prior.digest(body)}
    w, h = prior.still_dimensions(png)
    entries["goruntu"].update(genislik=w, yukseklik=h)
    (path / "oyku.json").write_bytes(prior.encode(story))
    story_sha = prior.digest((path / "oyku.json").read_bytes())
    doc = {"surum": 1, "profil": "tek-karakter-yerel-teslim-1", "karakter": prior.ACTOR,
           "oyku_sha256": story_sha, "dosyalar": entries}
    if change:
        change(doc)
    (path / art.BROWSER_LEAF).write_bytes(prior.encode(doc))
    return prior.digest(prior.encode(doc)), story_sha


def test_explicit_pins_no_writes_processes_or_network(tmp_path, sample, monkeypatch, capsys):
    monkeypatch.setattr(art, "blender_blocks", lambda data: None)
    a, b = tmp_path / "earlier", tmp_path / "later"
    old, story = make_bundle(a, sample.encode(), png_bytes())
    new, _ = make_bundle(b, sample.encode(moves=[(1, .001)]), png_bytes(pixels=b"abcdef"))
    prior_bytes = {p: p.read_bytes() for p in tmp_path.rglob("*") if p.is_file()}
    with patch("subprocess.Popen", side_effect=AssertionError("unexpected launcher")), \
         patch("socket.socket", side_effect=AssertionError("unexpected network")):
        result = art.compare_deliveries(a, b, old, new, story)
        assert result["uretim_yetkisi"] is False
        assert result["blender_icerigi_karsilastirilmadi"] is True
        assert result["kamera_ve_kalite_dogrulanmadi"] is True
        assert result["onceki"]["bildirim_sha256"] == old
        assert result["sonraki"]["bildirim_sha256"] == new
        assert result["goruntu_olculeri"] == {"genislik": 2, "yukseklik": 1}
        assert result["glb_konum_farki"]["tasinan_konumlar"] == 1
        monkeypatch.setattr(sys, "argv", ["hair", "--onceki", str(a), "--sonraki", str(b),
            "--onceki-iz", old, "--sonraki-iz", new, "--oyku-iz", story])
        art.main()
        assert capsys.readouterr().out.encode() == prior.encode(result)
    assert {p: p.read_bytes() for p in prior_bytes} == prior_bytes

    with pytest.raises(ValueError, match="ayrı olmalı"):
        art.compare_deliveries(a, a, old, new, story)
    with pytest.raises(ValueError, match="ayrı kayıtlı izleri"):
        art.compare_deliveries(a, b, old, old, story)
    with pytest.raises(ValueError, match="belgenin izi"):
        art.compare_deliveries(a, b, new, old, story)
    with pytest.raises(ValueError, match="öykü iziyle"):
        art.compare_deliveries(a, b, old, new, "e" * 64)
    (b / "karakter.glb").write_bytes(sample.encode(moves=[(2, .0015)]))
    with pytest.raises(ValueError, match="bildirimdeki izlerle"):
        art.compare_deliveries(a, b, old, new, story)


def test_same_pixels_and_wrong_story_cannot_be_called_a_visual_revision(tmp_path, sample, monkeypatch):
    monkeypatch.setattr(art, "blender_blocks", lambda data: None)
    a, b, c = tmp_path / "old", tmp_path / "same", tmp_path / "wrong"
    old, story = make_bundle(a, sample.encode(), png_bytes(level=1))
    new, _ = make_bundle(b, sample.encode(moves=[(2, .001)]), png_bytes(level=9))
    with pytest.raises(ValueError, match="görüntüleri aynı"):
        art.compare_deliveries(a, b, old, new, story)
    other = copy.deepcopy(NARRATIVE)
    other["title"] = "Düzenlenmiş başka öykü"
    strange, _ = make_bundle(c, sample.encode(moves=[(2, .001)]), png_bytes(pixels=b"abcdef"), story=other)
    with pytest.raises(ValueError, match="öykü iziyle"):
        art.compare_deliveries(a, c, old, strange, story)
    link = tmp_path / "linked"
    link.symlink_to(b, target_is_directory=True)
    with pytest.raises(ValueError, match="yeniden yönlendirme"):
        art.compare_deliveries(a, link, old, new, story)
