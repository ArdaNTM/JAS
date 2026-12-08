"""Exact reviewed dressing must retain room binding and harmless editable output limits."""
import hashlib
import itertools
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

CORE = Path(__file__).resolve().parents[1]
SCRIPT = CORE / "scripts" / "story_level_review.py"
sys.path.insert(0, str(SCRIPT.parent))
from story_level_dressing import CORNERS, FINISH, RECIPES, dressing_geometry, parse_dressing
from story_level_plan import parse_level

FIXTURES = Path(__file__).with_name("fixtures")
STORY = FIXTURES / "son-seferin-isigi.json"
LEVEL = FIXTURES / "son-sefer-yuruyus-mekani.json"
DRESS = FIXTURES / "son-sefer-yuruyus-doseme.json"
SOURCE = LEVEL.read_bytes()
SHA = hashlib.sha256(SOURCE).hexdigest()
PLAN = parse_level(SOURCE, json.loads(STORY.read_bytes())["locations"])

def parse(plan, sha=SHA):
    return parse_dressing(json.dumps(plan).encode(), PLAN, level_sha=sha)

class TestDressing(unittest.TestCase):
    def test_exact_byte_binding_guard_precedes_engines(self):
        with tempfile.TemporaryDirectory() as temp:
            reflowed = Path(temp) / "same-rooms-new-bytes.json"
            reflowed.write_bytes(SOURCE + b"\n")
            opts = [
                "uret", "--oyku-plani", str(STORY), "--mekan-plani", str(reflowed), "--doseme-plani", str(DRESS),
                "--oyku-onayi", hashlib.sha256(STORY.read_bytes()).hexdigest(),
                "--mekan-onayi", hashlib.sha256(reflowed.read_bytes()).hexdigest(),
                "--doseme-onayi", hashlib.sha256(DRESS.read_bytes()).hexdigest(),
                "--cikti", str(Path(temp) / "output"),
                "--blender", "intentionally-not-installed", "--godot", "intentionally-not-installed",
            ]
            result = subprocess.run([sys.executable, "-B", str(SCRIPT), *opts], capture_output=True, timeout=15)
            self.assertEqual(result.returncode, 1)
            self.assertIn("Döşeme başka bir mekân dosyasına bağlı", result.stderr.decode())
            self.assertFalse((Path(temp) / "output").exists())

    def test_no_hidden_or_duplicate_items(self):
        text = DRESS.read_bytes()
        with self.assertRaises(ValueError):
            parse_dressing(text.replace(b'"surum": 1,', b'"surum": 1, "surum": 1,'), PLAN, level_sha=SHA)
        for modify in (
            lambda p: p.update(uri="http://example.invalid"),
            lambda p: p["esya"].append(p["esya"][0]),
            lambda p: p["islar"].append(p["islar"][0]),
            lambda p: p["esya"][0].update(oda="olmayan"),
            lambda p: p["islar"][0].update(guc=True),
            lambda p: p["esya"][0].update(renk="#7Aa320"),
        ):
            spec = json.loads(text)
            modify(spec)
            with self.assertRaises(ValueError):
                parse(spec)

    def test_all_corner_rotations_leave_structural_route_clear(self):
        room = next(room for room in PLAN.rooms if room.id == PLAN.route[0])
        for recipe, corner, finish, turn in itertools.product(RECIPES, CORNERS, FINISH, (0, 90, 180, 270)):
            spec = dict(surum=1, mekan_sha256=SHA, islar=[], esya=[
                dict(oda=room.id, kose=corner, tur=recipe, yon=turn, renk="#304A7D", yuzey=finish)])
            pieces = list(dressing_geometry(PLAN, parse(spec)))
            self.assertGreater(len(pieces), 3)
            for piece in pieces:
                x,y = abs(piece.center[0]-room.x*4),abs(piece.center[1]-room.y*4)
                dx,dy,_ = piece.extent
                if turn in (90,270):
                    dx,dy = dy,dx
                self.assertGreaterEqual(x-dx/2,.65)
                self.assertGreaterEqual(y-dy/2,.65)
                self.assertLessEqual(x+dx/2,1.95)
                self.assertLessEqual(y+dy/2,1.95)

if __name__ == "__main__":
    unittest.main()
