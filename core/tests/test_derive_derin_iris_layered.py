"""One reviewed eye export is reproduced without silently rewriting the actor."""
from pathlib import Path
import struct
import sys
import zlib

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import derive_derin_iris_layered as iris
from story_actor_recipe_preflight import digest


def surfaces():
    # Deliberately artificial connected strips: the test verifies the
    # partition and preserved original indexing, not anatomical authenticity.
    vertices = []
    faces = []
    inner_expected = []
    shell_expected = []
    for side in (-1, 1):
        for count, triangles, depth in ((256, 490, .133), (276, 530, .131)):
            start = len(vertices)
            vertices.extend((side * (.022 + i * .000011), 1.503 + (i % 7) * .0005, depth)
                            for i in range(count))
            row = [(start, start + i, start + i + 1) for i in range(1, count - 1)]
            row += [(start + i + 1, start + i, start) for i in range(1, triangles - len(row) + 1)]
            faces += row
            (inner_expected if count == 276 else shell_expected).extend(row)
    return vertices, tuple(faces), tuple(inner_expected), tuple(shell_expected)


def test_connected_components_keep_each_original_face_tuple_and_order():
    vertices, faces, inner, shell = surfaces()
    found_inner, found_shell = iris.partition(vertices, faces)
    assert (found_inner, found_shell) == (inner, shell)
    assert len(found_inner) == 1060 and len(found_shell) == 980
    assert sorted(found_inner + found_shell) == sorted(faces)


def test_uv_seam_duplicates_keep_the_original_encoded_vertex_indices():
    vertices, faces, before_inner, before_shell = surfaces()
    duplicate = len(vertices)
    vertices.append(vertices[faces[0][1]])
    faces = ((faces[0][0], duplicate, faces[0][2]),) + faces[1:]
    inner, shell = iris.partition(vertices, faces)
    assert inner == before_inner
    assert shell == (faces[0],) + before_shell[1:]


@pytest.mark.parametrize("kind", ["cross", "degenerate", "index", "unused", "depth", "side"])
def test_topology_or_cornea_depth_changes_do_not_fall_back(kind):
    vertices, faces, _, _ = surfaces()
    if kind == "cross":
        a, b, _ = faces[0]
        faces += ((a, b, 256),)
    elif kind == "degenerate":
        a, _, b = faces[0]
        faces = ((a, b, b),) + faces[1:]
    elif kind == "index":
        faces = ((0, 1, len(vertices)),) + faces[1:]
    elif kind == "unused":
        vertices += [(-.02, 1.5, .15)]
    elif kind == "depth":
        vertices[0] = vertices[0][:2] + (.151,)
    else:
        vertices[0] = (.022,) + vertices[0][1:]
    with pytest.raises(ValueError):
        iris.partition(vertices, faces)


def chunk(tag, payload):
    data = tag + payload
    return struct.pack(">I", len(payload)) + data + struct.pack(">I", zlib.crc32(data))


def still(width=4):
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, width, 8, 2, 0, 0, 0)) + chunk(
        b"IDAT", zlib.compress((b"\x00" + bytes([12, 16, 20]) * width) * width)) + chunk(b"IEND", b"")


@pytest.fixture
def maps(monkeypatch, tmp_path):
    payload = still()
    names = {name: digest(payload) for name in iris.ATLAS_PINS}
    monkeypatch.setattr(iris, "ATLAS_PINS", names)
    monkeypatch.setattr(iris, "ATLAS_SIZE", 4)
    return dict.fromkeys(names, payload)


def test_required_maps_are_exact_and_never_accept_unselected_replacements(maps, monkeypatch):
    assert iris.checked_atlases(maps) is maps
    first = next(iter(maps))
    with pytest.raises(ValueError, match="yalnız üç sabit"):
        iris.checked_atlases({**maps, "other.png": still()})
    with pytest.raises(ValueError, match="izi veya boyutu"):
        iris.checked_atlases({**maps, first: still(5)})
    suspicious = {**maps, first: still(5)}
    monkeypatch.setattr(iris, "ATLAS_PINS", {k: digest(v) for k, v in suspicious.items()})
    with pytest.raises(ValueError, match="izi veya boyutu"):
        iris.checked_atlases(suspicious)


def test_append_only_populates_new_aligned_indices_and_never_changes_old_binary_prefix():
    old = bytes(range(32))
    doc = {"images": [{"source-before": 5}], "textures": [], "bufferViews": [], "materials": [], "accessors": []}
    writer = iris.AppendOnly(doc, old)
    assert writer.texture("local.png", b"fixed", 0) == 0
    assert len(writer.buf) % 4 == 0 and writer.buf[:32] == old
    source = {"attributes": {"POSITION": 4, "WEIGHTS_0": 8, "JOINTS_0": 9}, "indices": 7, "material": 5}
    updated = writer.surface(source, {"name": "new"}, [(5, 2, 8), (1, 7, 9)])
    assert updated["attributes"] == source["attributes"] and updated["attributes"] is not source["attributes"]
    access = doc["accessors"][updated["indices"]]
    view = doc["bufferViews"][access["bufferView"]]
    assert access["count"] == 6 and view["target"] == 34963
    assert struct.unpack_from("<6H", writer.buf, view["byteOffset"]) == (5, 2, 8, 1, 7, 9)
    assert bytes(writer.buf[:32]) == old


def test_wrong_actor_file_stops_before_parsing_or_accessing_optional_maps(monkeypatch):
    monkeypatch.setattr(iris, "_decoded", lambda _: pytest.fail("unknown actor must not be decoded"))
    with pytest.raises(ValueError, match="incelenmiş Derin"):
        iris.derive(b"wrong file", {})


@pytest.fixture
def folders(maps, tmp_path):
    source_dir, atlas_dir, output_dir = [tmp_path / name for name in ("onceki", "atlas", "deneme")]
    for d in (source_dir, atlas_dir, output_dir):
        d.mkdir()
    source = source_dir / iris.ORIGINAL_NAME
    source.write_bytes(b"selected read-only source")
    for k, v in maps.items():
        (atlas_dir / k).write_bytes(v)
    return source, atlas_dir, output_dir


def test_writer_uses_separate_exact_user_selection_and_preserves_input(folders, monkeypatch):
    source, atlas, out = folders
    bpy = b"immutable binary result"
    monkeypatch.setattr(iris, "derive", lambda before, a: (bpy, {"pasif": True}))
    assert iris.save_new(source, atlas, out) == {"pasif": True}
    assert [f.name for f in out.iterdir()] == [iris.OUTPUT_NAME]
    output = out / iris.OUTPUT_NAME
    assert output.read_bytes() == bpy and output.stat().st_nlink == 1
    assert source.read_bytes() == b"selected read-only source"
    with pytest.raises(ValueError, match="boş çıktı"):
        iris.save_new(source, atlas, out)
    assert output.read_bytes() == bpy


def test_writer_refuses_linked_source_or_an_extra_atlas_and_writes_nothing(folders, monkeypatch):
    source, atlas, out = folders
    monkeypatch.setattr(iris, "derive", lambda *_: pytest.fail("invalid inputs must not produce"))
    unselected = atlas / "extra"
    unselected.write_text("unselected")
    with pytest.raises(ValueError, match="yalnız seçili"):
        iris.save_new(source, atlas, out)
    unselected.unlink()
    real = source.with_name("unchanged")
    source.rename(real)
    source.symlink_to(real)
    with pytest.raises(ValueError, match="normal, tek bağlantılı"):
        iris.save_new(source, atlas, out)
    assert not list(out.iterdir())


def test_concurrent_target_is_not_overwritten_and_staging_file_is_removed(folders, monkeypatch):
    source, atlas, out = folders
    monkeypatch.setattr(iris, "derive", lambda *_: (b"new output", {}))
    link = iris.os.link
    raced = out / iris.OUTPUT_NAME

    def appear(selected, dest, **kwargs):
        raced.write_bytes(b"existing output")
        return link(selected, dest, **kwargs)

    monkeypatch.setattr(iris.os, "link", appear)
    with pytest.raises(FileExistsError):
        iris.save_new(source, atlas, out)
    assert raced.read_bytes() == b"existing output"
    assert list(out.iterdir()) == [raced]
