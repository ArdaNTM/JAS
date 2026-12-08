"""Provenance and fail-closed authoring contracts for the local facial plan."""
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
PORTRAIT=FIXTURE/"son-seferin-portreleri.json"
CAST=json.loads(STORY.read_bytes())["characters"]
sys.path.insert(0,str(SCRIPT.parent))
from story_portrait_plan import parse_portraits, read_portraits


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


class Review(unittest.TestCase):
    def invoke(self,*args,ok):
        result=subprocess.run([sys.executable,"-B",str(SCRIPT),*map(str,args)],
                              capture_output=True,encoding="utf-8",timeout=10)
        self.assertEqual(result.returncode,0 if ok else 1,result.stdout+result.stderr)
        return result.stdout+result.stderr

    def test_exact_origins_and_declared_ten(self):
        plan,immutable,stamp=read_portraits(PORTRAIT,CAST,approved_sha=sha(PORTRAIT.read_bytes()))
        self.assertEqual({row["karakter"] for row in plan["portreler"]},{row["id"] for row in CAST})
        self.assertEqual(stamp,sha(immutable))
        result=self.invoke("goster","--plan",STORY,"--portre-plani",PORTRAIT,ok=True)
        self.assertIn("Onay izi: "+sha(STORY.read_bytes()),result)
        self.assertIn("Portre onay izi: "+stamp,result)

    def test_no_external_reference_or_undeclared_fields(self):
        for label,apply in {
            "yabancı kişi": lambda plan:plan["portreler"][0].update(karakter="baska"),
            "gerçek kişi adı": lambda plan:plan["portreler"][0].update(gercek_kisi="External Name"),
            "görsel yolu": lambda plan:plan["portreler"][0].update(yuz_dosyasi="/tmp/fotograf.png"),
            "uri": lambda plan:plan["portreler"][0].update(url="https://example.invalid/person"),
            "geçersiz yüz": lambda plan:plan["portreler"][0].update(yuz="farkli"),
            "geçersiz saç": lambda plan:plan["portreler"][0].update(sac="kaynak"),
            "geçersiz kaş": lambda plan:plan["portreler"][0].update(kas="onceki"),
            "beyaz iris": lambda plan:plan["portreler"][0].update(iris_rengi="#FFFFFF"),
            "yanlış renk": lambda plan:plan["portreler"][0].update(sac_rengi="linear(0)"),
            "yinelenen kişi": lambda plan:plan["portreler"].__setitem__(1,plan["portreler"][0]),
            "geçersiz sürüm": lambda plan:plan.update(surum=True),
        }.items():
            with self.subTest(case=label):
                plan=json.loads(PORTRAIT.read_bytes())
                apply(plan)
                with self.assertRaises(ValueError):
                    parse_portraits(json.dumps(plan).encode(),CAST)
        for raw in [b"{}",b'{"surum":1,"\\u0073urum":1}',b"\x80",b" "*(8192+1)]:
            with self.assertRaises(ValueError):
                parse_portraits(raw,CAST)

    def test_stale_pair_and_approval_fail_before_blender(self):
        with tempfile.TemporaryDirectory() as work:
            output=Path(work)/"not-yet"
            prefix=("uret","--plan",STORY,"--onay",sha(STORY.read_bytes()),"--cikti",output,"--blender","aura-blender-yok")
            result=self.invoke(*prefix,"--portre-plani",PORTRAIT,ok=False)
            self.assertIn("birlikte gerekli",result)
            result=self.invoke(*prefix,"--portre-plani",PORTRAIT,"--portre-onayi","0"*64,ok=False)
            self.assertIn("Portre onay izi dosyayla eşleşmiyor",result)
            self.assertFalse(output.exists())

    def test_subset_does_not_infer_missing_people(self):
        plan=json.loads(PORTRAIT.read_bytes())
        plan["portreler"]=plan["portreler"][1:3]
        approved=parse_portraits(json.dumps(plan).encode(),CAST)
        self.assertEqual([row["karakter"] for row in approved["portreler"]],["koral","ipek"])
