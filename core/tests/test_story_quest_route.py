"""Approved local quest plan limits, ordering and portable marker proof."""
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
from story_quest_route_plan import check_route,marker_position,read_route,verify_route_marker
from story_staging_plan import portable_xyz

STORY=CORE/"tests/fixtures/son-seferin-isigi.json"
PLAN=STORY.with_name("son-sefer-gorev-rotasi.json")


class QuestRouteTest(unittest.TestCase):
    def setUp(self):
        story=parse_story(STORY.read_bytes())
        self.locations=story["locations"]
        self.cast=story["characters"]
        self.plan,self.raw,self.sha=read_route(PLAN,self.locations,self.cast)

    def test_strict_order_optional_actor_and_lengths(self):
        self.assertEqual([x["mekan"] for x in self.plan["adimlar"]],["avlu","atolye","cati"])
        self.assertIsNone(self.plan["adimlar"][1]["karakter"])
        for bounds in (1,4):
            wrong={**self.plan,"adimlar":(self.plan["adimlar"]*2)[:bounds]}
            with self.assertRaises(ValueError):check_route(wrong,self.locations,self.cast)
        for field in ({"mekan":"atolye"},{"karakter":"ipek"},{"karakter":False},{"ipucu":""},
                      {"hedef":"a"*141},{"ipucu":"a"*201},{"ipucu":"a\u200b"},{"hedef":"\tÇizim"},
                      {"ipucu":"ilk\u2028ikinci"},{"hedef":"ilk\u2029ikinci"},{"sistem":"yurut"}):
            with self.subTest(field=field):
                wrong=copy.deepcopy(self.plan);wrong["adimlar"][0].update(field)
                with self.assertRaises(ValueError):check_route(wrong,self.locations,self.cast)

    def test_anchor_uses_actual_existing_actor_or_static_point(self):
        actors=["duru","jale","mete","nil"]
        step=self.plan["adimlar"][0]
        self.assertEqual(marker_position(step,actors),(-1.35,-1.6400000000000001,.16))
        staged={"oyuncular":[{"karakter":"duru","x_cm":-145,"y_cm":-150}]}
        expected=(-1.45,-1.84,.16)
        self.assertEqual(marker_position(step,actors,staged),expected)
        self.assertEqual(marker_position(self.plan["adimlar"][1],[]),(.36,-1.62,.16))
        node={"translation":portable_xyz(expected),"extras":{
            "aura_route_step":0,"aura_route_actor":"duru","aura_route_source":self.sha}}
        doc={"nodes":[{"extras":{"aura_location_id":"avlu"},"children":[1]},node],"scenes":[{"nodes":[0]}]}
        marker=verify_route_marker(doc,{"id":"avlu"},step,0,self.sha,actors,staged)
        self.assertEqual(marker["origin"],portable_xyz(expected))
        for scenario in ("spoof_position","spoof_actor","spoof_second_parent","sequencing"):
            changed=copy.deepcopy(doc)
            if scenario=="spoof_position":changed["nodes"][1]["translation"][0]+=.06
            if scenario=="spoof_actor":changed["nodes"][1]["extras"]["aura_route_actor"]="jale"
            if scenario=="spoof_second_parent":changed["nodes"].append({"children":[1]})
            if scenario=="sequencing":changed["nodes"][1]["extras"]["aura_route_step"]=1
            with self.assertRaises(ValueError):
                verify_route_marker(changed,{"id":"avlu"},step,0,self.sha,actors,staged)

    def test_exact_approved_bytes_required_before_blender(self):
        command=[sys.executable,str(CORE/"scripts/story_narrative_review.py")]
        digest=hashlib.sha256(STORY.read_bytes()).hexdigest()
        reviewed=subprocess.run([*command,"goster","--plan",str(STORY),"--gorev-rotasi-plani",str(PLAN)],
                                 capture_output=True,encoding="utf-8",timeout=8)
        self.assertEqual(reviewed.returncode,0,reviewed.stderr)
        self.assertIn("Görev rotası onay izi: "+self.sha,reviewed.stdout)
        with tempfile.TemporaryDirectory() as work:
            modified=Path(work)/"same-plan.json"
            target=Path(work)/"not-created"
            modified.write_bytes(self.raw+b"\n")
            response=subprocess.run([*command,"uret","--plan",str(STORY),"--onay",digest,
                  "--gorev-rotasi-plani",str(modified),"--gorev-rotasi-onayi",self.sha,
                  "--cikti",str(target),"--blender","not-called"],capture_output=True,encoding="utf-8",timeout=8)
            self.assertEqual(response.returncode,1)
            self.assertIn("Görev rotası onay izi dosyayla eşleşmiyor.",response.stderr)
            self.assertFalse(target.exists())
            modified.write_bytes(self.raw.replace(b'"surum": 1',b'"surum": 1, "surum": 1'))
            with self.assertRaisesRegex(ValueError,"yinelenen"):
                read_route(modified,self.locations,self.cast)
