"""Approved civilian workshop furniture schema and clearance guards."""
from pathlib import Path
import copy
import hashlib
import subprocess
import sys
import tempfile
import unittest

CORE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(CORE/"scripts"))
from build_story_game_assets_blender import parse_story
from story_bench_plan import accept_lamp_clearance,check_bench,drawer_levels,plan_bounds,read_bench
from story_practical_light_plan import read_lights

STORY=CORE/"tests/fixtures/son-seferin-isigi.json"
PLAN=STORY.with_name("son-sefer-atolye-tezgahi.json")
LAMPS=STORY.with_name("son-sefer-atolye-isiklari.json")


class WorkbenchTest(unittest.TestCase):
    def setUp(self):
        story=parse_story(STORY.read_bytes())
        self.locations=story["locations"]
        self.plan,self.raw,self.sha=read_bench(PLAN,self.locations)

    def test_strict_envelope_and_independent_drawer_positions(self):
        data=self.plan["tezgah"]
        self.assertEqual(self.plan["mekan"],"atolye")
        self.assertEqual(plan_bounds(data),(30,190,-33,77))
        normal=drawer_levels(data)
        self.assertEqual(len(normal),3)
        self.assertLess(normal[0],normal[1])
        self.assertLess(normal[1],normal[2])
        two=drawer_levels({**data,"cekmece_sayisi":2})
        self.assertEqual(len(two),2)
        self.assertGreater(two[1]-two[0],normal[1]-normal[0])

    def test_rejects_malformed_workshop_and_motion_width(self):
        edits=(
            {"x_cm":54},{"y_cm":66},{"genislik_cm":141},{"cekmece_sayisi":1},{"acilim_cm":31},
            {"acilim_cm":True},{"renk":"blue"},{"id":"üst"},{"model":"file://unlikely"},
        )
        for field in edits:
            with self.subTest(field=field):
                altered=copy.deepcopy(self.plan);altered["tezgah"].update(field)
                with self.assertRaises(ValueError):check_bench(altered,self.locations)
        with self.assertRaisesRegex(ValueError,"atölye"):
            check_bench({**self.plan,"mekan":"avlu"},self.locations)

    def test_expanded_sweep_conflicts_only_same_workshop(self):
        lamps,_,_=read_lights(LAMPS,self.locations)
        accept_lamp_clearance(self.plan,lamps)
        lamps["lambalar"][1]["y_cm"]=-33
        with self.assertRaisesRegex(ValueError,"çakışıyor"):
            accept_lamp_clearance(self.plan,lamps)
        accept_lamp_clearance(self.plan,{**lamps,"mekan":"avlu"})

    def test_approval_is_raw_bytes_before_renderer(self):
        with tempfile.TemporaryDirectory() as work:
            altered=Path(work)/"same.json";altered.write_bytes(self.raw+b"\n")
            target=Path(work)/"never"
            command=[sys.executable,str(CORE/"scripts/story_narrative_review.py"),
                     "uret","--plan",str(STORY),"--onay",hashlib.sha256(STORY.read_bytes()).hexdigest(),
                     "--tezgah-plani",str(altered),"--tezgah-onayi",self.sha,
                     "--cikti",str(target),"--blender","not-called"]
            response=subprocess.run(command,capture_output=True,encoding="utf-8",timeout=8)
            self.assertEqual(response.returncode,1)
            self.assertIn("Tezgâh onay izi dosyayla eşleşmiyor.",response.stderr)
            self.assertFalse(target.exists())
            altered.write_bytes(self.raw.replace(b'"surum": 1',b'"surum": 1, "surum": 1'))
            with self.assertRaisesRegex(ValueError,"yinelenen"):
                read_bench(altered,self.locations)
