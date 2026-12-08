"""Reviewed native staging: parser bounds and actual GLB marker tamper cases."""
import copy
import hashlib
import json
import math
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

CORE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(CORE/"scripts"))
from build_story_game_assets_blender import parse_story
from story_staging_plan import (FLOOR_CM, SHOT_ROLES,camera_point,carries_stage,inspect_stage,parse_staging,
                                portable_xyz,read_staging)

FIXTURES=Path(__file__).with_name("fixtures")
STORY=FIXTURES/"son-seferin-isigi.json"
STAGE=FIXTURES/"son-sefer-avlu-mizanseni.json"


class StagingTest(unittest.TestCase):
    def setUp(self):
        self.story=parse_story(STORY.read_bytes())
        self.plan,self.raw,self.sha=read_staging(STAGE,self.story["locations"],self.story["characters"])

    def parse(self,raw):
        return parse_staging(raw,self.story["locations"],self.story["characters"])

    def test_scoped_plan_and_exact_bytes_digest(self):
        self.assertEqual(self.plan["mekan"],"avlu")
        self.assertEqual([x["karakter"] for x in self.plan["oyuncular"]],["duru","jale","mete","nil"])
        with tempfile.TemporaryDirectory() as work:
            modified=Path(work)/"same-intent.json"
            modified.write_bytes(self.raw+b"\n")
            self.assertEqual(self.parse(modified.read_bytes()),self.plan)
            with self.assertRaisesRegex(ValueError,"eşleşmiyor"):
                read_staging(modified,self.story["locations"],self.story["characters"],approved_sha=self.sha)

    def test_malformed_wrong_cast_collision_and_crop_rejected(self):
        for reason in ("duplicate_json","bool","outside_strip","actor_from_other_room","missing",
                       "same_place","duplicate_actor","camera_cropped","unknown_field"):
            with self.subTest(reason=reason):
                plan=copy.deepcopy(self.plan)
                actors=plan["oyuncular"]
                if reason=="duplicate_json":
                    with self.assertRaisesRegex(ValueError,"yinelenen"):self.parse(self.raw.replace(b'"surum": 1',b'"surum": 1, "surum": 1'))
                    continue
                if reason=="bool":actors[0]["x_cm"]=True
                if reason=="outside_strip":actors[0]["y_cm"]=-60
                if reason=="actor_from_other_room":actors[0]["karakter"]="ipek"
                if reason=="missing":actors.pop()
                if reason=="same_place":actors[0].update(x_cm=actors[1]["x_cm"],y_cm=actors[1]["y_cm"])
                if reason=="duplicate_actor":actors[0]["karakter"]=actors[1]["karakter"]
                if reason=="camera_cropped":plan["kamera"].update(y_cm=-355,aci=34)
                if reason=="unknown_field":plan["kamera"]["uri"]="https://example.invalid"
                with self.assertRaises(ValueError):self.parse(json.dumps(plan).encode())

    def test_lock_requires_raw_approval_before_any_renderer(self):
        with tempfile.TemporaryDirectory() as work:
            output=Path(work)/"not-created"
            cmd=[sys.executable,str(CORE/"scripts/story_narrative_review.py"),"uret",
                 "--plan",str(STORY),"--onay",hashlib.sha256(STORY.read_bytes()).hexdigest(),
                 "--mizansen-plani",str(STAGE),"--mizansen-onayi","0"*64,
                 "--cikti",str(output),"--blender","not-called"]
            response=subprocess.run(cmd,capture_output=True,encoding="utf-8",timeout=8)
            self.assertEqual(response.returncode,1)
            self.assertIn("Mizansen onay izi dosyayla eşleşmiyor.",response.stderr)
            self.assertFalse(output.exists())

    def marker_data(self):
        children=[]
        for actor in self.plan["oyuncular"]:
            angle=math.radians(actor["yon"])*.5
            children.append({"extras":{"aura_character_id":actor["karakter"],"aura_actor_facing":actor["yon"]},
                "translation":portable_xyz((actor["x_cm"]/100.,actor["y_cm"]/100.,FLOOR_CM/100.)),
                "rotation":[0.,math.sin(angle),0.,math.cos(angle)]})
        for role,fields in SHOT_ROLES.items():
            children.append({"extras":{"aura_stage_shot":role,"aura_stage_fov":self.plan["kamera"]["aci"]},
                             "translation":portable_xyz(camera_point(self.plan["kamera"],fields))})
        return [{"extras":{"aura_location_id":"avlu","aura_staging_sha256":self.sha},
                 "children":list(range(1,len(children)+1))},*children]

    def test_actual_marker_transforms_and_parentage_not_metadata_alone(self):
        data=self.marker_data()
        self.assertTrue(carries_stage(data))
        self.assertFalse(carries_stage([{"extras":{"aura_character_id":"duru"}}]))
        inspect_stage({"nodes":data,"scenes":[{"nodes":[0]}]},{"id":"avlu"},self.plan,self.sha)
        for tamper in ("position","yaw","root","camera","duplicate_shot","orphan","hidden_root"):
            with self.subTest(tamper=tamper):
                damaged=copy.deepcopy(data)
                if tamper=="position":damaged[1]["translation"][2]+=.01
                if tamper=="yaw":damaged[1]["rotation"]=[0.,0.,0.,1.]
                if tamper=="root":damaged[0]["scale"]=[1.,1.,-1.]
                if tamper=="camera":damaged[-1]["translation"][1]+=.011
                if tamper=="duplicate_shot":damaged.append(damaged[-1])
                if tamper=="orphan":damaged[0]["children"].pop()
                top=[1] if tamper=="hidden_root" else [0]
                with self.assertRaises(ValueError):inspect_stage({"nodes":damaged,"scenes":[{"nodes":top}]},{"id":"avlu"},self.plan,self.sha)
