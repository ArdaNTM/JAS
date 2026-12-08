"""Approved portable montage windows, cross-location identity and bounded structure."""
import copy
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

CORE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(CORE/"scripts"))
from build_story_game_assets_blender import parse_story
from story_staging_plan import check_montage,inspect_stage,montage_record,parse_staging,staged_rooms
import test_story_staging_plan as fixed_test

STORY=CORE/"tests/fixtures/son-seferin-isigi.json"
MONTAGE=STORY.with_name("son-sefer-mekan-kurgusu.json")


class StoryMontageTest(unittest.TestCase):
    def setUp(self):
        story=parse_story(STORY.read_bytes())
        self.locations=story["locations"]
        self.cast=story["characters"]
        self.raw=MONTAGE.read_bytes()
        self.plan=self.parse(self.raw)

    def parse(self,data):
        return parse_staging(data,self.locations,self.cast)

    def test_exact_v1_and_v2_mixed_fixed_room_windows(self):
        sha=hashlib.sha256(self.raw).hexdigest()
        self.assertEqual(montage_record(self.plan,sha),{"sha256":sha,"rooms":[
            {"id":"atolye","first":1,"last":48},
            {"id":"avlu","first":49,"last":186},
            {"id":"cati","first":187,"last":234}]})
        self.assertEqual([x["surum"] for x in staged_rooms(self.plan)],[1,2,1])
        fixed=self.plan["sahneler"][0]
        self.assertEqual(staged_rooms(fixed),[fixed])
        self.assertIsNone(montage_record(fixed,sha))

    def test_reject_duplicate_missing_wrong_room_and_nested_batch(self):
        mutations={
            "one":lambda edit: edit.update(sahneler=[edit["sahneler"][0]]),
            "four":lambda edit: edit["sahneler"].append(edit["sahneler"][0]),
            "duplicate":lambda edit: edit["sahneler"].__setitem__(1,edit["sahneler"][0]),
            "nested":lambda edit: edit["sahneler"].__setitem__(0,{"surum":3,"sahneler":[]}),
            "wrong_cast":lambda edit: edit["sahneler"][0]["oyuncular"][0].update(karakter="ipek"),
            "unknown_key":lambda edit: edit.update(gecis="fade"),
            "wrong_measurement":lambda edit: edit["sahneler"][1]["kesmeler"][1].update(kare=24),
        }
        for scenario,change in mutations.items():
            with self.subTest(scenario=scenario):
                other=copy.deepcopy(self.plan);change(other)
                with self.assertRaises(ValueError):self.parse(json.dumps(other).encode())
        with self.assertRaises(ValueError): self.parse(self.raw+b" "*8192)

    def test_total_frame_and_cut_budgets_are_independent(self):
        stage=copy.deepcopy(self.plan)
        for room in stage["sahneler"]:
            camera=room["kamera"]
            room.update(surum=2,kesmeler=[{"kare":1,"kamera":camera},
                {"kare":241,"kamera":dict(camera,aci=camera["aci"]+1)}])
        with self.assertRaisesRegex(ValueError,"720"):
            check_montage(stage,self.locations,self.cast)
        for room in stage["sahneler"]:
            camera=room["kamera"]
            room["kesmeler"]=[{"kare":1,"kamera":camera},
                {"kare":25,"kamera":dict(camera,aci=camera["aci"]+1)},
                {"kare":49,"kamera":dict(camera,aci=camera["aci"]+2)}]
        with self.assertRaisesRegex(ValueError,"sekiz"):
            check_montage(stage,self.locations,self.cast)

    def test_glb_root_must_keep_approved_export_ordinal(self):
        legacy=fixed_test.StagingTest();legacy.setUp()
        doc={"nodes":legacy.marker_data(),"scenes":[{"nodes":[0]}]}
        extra=doc["nodes"][0]["extras"]
        extra["aura_staging_sequence"]=1
        inspect_stage(doc,{"id":"avlu"},legacy.plan,legacy.sha,1)
        for mismatch in (None,0,2):
            with self.assertRaises(ValueError):inspect_stage(doc,{"id":"avlu"},legacy.plan,legacy.sha,mismatch)
        extra["aura_staging_sequence"]=True
        with self.assertRaises(ValueError):inspect_stage(doc,{"id":"avlu"},legacy.plan,legacy.sha,1)

    def test_exact_digest_required_for_entire_ordered_file(self):
        base=[sys.executable,str(CORE/"scripts/story_narrative_review.py")]
        sha=hashlib.sha256(self.raw).hexdigest()
        show=subprocess.run([*base,"goster","--plan",str(STORY),"--mizansen-plani",str(MONTAGE)],
                            capture_output=True,encoding="utf-8",timeout=8)
        self.assertEqual(show.returncode,0,show.stderr)
        self.assertIn("Mizansen onay izi: "+sha,show.stdout)
        with tempfile.TemporaryDirectory() as work:
            swapped=copy.deepcopy(self.plan)
            swapped["sahneler"].reverse()
            path=Path(work)/"reordered.json";path.write_text(json.dumps(swapped))
            target=Path(work)/"never"
            proc=subprocess.run([*base,"uret","--plan",str(STORY),
                "--onay",hashlib.sha256(STORY.read_bytes()).hexdigest(),"--mizansen-plani",str(path),
                "--mizansen-onayi",sha,"--cikti",str(target),"--blender","not-called"],
                capture_output=True,encoding="utf-8",timeout=8)
            self.assertEqual(proc.returncode,1)
            self.assertIn("Mizansen onay izi dosyayla eşleşmiyor.",proc.stderr)
            self.assertFalse(target.exists())
