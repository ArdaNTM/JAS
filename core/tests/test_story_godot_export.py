"""Small deterministic source boundary tests; actual engine E2E is documented separately."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import struct
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from story_godot_export import StoryExportError, export, glb_contents, read_package


def make_glb(nodes, **keys):
    document = {"asset": {"version": "2.0"}, "nodes": [{"extras": n} for n in nodes],
                "buffers": [{"byteLength": 4}], **keys}
    data = json.dumps(document, ensure_ascii=False).encode("utf-8")
    data += b" " * (-len(data) % 4)
    content = struct.pack("<I4s", len(data), b"JSON") + data + struct.pack("<I4s", 4, b"BIN\0") + b"\0" * 4
    return struct.pack("<4sII", b"glTF", 2, 12 + len(content)) + content


def write_package(folder):
    def item(source_id, prefix, nodes):
        name = f"{prefix}-{source_id}.glb"
        model = {}
        if prefix == "karakter":
            model = {"skins": [{"joints": list(range(16))}],
                     "animations": [{"name": clip} for clip in ("Bekleme", "Adım", "Selamlama")]}
        blob = make_glb(nodes, **model)
        (folder / name).write_bytes(blob)
        return {"glb": {"file": name, "bytes": len(blob), "sha256": hashlib.sha256(blob).hexdigest()}}

    people = []
    for i in range(10):
        key = f"k{i}"
        people.append({"name": f"Karakter {i}", "id": key, "prop": "kamera", "location": "oda",
                       "files": item(key, "karakter", [{"aura_story_id": key, "aura_role": "character-rig",
                                                        "aura_location_id": "oda"}, {"aura_accessory_id": "kamera"}])})
    cast = [r["id"] for r in people]
    place = {"id": "oda", "label": "Oda", "cast_ids": cast,
             "files": item("oda", "mekan", [{"aura_location_id": "oda"},
                                            *[{"aura_character_id": char} for char in cast]])}
    manifest = {"title": "Gece öyküsü", "characters": people, "locations": [place],
                "external_upload": False, "mode": "parametric-game-blockout"}
    replace_manifest(folder, manifest)
    return manifest


def replace_manifest(folder, manifest):
    (folder / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")


class StoryGodotPreflightTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.bundle = self.root / "source"
        self.bundle.mkdir()
        self.manifest = write_package(self.bundle)

    def test_exact_package_has_ten_links_only_and_copies_verified_bytes(self):
        meta, payload = read_package(self.bundle)
        self.assertEqual(len(meta["characters"]), 10)
        self.assertEqual(set(meta["locations"][0]["cast"]), set(f"k{i}" for i in range(10)))
        self.assertEqual(len(payload), 11)
        self.assertEqual(meta["manifest_sha256"], hashlib.sha256((self.bundle / "manifest.json").read_bytes()).hexdigest())

    def test_altered_verified_file_rejected(self):
        name = self.bundle / "karakter-k0.glb"
        name.write_bytes(name.read_bytes() + b"1")
        with self.assertRaisesRegex(StoryExportError, "eşleşmiyor"):
            read_package(self.bundle)

    def test_containment_and_external_resource_rejected(self):
        self.manifest["characters"][0]["files"]["glb"]["file"] = "../karakter-k0.glb"
        replace_manifest(self.bundle, self.manifest)
        with self.assertRaisesRegex(StoryExportError, "dosya adı"):
            read_package(self.bundle)
        for kwargs in ({"buffers": [{"uri": "https://example.invalid/a.bin"}]},
                       {"images": [{"uri": "./secret.png"}]},
                       {"extensionsUsed": ["TEST_EXT"]},
                       {"materials": [{"extras": {"script": "local.gd"}}]}):
            with self.subTest(kwargs=kwargs), self.assertRaises(StoryExportError):
                glb_contents(make_glb([{}], **kwargs))

    def test_cross_link_or_invalid_stage_does_not_run_an_engine(self):
        self.manifest["locations"][0]["cast_ids"].pop()
        replace_manifest(self.bundle, self.manifest)
        with self.assertRaisesRegex(StoryExportError, "başlangıç"):
            export(self.bundle, self.root / "new", "/not/a/godot")
        self.assertFalse((self.root / "new").exists())
        self.assertFalse(list(self.root.glob(".aura-godot-*")))

    def test_existing_project_retained_and_unsuccessful_launch_leaves_nothing(self):
        out = self.root / "safe"
        out.mkdir()
        (out / "project.godot").write_bytes(b"existing")
        with self.assertRaisesRegex(StoryExportError, "mevcut projeye yazılmaz"):
            export(self.bundle, out, "/not/a/godot")
        self.assertEqual((out / "project.godot").read_bytes(), b"existing")
        with self.assertRaisesRegex(StoryExportError, "çalıştırılamadı"):
            export(self.bundle, self.root / "new", "/not/a/godot")
        self.assertFalse((self.root / "new").exists())
        self.assertFalse(list(self.root.glob(".aura-godot-*")))

    def test_symlink_is_not_followed(self):
        source = self.bundle / "karakter-k0.glb"
        outside = self.root / "outside.glb"
        source.rename(outside)
        try:
            source.symlink_to(outside)
        except (OSError, NotImplementedError):
            self.skipTest("Test ortamında sembolik bağ oluşturulamıyor.")
        with self.assertRaisesRegex(StoryExportError, "normal dosya"):
            read_package(self.bundle)

    def test_legacy_is_not_mislabeled_as_articulated(self):
        self.manifest["articulated_hands"] = True
        replace_manifest(self.bundle, self.manifest)
        with self.assertRaisesRegex(StoryExportError, "eski iskelet"):
            read_package(self.bundle)

    def test_bad_container_or_duplicate_json_key(self):
        blob = make_glb([{}])
        for bad in (blob[:19], blob + b"x", blob.replace(b'"nodes":', b'"asset":', 1)):
            with self.subTest(size=len(bad)), self.assertRaises(StoryExportError):
                glb_contents(bad)


if __name__ == "__main__":
    unittest.main()
