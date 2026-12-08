"""Pure local motion-plan validation and approval gates."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

CORE=Path(__file__).resolve().parents[1]
SCRIPT=CORE/"scripts"/"story_narrative_review.py"
FIXTURE=Path(__file__).with_name("fixtures")
STORY=FIXTURE/"son-seferin-isigi.json"
MOTION=FIXTURE/"ipek-selamlama-hareketi.json"
CAST=json.loads(STORY.read_bytes())["characters"]
sys.path.insert(0,str(SCRIPT.parent))
from story_motion_plan import action_data, parse_motion  # noqa: E402


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


class Review(unittest.TestCase):
    def cli(self,*args,ok):
        result=subprocess.run([sys.executable,"-B",str(SCRIPT),*map(str,args)],
                              capture_output=True,encoding="utf-8",timeout=10)
        self.assertEqual(result.returncode,0 if ok else 1,result.stdout+result.stderr)
        return result.stdout+result.stderr

    def test_preview_has_distinct_story_and_motion_hashes(self):
        plan=parse_motion(MOTION.read_bytes(),CAST)
        frames,curves=action_data(plan)
        self.assertEqual(frames,(1,10,18,27,43))
        self.assertEqual(curves["ustKol.L"][2],(8.,-8.,118.))
        out=self.cli("goster","--plan",STORY,"--hareket-plani",MOTION,ok=True)
        self.assertIn(f"Onay izi: {sha(STORY)}",out)
        self.assertIn(f"Hareket onay izi: {sha(MOTION)}",out)

    def test_reject_unknown_bone_target_path_bounds_duplicate_and_invalid_loop(self):
        cases=[
            lambda d:d.update(karakter="yok"),
            lambda d:d.update(klip="exec"),
            lambda d:d["kareler"][2]["kemikler"].update({"os.system":[1,2,3]}),
            lambda d:d["kareler"][2]["kemikler"].update({"ustKol.L":[400,0,0]}),
            lambda d:d["kareler"][2]["kemikler"].update({"ustKol.L":[True,0,0]}),
            lambda d:d["kareler"][2]["kemikler"].update({"ustKol.L":[float("nan"),0,0]}),
            lambda d:d["kareler"][2]["kemikler"].pop("bas"),
            lambda d:d["kareler"][2].update(kare=10),
            lambda d:d["kareler"][3].update(kare=145),
            lambda d:d["kareler"][0].update(kare=2),
            lambda d:d["kareler"][-1]["kemikler"].update({"bas":[0,0,2]}),
        ]
        for change in cases:
            with self.subTest(change=change),self.assertRaises(ValueError):
                data=json.loads(MOTION.read_bytes());change(data)
                parse_motion(json.dumps(data).encode(),CAST)
        for raw in (b"x"*16385,b'{"karakter":"ipek","karakter":"arda"}',b'\xff'):
            with self.assertRaises(ValueError):
                parse_motion(raw,CAST)

    def test_stale_bytes_and_missing_approval_fail_before_blender(self):
        with tempfile.TemporaryDirectory() as work:
            folder=Path(work)
            changed=folder/"changed.json";changed.write_bytes(MOTION.read_bytes()+b"\n")
            output=folder/"output"
            args=["uret","--plan",STORY,"--onay",sha(STORY),"--cikti",output,"--blender","aura-unused-tool"]
            out=self.cli(*args,"--hareket-plani",changed,"--hareket-onayi",sha(MOTION),ok=False)
            self.assertIn("Hareket onay izi dosyayla eşleşmiyor",out)
            out=self.cli(*args,"--hareket-plani",MOTION,ok=False)
            self.assertIn("birlikte gerekli",out)
            self.assertFalse(output.exists())
