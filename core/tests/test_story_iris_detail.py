"""Original iris microdetail and selected-only local CLI checks."""
import hashlib
from pathlib import Path
import math
import subprocess
import sys
import tempfile
import unittest

CORE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(CORE/"scripts"))
from character_iris_detail_blender import RADII,SLICES,iris_mesh
from story_costume_plan import linear

STORY=Path(__file__).with_name("fixtures")/"son-seferin-isigi.json"

class IrisMaterialTest(unittest.TestCase):
    def test_exact_closed_radial_geometry_and_distinct_eye_colors(self):
        iris=linear("#516576")
        args=((0.,0.,0.),.004,.0038,.001,"ipek")
        left,faces,colors=iris_mesh(*args,"L",iris)
        right,_,other=iris_mesh(*args,"R",iris)
        self.assertEqual(len(left),(len(RADII)+3)*SLICES+2)
        self.assertEqual(len(colors),len(left))
        self.assertEqual(sum(len(face)-2 for face in faces),2*(len(left)-2))
        self.assertNotEqual(left,right);self.assertNotEqual(colors,other)
        self.assertEqual((left,faces,colors),iris_mesh(*args,"L",iris))
        self.assertGreater(len(set(colors)),600)
        self.assertNotEqual(colors,iris_mesh(*args,"L",linear("#79503C"))[2])
        edges={}
        for face in faces:
            for a,b in zip(face,(*face[1:],face[0])):
                key=tuple(sorted((a,b)));edges[key]=edges.get(key,0)+1
        self.assertEqual(set(edges.values()),{2})
        self.assertTrue(all(math.isfinite(v) and 0<v<=1 for color in colors for v in color))
        center=colors[0];collar=colors[RADII.index(.63)*SLICES]
        limbus=colors[RADII.index(1.)*SLICES]
        self.assertGreater(sum(collar[:3]),sum(center[:3])*1.5)
        self.assertGreater(sum(collar[:3]),sum(limbus[:3])*1.5)

    def test_unknown_or_duplicate_actor_rejected_before_renderer(self):
        sha=hashlib.sha256(STORY.read_bytes()).hexdigest()
        with tempfile.TemporaryDirectory() as work:
            for ids in (["olmayan"],["ipek","ipek"]):
                destination=Path(work)/"not-generated"
                command=[sys.executable,"-B",str(CORE/"scripts"/"story_narrative_review.py"),
                         "uret","--plan",str(STORY),"--onay",sha,"--cikti",str(destination),"--blender","do-not-run"]
                for actor in ids:command.extend(["--ayrintili-iris",actor])
                result=subprocess.run(command,capture_output=True,encoding="utf-8",timeout=10)
                self.assertEqual(result.returncode,1)
                self.assertIn("Ayrıntılı iris için öyküdeki farklı karakter kimliklerini seç.",result.stderr)
                self.assertFalse(destination.exists())

if __name__=="__main__":
    unittest.main()
