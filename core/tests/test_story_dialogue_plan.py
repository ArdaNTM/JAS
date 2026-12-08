"""Exact bounded Turkish mouth keyframe authoring, no recordings or remote inputs."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

CORE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(CORE/"scripts"))
from story_dialogue_plan import MAX_BYTES, parse_dialogue, read_dialogue

FIXTURE=Path(__file__).with_name("fixtures")
STORY=FIXTURE/"son-seferin-isigi.json"
PLAN=FIXTURE/"son-seferin-diyalogu.json"
CHARACTERS=json.loads(STORY.read_bytes())["characters"]

def check(value):
    return parse_dialogue(json.dumps(value).encode(),CHARACTERS)

class DialoguePlanTests(unittest.TestCase):
    def test_exact_canonical_fixture_approval_uses_raw_bytes(self):
        plan,raw,digest=read_dialogue(PLAN,CHARACTERS)
        self.assertEqual(plan["karakter"],"ipek")
        self.assertEqual(digest,hashlib.sha256(raw).hexdigest())
        with tempfile.TemporaryDirectory() as temp:
            reflow=Path(temp)/"same.json"
            reflow.write_bytes(raw+b"\n")
            self.assertEqual(check(json.loads(raw)),plan)
            with self.assertRaisesRegex(ValueError,"onay izi dosyayla"):
                read_dialogue(reflow,CHARACTERS,approved_sha=digest)

    def test_fields_frames_rest_and_pose_names_fail_closed(self):
        for modify in (
            lambda v:v.update(ses="/tmp/v.wav"),
            lambda v:v.update(karakter="olmayan"),
            lambda v:v.update(surum=True),
            lambda v:v["kareler"][0].update(kare=2),
            lambda v:v["kareler"][0].update(agiz="m"),
            lambda v:v["kareler"][1].update(kare=True),
            lambda v:v["kareler"][2].update(kare=6),
            lambda v:v["kareler"][2].update(kare=242),
            lambda v:v["kareler"][2].update(agiz="bilinmeyen"),
            lambda v:v["kareler"][2].update(uri="outside.bin"),
            lambda v:v["kareler"][-1].update(agiz="u"),
            lambda v:v.update(kareler=v["kareler"][:3]),
            lambda v:v.update(kareler=[{"kare":i+1,"agiz":"dinlen"} for i in range(49)]),
            lambda v:v.update(kareler=[dict(kare=1,agiz="dinlen"),dict(kare=2,agiz="a"),
                                       dict(kare=3,agiz="a"),dict(kare=13,agiz="dinlen")]),
        ):
            value=json.loads(PLAN.read_bytes())
            modify(value)
            with self.assertRaises(ValueError):check(value)
        with self.assertRaises(ValueError):
            parse_dialogue(PLAN.read_bytes().replace(b'"surum": 1,',b'"surum": 1, "surum": 1,'),CHARACTERS)
        with self.assertRaises(ValueError):
            parse_dialogue(b" "*MAX_BYTES+PLAN.read_bytes(),CHARACTERS)

    def test_command_reports_exact_draft_without_running_blender(self):
        tool=CORE/"scripts"/"story_narrative_review.py"
        with tempfile.TemporaryDirectory() as temp:
            folder=Path(temp)
            out=folder/"no-build"
            read=subprocess.run([sys.executable,"-B",str(tool),"goster","--plan",str(STORY),"--diyalog-plani",str(PLAN)],
                                capture_output=True,encoding="utf-8",timeout=10)
            self.assertEqual(read.returncode,0,read.stderr)
            digest=hashlib.sha256(PLAN.read_bytes()).hexdigest()
            self.assertIn("Diyalog onay izi: "+digest,read.stdout)
            command=[sys.executable,"-B",str(tool),"uret","--plan",str(STORY),"--onay",hashlib.sha256(STORY.read_bytes()).hexdigest(),
                     "--diyalog-plani",str(PLAN),"--diyalog-onayi","0"*64,"--blender","not-installed",
                     "--cikti",str(out)]
            wrong=subprocess.run(command,capture_output=True,encoding="utf-8",timeout=10)
            self.assertNotEqual(wrong.returncode,0)
            self.assertIn("Diyalog onay izi dosyayla eşleşmiyor.",wrong.stderr)
            self.assertFalse(out.exists())

if __name__=="__main__":
    unittest.main()
