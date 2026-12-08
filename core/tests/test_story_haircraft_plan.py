"""Exact bounded optional hair craft and genuinely distinct scalp guides."""
import hashlib
import json
import math
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from character_haircraft_blender import LOD_COUNTS,ZONES,guides,haircraft,sculpt_scalp
from story_portrait_plan import parse_portraits,read_portraits

HERE=Path(__file__).with_name("fixtures")
STORY=json.loads((HERE/"son-seferin-isigi.json").read_bytes())["characters"]
PLAN=HERE/"son-seferin-sac-isciligi.json"
V1=HERE/"son-seferin-portreleri.json"

class HaircraftTests(unittest.TestCase):
    def test_strict_versions_and_raw_approval(self):
        plan,original,sha=read_portraits(PLAN,STORY)
        self.assertEqual(sha,hashlib.sha256(original).hexdigest())
        self.assertEqual(parse_portraits(V1.read_bytes(),STORY)["surum"],1)
        for modify in (
            lambda d:d.update(surum=1),
            lambda d:d["portreler"][0].update(sac_dokusu="dosya"),
            lambda d:d["portreler"][0].update(sac_ayrimi="geri"),
            lambda d:d["portreler"][0].update(sac_hacmi=106),
            lambda d:d["portreler"][0].update(sac_hacmi=True),
            lambda d:d["portreler"][0].update(saç_kaynagi="/tmp/kopya"),
            lambda d:d["portreler"][0].pop("sac_dokusu"),
        ):
            candidate=json.loads(original)
            modify(candidate)
            with self.assertRaises(ValueError):
                parse_portraits(json.dumps(candidate).encode(),STORY)
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/"same.json"
            path.write_bytes(original+b"\n")
            with self.assertRaisesRegex(ValueError,"onay izi dosyayla"):
                read_portraits(path,STORY,approved_sha=sha)
        self.assertEqual({row["sac_dokusu"] for row in plan["portreler"]},set(LOD_COUNTS))

    def test_closed_real_geometry_and_scoped_materials_for_each_style(self):
        plans=parse_portraits(PLAN.read_bytes(),STORY)["portreler"]
        fingerprints=set()
        for recipe in plans:
            rows=[]
            for ring in range(10):
                fraction=ring/9
                points=[]
                for index in range(44):
                    angle=math.tau*index/44
                    points.append(sculpt_scalp(fraction,angle,.034,.09,.007,math.cos(fraction*1.43),1.,1.,recipe))
                rows.append(points)
            clusters=haircraft(rows,1.0,recipe)
            self.assertEqual(sum(row[-1] for row in clusters),LOD_COUNTS[recipe["sac_dokusu"]])
            self.assertEqual({zone for zone,*_ in clusters},set(ZONES))
            self.assertEqual({tone for _,tone,*_ in clusters},{0,1,2})
            for _,_,points,faces,_ in clusters:
                self.assertTrue(all(math.isfinite(coord) for p in points for coord in p))
                edges={}
                for face in faces:
                    for a,b in zip(face,(*face[1:],face[0])):
                        edge=tuple(sorted((a,b)))
                        edges[edge]=edges.get(edge,0)+1
                self.assertEqual(set(edges.values()),{2})
            fingerprints.add(tuple((zone,tone,len(points),count) for zone,tone,points,faces,count in clusters))
        self.assertEqual(len(fingerprints),3)

    def test_authored_part_mirrors_asymmetry_and_volume_changes_surface(self):
        data={"sac_dokusu":"dalgali","sac_ayrimi":"sol","sac_hacmi":105}
        other={**data,"sac_ayrimi":"sag"}
        volume={**data,"sac_hacmi":125}
        sample=lambda p:sculpt_scalp(.48,-math.pi/2,.045,.093,.003,.79,1.,1.,p)
        self.assertNotEqual(sample(data),sample(other))
        self.assertNotEqual(sample(data),sample(volume))
        self.assertNotEqual(list(guides(data)),list(guides(other)))

if __name__=="__main__":
    unittest.main()
