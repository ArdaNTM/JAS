"""Validate batch lineage, unique real geometry, and optional Blender reopen."""
import copy
import hashlib
import json
from pathlib import Path
import struct
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from build_story_game_assets_blender import parse_story

FIXTURE = Path(__file__).resolve().parent / "fixtures" / "son-seferin-isigi.json"


def glb(path):
    raw = path.read_bytes()
    assert struct.unpack_from("<4sII", raw) == (b"glTF", 2, len(raw))
    json_size, = struct.unpack_from("<I", raw, 12)
    data = json.loads(raw[20:20 + json_size])
    assert all("uri" not in buffer for buffer in data["buffers"])
    return data, raw[28 + json_size:]


def asset_positions(doc, data, nodes):
    for item in nodes:
        for p in doc["meshes"][item["mesh"]]["primitives"]:
            position = doc["accessors"][p["attributes"]["POSITION"]]
            view = doc["bufferViews"][position["bufferView"]]
            start = view.get("byteOffset", 0) + position.get("byteOffset", 0)
            length = position["count"] * 12
            yield data[start:start + length]


def verify_parser(raw):
    loaded = json.loads(raw)
    cases = [
        lambda data: data["characters"][0].update(id="../evil"),
        lambda data: data["characters"][0].update(location="baska"),
        lambda data: data["characters"][0].update(prop="remote-script"),
        lambda data: data["characters"][0].update(height=True),
        lambda data: data["characters"][0].update(height=float("nan")),
        lambda data: data["characters"].append(data["characters"][0]),
        lambda data: data["locations"].append(data["locations"][0]),
        lambda data: data["characters"][0].update(url="https://external.example"),
    ]
    for mutate in cases:
        invalid = copy.deepcopy(loaded)
        mutate(invalid)
        try:
            parse_story(json.dumps(invalid).encode("utf-8"))
        except ValueError:
            continue
        raise AssertionError("An invalid story was accepted.")
    for invalid in (b'{"title":1,"title":2}', b" " * 32_769):
        try:
            parse_story(invalid)
        except ValueError:
            continue
        raise AssertionError("Duplicate key or oversized story was accepted.")


def verify_batch(folder):
    raw = FIXTURE.read_bytes()
    verify_parser(raw)
    plan = parse_story(raw)
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["title"] == plan["title"]
    assert manifest["brief_sha256"] == hashlib.sha256(raw).hexdigest()
    assert manifest["organic_generation"] is manifest["external_upload"] is False
    assert list(folder.glob("*.glb")) and len(list(folder.glob("*.glb"))) == 13
    assert len(list(folder.glob("*.blend"))) == 13
    char_props, environments = set(), set()
    for item in [*manifest["characters"], *manifest["locations"]]:
        for file in item["files"].values():
            data = (folder / file["file"]).read_bytes()
            assert len(data) == file["bytes"] and hashlib.sha256(data).hexdigest() == file["sha256"]
    for char in manifest["characters"]:
        doc, data = glb(folder / char["files"]["glb"]["file"])
        assert len(doc["skins"]) == 1 and len(doc["skins"][0]["joints"]) == 16
        assert sorted(a["name"] for a in doc["animations"]) == ["Adım", "Bekleme", "Selamlama"]
        rig = next(x["extras"] for x in doc["nodes"] if x.get("extras", {}).get("aura_role") == "character-rig")
        assert rig["aura_story_id"] == char["id"] and rig["aura_location_id"] == char["location"]
        props = [x for x in doc["nodes"] if x.get("extras", {}).get("aura_accessory_id") == char["prop"]]
        assert props and all("skin" in x for x in props)
        char_props.add(hashlib.sha256(b"".join(asset_positions(doc, data, props))).hexdigest())
    for loc in manifest["locations"]:
        doc, data = glb(folder / loc["files"]["glb"]["file"])
        starts = [x["extras"]["aura_character_id"] for x in doc["nodes"] if "aura_character_id" in x.get("extras", {})]
        assert set(starts) == set(loc["cast_ids"])
        meshes = [n for n in doc["nodes"] if "mesh" in n]
        assert len(meshes) >= 6
        environments.add(hashlib.sha256(b"".join(asset_positions(doc, data, meshes))).hexdigest())
    assert len(char_props) == len(manifest["characters"]) == 10
    assert len(environments) == len(manifest["locations"]) == 3
    print("PASS: 10 role-bound skinned and differently equipped GLBs, 3 distinct environment layouts, 10 linked spawn nodes, 26 artifact digests, fail-closed input.")
    return manifest


def blender_reopen(folder, manifest):
    import bpy
    for entry in [*manifest["characters"], *manifest["locations"]]:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(folder / entry["files"]["glb"]["file"]))
        scene = bpy.context.scene
        if "role" in entry:
            rig = [o for o in scene.objects if o.type == "ARMATURE"]
            assert len(rig) == 1 and len(rig[0].data.bones) == 16
            assert any(o.type == "MESH" and o.get("aura_accessory_id") == entry["prop"] for o in scene.objects)
        else:
            assert {o["aura_character_id"] for o in scene.objects if "aura_character_id" in o} == set(entry["cast_ids"])
            assert sum(o.type == "MESH" for o in scene.objects) >= 6
    print("PASS: Blender reimported all 13 GLBs with character rigs/accessories and environment spawn IDs intact.")


if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    folder = Path(args[0]).resolve()
    manifest = verify_batch(folder)
    if "--blender-reopen" in args:
        blender_reopen(folder, manifest)

