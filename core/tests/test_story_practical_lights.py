"""Approved decorative-lamp shapes, layout limits and exact native approval."""
from pathlib import Path
import copy
import hashlib
import json
import subprocess
import sys
import tempfile
import unittest

CORE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(CORE/"scripts"))
from build_story_game_assets_blender import parse_story
from story_practical_light_plan import PALETTE,bulb_origin,carries_lights,check_lights,placement,read_lights
from story_staging_plan import portable_xyz

STORY=CORE/"tests/fixtures/son-seferin-isigi.json"
PLAN=STORY.with_name("son-sefer-atolye-isiklari.json")


class PracticalLightsTest(unittest.TestCase):
    def setUp(self):
        story=parse_story(STORY.read_bytes())
        self.locations=story["locations"]
        self.cast=[a for a in story["characters"] if a["location"]=="atolye"]
        self.plan,self.raw,self.sha=read_lights(PLAN,self.locations)

    def test_scoped_known_layout_and_lamp_mount_coordinates(self):
        lamp=self.plan["lambalar"][0]
        self.assertEqual(self.plan["mekan"],"atolye")
        placement(self.plan,self.cast)
        match=(-1.685,1.78,.63)
        for actual,expected in zip(portable_xyz(bulb_origin(lamp)),match,strict=True):
            self.assertAlmostEqual(actual,expected)
        self.assertIn(lamp["renk"],PALETTE)
        self.assertFalse(carries_lights({"nodes":[{"extras":{"other":{"aura_practical_light_id":"abc"}}}]}))
        self.assertTrue(carries_lights({"nodes":[{"extras":{"aura_practical_light_id":"abc"}}]}))

    def test_invalid_budget_ids_colors_and_furniture_are_rejected(self):
        scenarios={
            "world_position":lambda p:p["lambalar"][0].update(x_cm=221),
            "height_boolean":lambda p:p["lambalar"][0].update(yukseklik_cm=True),
            "unknown_profile":lambda p:p["lambalar"][0].update(renk="other"),
            "above_energy":lambda p:p["lambalar"][0].update(guc=400),
            "range_below_floor":lambda p:p["lambalar"][0].update(menzil_cm=100),
            "wrong_room":lambda p:p.update(mekan="olmayan"),
            "repeated_id":lambda p:p["lambalar"][0].update(id=p["lambalar"][1]["id"]),
            "out_of_lane_workshop":lambda p:p["lambalar"][0].update(y_cm=20),
            "out_of_lane_roof":lambda p:p.update(mekan="cati") or p["lambalar"][0].update(y_cm=-25),
            "entry_bench":lambda p:p.update(mekan="avlu") or p["lambalar"][1].update(y_cm=114),
            "too_close":lambda p:p["lambalar"][1].update(x_cm=-150,y_cm=-69),
            "non_ascii_id":lambda p:p["lambalar"][0].update(id="ışık"),
            "extra_resource":lambda p:p["lambalar"][0].update(uri="https://example.invalid"),
            "empty":lambda p:p.update(lambalar=[]),
        }
        for scenario,act in scenarios.items():
            with self.subTest(scenario=scenario):
                wrong=copy.deepcopy(self.plan)
                act(wrong)
                with self.assertRaises(ValueError):check_lights(wrong,self.locations)

    def test_beam_layout_checks_approved_actor_placement(self):
        # The same lamp coordinates are geometrically valid without a cast,
        # but not as a standing source inside this authored actor footprint.
        stage={"oyuncular":[{"karakter":"koral","x_cm":-190,"y_cm":-109}]}
        with self.assertRaisesRegex(ValueError,"oyuncu"):
            placement(self.plan,self.cast,stage)
        orphan=copy.deepcopy(self.plan)
        orphan["lambalar"][0].update(x_cm=-135,y_cm=-90)
        check_lights(orphan,self.locations)
        with self.assertRaisesRegex(ValueError,"oyuncu"):
            placement(orphan,self.cast)

    def test_bytes_and_duplicate_keys_rejected_before_renderer(self):
        with tempfile.TemporaryDirectory() as work:
            path=Path(work)/"same.json"
            target=Path(work)/"never"
            path.write_bytes(self.raw+b"\n")
            command=[sys.executable,str(CORE/"scripts/story_narrative_review.py"),
                     "uret","--plan",str(STORY),"--onay",hashlib.sha256(STORY.read_bytes()).hexdigest(),
                     "--isik-plani",str(path),"--isik-onayi",self.sha,
                     "--cikti",str(target),"--blender","not-called"]
            response=subprocess.run(command,capture_output=True,encoding="utf-8",timeout=8)
            self.assertEqual(response.returncode,1)
            self.assertIn("Işık onay izi dosyayla eşleşmiyor.",response.stderr)
            self.assertFalse(target.exists())
            path.write_bytes(self.raw.replace(b'"surum": 1',b'"surum": 1, "surum": 1'))
            with self.assertRaisesRegex(ValueError,"yinelenen"):
                read_lights(path,self.locations)
