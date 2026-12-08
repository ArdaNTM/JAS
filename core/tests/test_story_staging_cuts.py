"""Approved cut durations, bounds, camera uniqueness and actual portable timeline data."""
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
from story_staging_plan import CUT_FPS,SHOT_ROLES,camera_point,final_frame,inspect_stage,parse_staging,portable_xyz,shot_role,shots
import test_story_staging_plan as legacy_stage_test

STORY=CORE/"tests/fixtures/son-seferin-isigi.json"
PLAN=STORY.with_name("son-sefer-avlu-kesmeleri.json")


class StageCutsTest(unittest.TestCase):
    def setUp(self):
        story=parse_story(STORY.read_bytes())
        self.locations=story["locations"]
        self.cast=story["characters"]
        self.data=PLAN.read_bytes()
        self.plan=self.parse(self.data)

    def parse(self,data):
        return parse_staging(data,self.locations,self.cast)

    def test_order_and_duration_with_legacy_first_camera(self):
        self.assertEqual([x["kare"] for x in shots(self.plan)],[1,43,91])
        self.assertEqual(shots(self.plan)[0]["kamera"],self.plan["kamera"])
        self.assertEqual((CUT_FPS,final_frame(self.plan)),(24,138))
        plain=copy.deepcopy(self.plan);plain["surum"]=1;del plain["kesmeler"]
        self.assertEqual(shots(self.parse(json.dumps(plain).encode())),[{"kare":1,"kamera":self.plan["kamera"]}])

    def test_invalid_cut_timeline_and_camera_never_reach_native(self):
        operations={
            "bad_first_frame":lambda value:value["kesmeler"][0].update(kare=2),
            "bad_first_camera":lambda value:value["kesmeler"][0]["kamera"].update(aci=58),
            "too_close":lambda value:value["kesmeler"][1].update(kare=24),
            "out_of_order":lambda value:value["kesmeler"][1].update(kare=91),
            "unsafe_crop":lambda value:value["kesmeler"][1]["kamera"].update(y_cm=-355,aci=34),
            "same_shot":lambda value:value["kesmeler"][1].update(kamera=copy.deepcopy(value["kamera"])),
            "above_bound":lambda value:value["kesmeler"][-1].update(kare=242),
            "too_few":lambda value: value.update(kesmeler=value["kesmeler"][:1]),
            "too_many":lambda value:value["kesmeler"].extend(value["kesmeler"][:2]),
            "bool_frame":lambda value:value["kesmeler"][0].update(kare=True),
        }
        for scenario,change in operations.items():
            with self.subTest(scenario=scenario):
                other=copy.deepcopy(self.plan);change(other)
                with self.assertRaises(ValueError):self.parse(json.dumps(other).encode())

    def test_portable_requires_all_frames_and_both_vectors(self):
        baseline=legacy_stage_test.StagingTest();baseline.setUp()
        nodes=baseline.marker_data()
        for i,cut in enumerate(shots(self.plan)):
            for role,fields in SHOT_ROLES.items():
                if i==0:
                    current=next(n for n in nodes if n.get("extras",{}).get("aura_stage_shot")==role)
                    current["extras"]["aura_stage_frame"]=1
                else:
                    nodes[0]["children"].append(len(nodes))
                    nodes.append({"extras":{"aura_stage_shot":shot_role(i,role),"aura_stage_frame":cut["kare"],
                       "aura_stage_fov":cut["kamera"]["aci"]},
                       "translation":portable_xyz(camera_point(cut["kamera"],fields))})
        doc={"nodes":nodes,"scenes":[{"nodes":[0]}]}
        inspect_stage(doc,{"id":"avlu"},self.plan,baseline.sha)
        for key in ("position","frame","missing","wrong_key"):
            with self.subTest(key=key):
                altered=copy.deepcopy(doc)
                if key=="position":altered["nodes"][-1]["translation"][0]+=.01
                if key=="frame":altered["nodes"][-1]["extras"]["aura_stage_frame"]+=1
                if key=="missing":
                    altered["nodes"][0]["children"].pop()
                    altered["nodes"].pop()
                if key=="wrong_key":altered["nodes"][-1]["extras"]["aura_stage_shot"]="2:kamera"
                with self.assertRaises(ValueError):inspect_stage(altered,{"id":"avlu"},self.plan,baseline.sha)

    def test_review_approval_is_v2_raw_bytes(self):
        sha=hashlib.sha256(self.data).hexdigest()
        proc=subprocess.run([sys.executable,str(CORE/"scripts/story_narrative_review.py"),"goster",
                              "--plan",str(STORY),"--mizansen-plani",str(PLAN)],
                             capture_output=True,encoding="utf-8",timeout=8)
        self.assertEqual(proc.returncode,0,proc.stderr)
        self.assertIn("Mizansen onay izi: "+sha,proc.stdout)
        with tempfile.TemporaryDirectory() as work:
            modified=Path(work)/"same-plan.json"
            modified.write_bytes(self.data+b"\n")
            target=Path(work)/"never"
            proc=subprocess.run([sys.executable,str(CORE/"scripts/story_narrative_review.py"),"uret",
                "--plan",str(STORY),"--onay",hashlib.sha256(STORY.read_bytes()).hexdigest(),
                "--mizansen-plani",str(modified),"--mizansen-onayi",sha,
                "--cikti",str(target),"--blender","not-called"],capture_output=True,encoding="utf-8",timeout=8)
            self.assertEqual(proc.returncode,1)
            self.assertIn("Mizansen onay izi dosyayla eşleşmiyor.",proc.stderr)
            self.assertFalse(target.exists())
