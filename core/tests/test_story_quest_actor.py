"""Approved avatar is a real existing cast ID, never a guide or injected path."""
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
from story_quest_route_plan import check_route,read_route,verify_route_marker,marker_position
from story_staging_plan import portable_xyz

STORY=CORE/"tests/fixtures/son-seferin-isigi.json"
OLD=STORY.with_name("son-sefer-gorev-rotasi.json")


class QuestActorPlanTest(unittest.TestCase):
    def setUp(self):
        story=parse_story(STORY.read_bytes())
        self.locations=story["locations"]
        self.cast=story["characters"]
        self.old=json.loads(OLD.read_bytes())
        self.current={**self.old,"surum":2,"oyuncu":"jale"}

    def test_explicit_actor_and_legacy_shape(self):
        self.assertEqual(check_route(self.current,self.locations,self.cast),self.current)
        self.assertEqual(check_route(self.old,self.locations,self.cast),self.old)
        self.assertNotIn("oyuncu",check_route(self.old,self.locations,self.cast))
        for bad in (None,"duru","no-player","res://x","../jale",True):
            with self.subTest(bad=bad):
                with self.assertRaises(ValueError):
                    check_route({**self.current,"oyuncu":bad},self.locations,self.cast)
        with self.assertRaises(ValueError):
            check_route({**self.old,"oyuncu":"jale"},self.locations,self.cast)
        with self.assertRaises(ValueError):
            check_route({**self.old,"surum":2},self.locations,self.cast)

    def test_glb_cannot_associate_wrong_actor_even_with_right_marker(self):
        step=self.current["adimlar"][0]; digest="a"*64; actors=["duru","jale","mete","nil"]
        origin=portable_xyz(marker_position(step,actors))
        node={"translation":origin,"extras":{"aura_route_step":0,"aura_route_actor":"duru",
                                             "aura_route_source":digest,"aura_route_player":"jale"}}
        doc={"nodes":[{"extras":{"aura_location_id":"avlu"},"children":[1]},node],"scenes":[{"nodes":[0]}]}
        result=verify_route_marker(doc,{"id":"avlu"},step,0,digest,actors,player="jale")
        self.assertEqual(result["player"],"jale")
        for changed in ("su",None,""):
            altered=copy.deepcopy(doc)
            if changed is None:del altered["nodes"][1]["extras"]["aura_route_player"]
            else:altered["nodes"][1]["extras"]["aura_route_player"]=changed
            with self.assertRaises(ValueError):
                verify_route_marker(altered,{"id":"avlu"},step,0,digest,actors,player="jale")
        with self.assertRaises(ValueError):verify_route_marker(doc,{"id":"avlu"},step,0,digest,actors)

    def test_actor_change_invalidates_exact_approval_before_renderer(self):
        with tempfile.TemporaryDirectory() as work:
            source=Path(work)/"route.json"
            target=Path(work)/"not-created"
            raw=json.dumps(self.current,ensure_ascii=False).encode()
            source.write_bytes(raw)
            plan,_,approved=read_route(source,self.locations,self.cast)
            self.assertEqual(plan["oyuncu"],"jale")
            command=[sys.executable,str(CORE/"scripts/story_narrative_review.py"),
                     "goster","--plan",str(STORY),"--gorev-rotasi-plani",str(source)]
            response=subprocess.run(command,capture_output=True,encoding="utf-8",timeout=8)
            self.assertEqual(response.returncode,0,response.stderr)
            self.assertIn("Görev rotası onay izi: "+approved,response.stdout)
            source.write_bytes(raw.replace(b"jale",b"mete"))
            command=[sys.executable,str(CORE/"scripts/story_narrative_review.py"),"uret",
                     "--plan",str(STORY),"--onay",hashlib.sha256(STORY.read_bytes()).hexdigest(),
                     "--gorev-rotasi-plani",str(source),"--gorev-rotasi-onayi",approved,
                     "--cikti",str(target),"--blender","not-called"]
            response=subprocess.run(command,capture_output=True,encoding="utf-8",timeout=8)
            self.assertEqual(response.returncode,1)
            self.assertIn("Görev rotası onay izi dosyayla eşleşmiyor.",response.stderr)
            self.assertFalse(target.exists())
