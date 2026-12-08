"""AURA costume authorization and isolated input snapshot regressions."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

CORE=Path(__file__).resolve().parents[1]
SCRIPT=CORE/"scripts"/"story_narrative_review.py"
FIXTURE=Path(__file__).with_name("fixtures")
STORY=FIXTURE/"son-seferin-isigi.json"
COSTUME=FIXTURE/"son-seferin-kiyafetleri.json"
CAST=json.loads(STORY.read_bytes())["characters"]
sys.path.insert(0,str(SCRIPT.parent))
from story_costume_plan import linear, parse_costume  # noqa: E402
from story_narrative_review import bake  # noqa: E402


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


class Review(unittest.TestCase):
    def invoke(self,*args,ok):
        result=subprocess.run([sys.executable,"-B",str(SCRIPT),*map(str,args)],
                              capture_output=True,encoding="utf-8",timeout=10)
        self.assertEqual(result.returncode,0 if ok else 1,result.stdout+result.stderr)
        return result.stdout+result.stderr

    def test_exact_ten_and_color_endpoints(self):
        plan=parse_costume(COSTUME.read_bytes(),CAST)
        self.assertEqual([row["karakter"] for row in plan["kiyafetler"]],[row["id"] for row in CAST])
        self.assertEqual(linear("#0000FF"),(0.,0.,1.,1.))
        self.assertAlmostEqual(linear("#808080")[0],.2158605001,9)
        self.assertEqual(linear("#FFFFFF"),(1.,1.,1.,1.))
        report=self.invoke("goster","--plan",STORY,"--kiyafet-plani",COSTUME,ok=True)
        self.assertIn("Onay izi: "+sha(STORY.read_bytes()),report)
        self.assertIn("Kıyafet onay izi: "+sha(COSTUME.read_bytes()),report)

    def test_reject_foreign_duplicate_values_and_fields(self):
        options={
            "sürüm bool": lambda doc:doc.update(surum=True),
            "yinelenen kişi": lambda doc:doc["kiyafetler"].__setitem__(1,doc["kiyafetler"][0]),
            "yabancı kimlik":lambda doc: doc["kiyafetler"][0].update(karakter="baska"),
            "geçersiz renk":lambda doc:doc["kiyafetler"][0].update(ana_renk="#GGFFAA"),
            "lowercase byte renk":lambda doc:doc["kiyafetler"][0].update(ana_renk="#aabbee"),
            "kontrast yok":lambda doc:doc["kiyafetler"][0].update(ayrinti_rengi=doc["kiyafetler"][0]["ana_renk"]),
            "yasak yol alanı":lambda doc:doc["kiyafetler"][0].update(dosya="/tmp/doku.png"),
            "yasak kıyafet":lambda doc:doc["kiyafetler"][0].update(kiyafet="bilinmeyen"),
            "yasak materyal":lambda doc:doc["kiyafetler"][0].update(kumas="platin"),
            "yasak rölyef":lambda doc:doc["kiyafetler"][0].update(desen="dosyadan"),
            "büyük kadro":lambda doc:doc["kiyafetler"].append(doc["kiyafetler"][0]),
        }
        for label,mutate in options.items():
            with self.subTest(label=label):
                draft=json.loads(COSTUME.read_bytes())
                mutate(draft)
                with self.assertRaises(ValueError):
                    parse_costume(json.dumps(draft).encode(),CAST)
        for raw in [b"{}",b'{"surum":1,"\\u0073urum":1}',b"\x80",b" "*(12_288+1)]:
            with self.assertRaises(ValueError):
                parse_costume(raw,CAST)

    def test_mismatch_and_unpaired_arguments_fail_before_blender(self):
        with tempfile.TemporaryDirectory() as work:
            output=Path(work)/"not-yet"
            prefix=("uret","--plan",STORY,"--onay",sha(STORY.read_bytes()),"--cikti",output,
                    "--blender","aura-blender-yok")
            result=self.invoke(*prefix,"--kiyafet-plani",COSTUME,ok=False)
            self.assertIn("birlikte gerekli",result)
            result=self.invoke(*prefix,"--kiyafet-plani",COSTUME,"--kiyafet-onayi","0"*64,ok=False)
            self.assertIn("Kıyafet onay izi dosyayla eşleşmiyor",result)
            self.assertFalse(output.exists())

    def test_frozen_bytes_and_exact_manifest_membership(self):
        with tempfile.TemporaryDirectory() as work:
            directory=Path(work)
            plan=directory/"kiyafet.json"
            copied=COSTUME.read_bytes()
            plan.write_bytes(copied)
            result=directory/"pose"
            expected=sha(copied)
            def bake_fixture(command,**kwargs):
                positional=command.index("--kiyafet-plani")
                snapshot=Path(command[positional+1])
                plan.write_bytes(b"later caller edit")
                self.assertEqual(snapshot.read_bytes(),copied)
                self.assertIn("--disable-autoexec",command)
                self.assertEqual(command[command.index("--kiyafet-onayi")+1],expected)
                rows=[{"id":entry["karakter"],"local_costume_plan":{"sha256":expected,"plan":entry}}
                      for entry in json.loads(snapshot.read_bytes())["kiyafetler"]]
                result.mkdir()
                (result/"manifest.json").write_text(json.dumps({"brief_sha256":sha(STORY.read_bytes()),"characters":rows}))
            with patch("story_narrative_review.shutil.which",return_value="/fake/blender"), \
                 patch("story_narrative_review.subprocess.run",side_effect=bake_fixture):
                bake(STORY,sha(STORY.read_bytes()),result,"blender",costume_file=plan,costume_sha=expected)
            self.assertEqual(plan.read_bytes(),b"later caller edit")

    def test_unselected_source_cast_are_valid(self):
        one=json.loads(COSTUME.read_bytes())
        one["kiyafetler"]=one["kiyafetler"][:1]
        one["kiyafetler"][0]["desen"]="yalin"
        one["kiyafetler"][0]["ayrinti_rengi"]=one["kiyafetler"][0]["ana_renk"]
        result=parse_costume(json.dumps(one).encode(),CAST)
        self.assertEqual(len(result["kiyafetler"]),1)


if __name__=="__main__":
    unittest.main()
