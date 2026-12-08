"""Approved wall kit layout and exact local native handoff."""
from pathlib import Path
import copy
import hashlib
import subprocess
import sys
import tempfile
import unittest

CORE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(CORE/"scripts"))
from build_story_game_assets_blender import parse_story
from story_wall_rack_plan import TRAVEL,check_rack,module_positions,rack_origin,read_rack

STORY=CORE/"tests/fixtures/son-seferin-isigi.json"
PLAN=STORY.with_name("son-sefer-atolye-duvar-rafi.json")


class WallRackTest(unittest.TestCase):
    def setUp(self):
        story=parse_story(STORY.read_bytes())
        self.locations=story["locations"]
        self.plan,self.raw,self.sha=read_rack(PLAN,self.locations)

    def test_module_spacing_respects_outer_rails(self):
        data=self.plan["raf"]
        self.assertEqual(rack_origin(data),(-1.47,2.3,1.3))
        self.assertEqual(TRAVEL,.18)
        for width,module_names in ((135,["saklama","saklama"]),(180,["dosya","acik","saklama"])):
            cells=module_positions({**data,"genislik_cm":width,"moduller":module_names})
            self.assertEqual([x[0] for x in cells],module_names)
            self.assertAlmostEqual(cells[0][1]-cells[0][2]*.5,-(width/100.-.092)*.5)
            self.assertAlmostEqual(cells[-1][1]+cells[-1][2]*.5,(width/100.-.092)*.5)
            for a,b in zip(cells,cells[1:]):
                self.assertAlmostEqual(b[1]-a[1],a[2])

    def test_bad_optional_fields_and_unsupported_wall_are_rejected(self):
        for changed in (
            {"x_cm":-161},{"genislik_cm":181},{"alt_cm":119},{"alt_cm":True},{"renk":"blue"},
            {"id":"../../other"},{"moduller":["acik","dosya"]},{"moduller":["saklama"]},
            {"moduller":["saklama","dosya","acik","dosya"]},{"moduller":["saklama","script"]},{"depth":20},
        ):
            with self.subTest(changed=changed):
                plan=copy.deepcopy(self.plan);plan["raf"].update(changed)
                with self.assertRaises(ValueError):check_rack(plan,self.locations)
        with self.assertRaisesRegex(ValueError,"atölye"):
            check_rack({**self.plan,"mekan":"avlu"},self.locations)

    def test_only_exact_reviewed_bytes_enter_renderer(self):
        command=[sys.executable,str(CORE/"scripts/story_narrative_review.py")]
        digest=hashlib.sha256(STORY.read_bytes()).hexdigest()
        result=subprocess.run([*command,"goster","--plan",str(STORY),"--duvar-rafi-plani",str(PLAN)],
                              capture_output=True,encoding="utf-8",timeout=8)
        self.assertEqual(result.returncode,0,result.stderr)
        self.assertIn("Duvar rafı onay izi: "+self.sha,result.stdout)
        with tempfile.TemporaryDirectory() as work:
            modified=Path(work)/"same-plan.json"
            target=Path(work)/"not-created"
            modified.write_bytes(self.raw+b"\n")
            result=subprocess.run([*command,"uret","--plan",str(STORY),"--onay",digest,
                  "--duvar-rafi-plani",str(modified),"--duvar-rafi-onayi",self.sha,
                  "--cikti",str(target),"--blender","not-called"],capture_output=True,encoding="utf-8",timeout=8)
            self.assertEqual(result.returncode,1)
            self.assertIn("Duvar rafı onay izi dosyayla eşleşmiyor.",result.stderr)
            self.assertFalse(target.exists())
            modified.write_bytes(self.raw.replace(b'"surum": 1',b'"surum": 1, "surum": 1'))
            with self.assertRaisesRegex(ValueError,"yinelenen"):
                read_rack(modified,self.locations)
