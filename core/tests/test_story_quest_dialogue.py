"""Approved authored resident dialogue, not generated conversation or input scripting."""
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
from story_quest_route_plan import check_route,read_route,verify_route_marker,marker_position,carries_route
from story_staging_plan import portable_xyz

STORY=CORE/"tests/fixtures/son-seferin-isigi.json"
OLD=STORY.with_name("son-sefer-gorev-rotasi.json")
DIALOGUE={"soru":" Panoda neyi saymalıyız? ","secenekler":[" Çizgileri ","İşaretleri"],
          "dogru":0,"yanit":" Üç kısa çizgiyi izle. "}


class QuestDialogueTest(unittest.TestCase):
    def setUp(self):
        story=parse_story(STORY.read_bytes())
        self.locations=story["locations"]
        self.cast=story["characters"]
        self.old=json.loads(OLD.read_bytes())
        steps=[{**entry,"sohbet":None} for entry in self.old["adimlar"]]
        steps[0]["sohbet"]=copy.deepcopy(DIALOGUE)
        self.current={**self.old,"surum":3,"oyuncu":"jale","adimlar":steps}

    def check(self,plan=None):
        return check_route(self.current if plan is None else plan,self.locations,self.cast)

    def test_exact_v3_and_trimmed_plain_words(self):
        result=self.check()
        self.assertEqual(result["adimlar"][0]["sohbet"],
                         {"soru":"Panoda neyi saymalıyız?","secenekler":["Çizgileri","İşaretleri"],
                          "dogru":0,"yanit":"Üç kısa çizgiyi izle."})
        self.assertIsNone(result["adimlar"][1]["sohbet"])
        self.assertEqual(self.check(self.old),self.old)
        legacy={**self.old,"surum":2,"oyuncu":"jale"}
        self.assertEqual(self.check(legacy),legacy)
        with self.assertRaises(ValueError):self.check({**self.current,"surum":2})
        with self.assertRaises(ValueError):self.check({**legacy,"surum":3})

    def test_required_guide_and_real_choice_with_strict_fields(self):
        for delta in [{"dogru":True},{"dogru":2},{"dogru":-1},{"dogru":1.0},
                      {"secenekler":["ışık","IŞIK"]},{"secenekler":["İZ","iz "]},
                      {"secenekler":["İ","i\u0307","x"]},{"secenekler":["e\u0301","é"]},
                      {"secenekler":["a"]},{"secenekler":"ab"},{"secenekler":["a"*101,"b"]},
                      {"soru":"x"*141},{"yanit":"x"*201},{"soru":"a\u202eb"},
                      {"yanit":"a\nb"},{"script":"res://unapproved.gd"}]:
            with self.subTest(delta=delta):
                plan=copy.deepcopy(self.current)
                plan["adimlar"][0]["sohbet"].update(delta)
                with self.assertRaises(ValueError):self.check(plan)
        plan=copy.deepcopy(self.current)
        for guard in (None,"jale","su"):
            plan["adimlar"][0]["karakter"]=guard
            with self.assertRaises(ValueError):self.check(plan)
        plan["adimlar"][0]["karakter"]="duru"
        plan["adimlar"][0]["sohbet"]=None
        with self.assertRaises(ValueError):self.check(plan)

    def test_glb_cannot_swap_dialogue_for_unmarked_clue(self):
        approved=self.check()
        step=approved["adimlar"][0]; digest="b"*64; actors=["duru","jale","mete","nil"]
        origin=portable_xyz(marker_position(step,actors))
        extras={"aura_route_step":0,"aura_route_actor":"duru","aura_route_source":digest,
                "aura_route_player":"jale","aura_route_dialogue":True}
        doc={"nodes":[{"extras":{"aura_location_id":"avlu"},"children":[1]},
                      {"translation":origin,"extras":extras}],"scenes":[{"nodes":[0]}]}
        def verify(current=step):
            return verify_route_marker(doc,{"id":"avlu"},current,0,digest,actors,player="jale")
        self.assertIs(verify()["dialogue"],True)
        self.assertTrue(carries_route([{"extras":{"aura_route_dialogue":True}}]))
        with self.assertRaises(ValueError):verify({**step,"sohbet":None})
        for altered in (False,1,"true"):
            extras["aura_route_dialogue"]=altered
            with self.assertRaises(ValueError):verify()
        del extras["aura_route_dialogue"]
        with self.assertRaises(ValueError):verify()

    def test_exact_dialogue_text_change_invalidates_approval_before_renderer(self):
        with tempfile.TemporaryDirectory() as work:
            source=Path(work)/"route.json"
            target=Path(work)/"not-created"
            raw=json.dumps(self.current,ensure_ascii=False).encode()
            source.write_bytes(raw)
            _,_,approved=read_route(source,self.locations,self.cast)
            command=[sys.executable,str(CORE/"scripts/story_narrative_review.py"),
                     "goster","--plan",str(STORY),"--gorev-rotasi-plani",str(source)]
            response=subprocess.run(command,capture_output=True,encoding="utf-8",timeout=8)
            self.assertEqual(response.returncode,0,response.stderr)
            self.assertIn("Görev rotası onay izi: "+approved,response.stdout)
            self.assertIn("Panoda neyi saymalıyız?",response.stdout)
            source.write_bytes(raw.replace(b"Panoda",b"Notta"))
            command=[sys.executable,str(CORE/"scripts/story_narrative_review.py"),"uret",
                     "--plan",str(STORY),"--onay",hashlib.sha256(STORY.read_bytes()).hexdigest(),
                     "--gorev-rotasi-plani",str(source),"--gorev-rotasi-onayi",approved,
                     "--cikti",str(target),"--blender","not-called"]
            response=subprocess.run(command,capture_output=True,encoding="utf-8",timeout=8)
            self.assertEqual(response.returncode,1)
            self.assertIn("Görev rotası onay izi dosyayla eşleşmiyor.",response.stderr)
            self.assertFalse(target.exists())
