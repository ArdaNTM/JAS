"""Exact reviewed gate input, portable hinge geometry and strict landing guards."""
import hashlib
import itertools
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

CORE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(CORE/"scripts"))
from story_level_plan import SWING_DEPTH, SWING_HEIGHT, geometry, leaf_geometry, parse_level

FIX=Path(__file__).with_name("fixtures")
STORY_PATH=FIX/"son-seferin-isigi.json"
STORY=json.loads(STORY_PATH.read_bytes())["locations"]
BASE=(FIX/"son-sefer-kanatli-mekan.json").read_bytes()
PREVIOUS=(FIX/"son-sefer-tavanli-mekan.json").read_bytes()

def parse(value):
    return parse_level(json.dumps(value).encode(),STORY)

class TestGates(unittest.TestCase):
    def test_exact_input_and_unapproved_gate_geometry(self):
        for change in (
            lambda v:v["kanatlar"][0].update(yuzey="http://example.invalid"),
            lambda v:v["kanatlar"][0].update(acilis="giris"),
            lambda v:v["kanatlar"][0].update(a="giris"),
            lambda v:v["kanatlar"][0].update(a="giris",b="maket",acilis="giris"),
            lambda v:v["kanatlar"][0].update(acilis="maket"),
            lambda v:v["kanatlar"][0].update(path="external.glb"),
            lambda v:v["kanatlar"].append(v["kanatlar"][0]),
            lambda v:v["gecitler"][1].update(genislik_cm=131),
        ):
            doc=json.loads(BASE);change(doc)
            with self.assertRaises(ValueError):parse(doc)
        v=json.loads(BASE);v["surum"]=4
        with self.assertRaises(ValueError):parse(v)
        legacy=parse_level(PREVIOUS,STORY)
        self.assertEqual(list(geometry(legacy)),[p for p in geometry(parse_level(BASE,STORY)) if p.kind!="kapi-kanat"])

    def test_hinge_width_and_direction_through_four_axes_and_two_sides(self):
        for (dx,dy),toward,width in itertools.product(((1,0),(-1,0),(0,1),(0,-1)),("a","b"),(95,130)):
            payload=dict(surum=5,
                         odalar=[dict(id="a",mekan="avlu",x=0,y=0,zemin="tas",kot_cm=48),
                                 dict(id="b",mekan="avlu",x=dx,y=dy,zemin="tas",kot_cm=48)],
                         gecitler=[dict(a="a",b="b",genislik_cm=width)],pencereler=[],tavanlar=[],
                         kanatlar=[dict(a="a",b="b",acilis=toward,yuzey="ahsap")],baslangic="a",varis="b")
            leaf,=leaf_geometry(parse(payload))
            sign=1 if toward=="b" else -1
            self.assertEqual(leaf.toward,(dx*sign,dy*sign))
            self.assertEqual(leaf.rotation,-90*sign)
            self.assertEqual(leaf.extent[2],SWING_HEIGHT)
            self.assertEqual(leaf.extent[0 if dx else 1],SWING_DEPTH)
            self.assertAlmostEqual(leaf.width,width/100-.04)
            self.assertAlmostEqual(leaf.hinge[2],.48)
            self.assertAlmostEqual(leaf.hinge[0]+leaf.offset[0],leaf.center[0])
            self.assertAlmostEqual(leaf.hinge[1]+leaf.offset[1],leaf.center[1])

    def test_dressing_conflict_rejected_before_renderer(self):
        sha=lambda raw:hashlib.sha256(raw).hexdigest()
        covering=dict(surum=1,mekan_sha256=sha(BASE),
                      esya=[dict(oda="okuma",kose="kuzeybati",tur="raf",yon=0,renk="#539FAC",yuzey="ahsap")],islar=[])
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)
            scene=path/"mekan.json";scene.write_bytes(BASE)
            dressing=path/"doseme.json";raw=json.dumps(covering).encode();dressing.write_bytes(raw)
            out=path/"output"
            command=[sys.executable,"-B",str(CORE/"scripts"/"story_level_review.py"),"uret",
                     "--oyku-plani",str(STORY_PATH),"--oyku-onayi",sha(STORY_PATH.read_bytes()),
                     "--mekan-plani",str(scene),"--mekan-onayi",sha(BASE),
                     "--doseme-plani",str(dressing),"--doseme-onayi",sha(raw),
                     "--cikti",str(out),"--blender","should-not-run","--godot","should-not-run"]
            check=subprocess.run(command,capture_output=True,encoding="utf-8",timeout=10)
            self.assertEqual(check.returncode,1)
            self.assertIn("Kapı kanadının açılışındaki köşeyi boş bırak",check.stderr)
            self.assertFalse(out.exists())

if __name__=="__main__":
    unittest.main()
