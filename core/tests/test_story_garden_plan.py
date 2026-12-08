"""Pure validation and approval gates for the local garden authoring workflow."""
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
GARDEN=FIXTURE/"cati-bahce-onayi.json"
LOCATIONS=json.loads(STORY.read_bytes())["locations"]
sys.path.insert(0,str(SCRIPT.parent))
from story_garden_plan import parse_garden  # noqa: E402


def sha(source):
    return hashlib.sha256(source.read_bytes()).hexdigest()


class Review(unittest.TestCase):
    def run_cli(self,*args,ok):
        result=subprocess.run([sys.executable,"-B",str(SCRIPT),*map(str,args)],
                              capture_output=True,encoding="utf-8",timeout=10)
        self.assertEqual(result.returncode,0 if ok else 1,result.stdout+result.stderr)
        return result.stdout+result.stderr

    def test_validate_authored_mixed_species_and_preview_separate_digest(self):
        plan=parse_garden(GARDEN.read_bytes(),LOCATIONS)
        self.assertEqual(plan["mekan"],"cati")
        self.assertEqual({row["tur"] for row in plan["bitkiler"] if row["yatak"]=="sol"},
                         {"al-yaprak","koku-otu"})
        result=self.run_cli("goster","--plan",STORY,"--bahce-plani",GARDEN,ok=True)
        self.assertIn(f"Onay izi: {sha(STORY)}",result)
        self.assertIn(f"Bahçe onay izi: {sha(GARDEN)}",result)

    def test_reject_out_of_bed_overlap_non_roof_duplicate_and_non_data(self):
        for path,val in (
            (("mekan",),"avlu"), (("bitkiler",0,"y_cm"),90), (("bitkiler",0,"boy_cm"),True),
            (("bitkiler",0,"id"),"al-sol"), (("bitkiler",0,"tur"),"file:///tmp/other"),
            (("bitkiler",0,"x_cm"),-13), (("bitkiler",1,"x_cm"),-55),
            (("bitkiler",0,"boy_cm"),float("nan")), (("bitkiler",0,"id"),"../deneme"),
        ):
            root=json.loads(GARDEN.read_bytes())
            pointer=root
            for prop in path[:-1]:
                pointer=pointer[prop]
            pointer[path[-1]]=val
            if (path[-1],val) in (("x_cm",-13),("x_cm",-55)):
                root["bitkiler"][0]["y_cm"]=root["bitkiler"][1]["y_cm"]
            with self.subTest(path=path,val=val),self.assertRaises(ValueError):
                parse_garden(json.dumps(root).encode(),LOCATIONS)
        for raw in (b"x"*8193,b'{"mekan":"cati","mekan":"avlu"}',b'\xff'):
            with self.assertRaises(ValueError):
                parse_garden(raw,LOCATIONS)

    def test_changed_bytes_fail_before_blender_or_output(self):
        with tempfile.TemporaryDirectory() as work:
            folder=Path(work)
            changed=folder/"changed.json"
            changed.write_bytes(GARDEN.read_bytes()+b"\n")
            output=folder/"output"
            args=["uret","--plan",STORY,"--onay",sha(STORY),"--cikti",output,"--blender","aura-unused-tool"]
            result=self.run_cli(*args,"--ayrintili-mekan","--bahce-plani",changed,"--bahce-onayi",sha(GARDEN),ok=False)
            self.assertIn("Bahçe onay izi dosyayla eşleşmiyor",result)
            self.assertFalse(output.exists())
            result=self.run_cli(*args,"--bahce-plani",GARDEN,"--bahce-onayi",sha(GARDEN),ok=False)
            self.assertIn("birlikte gerekli",result)
            self.assertFalse(output.exists())
