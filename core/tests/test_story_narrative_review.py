import hashlib
import json
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest

CORE = Path(__file__).resolve().parents[1]
SCRIPT = CORE / "scripts" / "story_narrative_review.py"
FIXTURE = Path(__file__).with_name("fixtures") / "kayip-renkler.txt"
sys.path.insert(0, str(SCRIPT.parent))
from story_narrative_review import compile_narrative  # noqa: E402


class NarrativeReview(unittest.TestCase):
    def run_cli(self, *args, expected=0):
        result = subprocess.run([sys.executable, str(SCRIPT), *map(str, args)], capture_output=True,
                                encoding="utf-8", timeout=240, check=False)
        self.assertEqual(result.returncode, expected, result.stdout + result.stderr)
        return result.stdout

    def test_exact_turkish_narrative_and_decimal(self):
        plan = json.loads(compile_narrative(FIXTURE.read_bytes()))
        self.assertEqual(plan["title"], "Kayıp Renklerin Atlası")
        self.assertEqual([x["id"] for x in plan["characters"]], ["serra-isik", "umut-cinar"])
        self.assertEqual(plan["characters"][0]["shoulders"], .255)
        self.assertEqual(plan["characters"][1]["location"], "gozlem-catisi")

    def test_rejects_ambiguous_or_unbounded_input(self):
        raw = FIXTURE.read_bytes()
        for bad in (b"Tek bir etiketsiz paragraf.", b"x" * 32769,
                    raw.replace(b"176 cm", b"176"),
                    raw.replace(b"Renk: kil", b"Renk: kil\nRenk: mavi"),
                    raw.replace("Baskı Atölyesi".encode(), "Bilinmeyen Mekân".encode(), 1),
                    raw.replace(b"Renk: kil", b"Renk: https://example.org"),
                    raw.replace(b"33 cm", b"99 cm")):
            with self.subTest(bad=bad[:80]), self.assertRaises(ValueError):
                compile_narrative(bad)

    def test_review_changed_plan_denied_before_bake_and_no_overwrite(self):
        with tempfile.TemporaryDirectory() as work:
            folder = Path(work)
            plan, out = folder / "taslak.json", folder / "model"
            self.run_cli("taslak", "--oyku", FIXTURE, "--plan", plan)
            original = plan.read_bytes()
            fingerprint = hashlib.sha256(original).hexdigest()
            self.assertIn(fingerprint, self.run_cli("goster", "--plan", plan))
            self.run_cli("taslak", "--oyku", FIXTURE, "--plan", plan, expected=1)
            self.assertEqual(original, plan.read_bytes())
            plan.write_bytes(original + b"\n")
            self.run_cli("uret", "--plan", plan, "--onay", fingerprint, "--cikti", out, expected=1)
            self.assertFalse(out.exists())

    @unittest.skipUnless(shutil.which("blender"), "Blender 4.x gerekli")
    def test_real_blender_outputs_record_reviewed_characters_and_locations(self):
        with tempfile.TemporaryDirectory() as work:
            folder = Path(work)
            plan, out = folder / "taslak.json", folder / "model"
            self.run_cli("taslak", "--oyku", FIXTURE, "--plan", plan)
            fingerprint = hashlib.sha256(plan.read_bytes()).hexdigest()
            self.run_cli("uret", "--plan", plan, "--onay", fingerprint, "--cikti", out)
            manifest = json.loads((out / "manifest.json").read_bytes())
            self.assertEqual(manifest["brief_sha256"], fingerprint)
            self.assertEqual(len(list(out.glob("*.blend"))), 4)
            self.assertEqual(len(list(out.glob("*.glb"))), 4)
            for record in manifest["characters"] + manifest["locations"]:
                for artifact in record["files"].values():
                    self.assertEqual(artifact["sha256"],
                                     hashlib.sha256((out / artifact["file"]).read_bytes()).hexdigest())
            def gltf(name):
                raw = (out / name).read_bytes()
                self.assertEqual(raw[:4], b"glTF")
                length, kind = struct.unpack_from("<I4s", raw, 12)
                self.assertEqual(kind, b"JSON")
                return json.loads(raw[20:20 + length])
            char = gltf("karakter-serra-isik.glb")
            self.assertTrue(char["skins"])
            self.assertEqual(len(char["animations"]), 3)
            self.assertIn("Serra Işık", json.dumps(char, ensure_ascii=False))
            roof = gltf("mekan-gozlem-catisi.glb")
            self.assertTrue(any(x.get("extras", {}).get("aura_character_id") == "umut-cinar"
                                for x in roof["nodes"]))


if __name__ == "__main__":
    unittest.main()
