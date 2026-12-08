"""Exact bounded window input and physically split exterior walls."""
import itertools
import json
import math
from pathlib import Path
import sys
import unittest

CORE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(CORE/"scripts"))
from story_level_plan import WALL_DIRECTIONS, WINDOW_FRAME, WINDOW_PANE, geometry, parse_level

FIX=Path(__file__).with_name("fixtures")
STORY=json.loads((FIX/"son-seferin-isigi.json").read_bytes())["locations"]
BASE=(FIX/"son-sefer-pencereli-mekan.json").read_bytes()
UP=(FIX/"son-sefer-kotlu-mekan.json").read_bytes()

def parse(value):
    return parse_level(json.dumps(value).encode(),STORY)

class TestWindows(unittest.TestCase):
    def test_exact_input_width_sill_height_glass_and_ext_wall_only(self):
        value=json.loads(BASE)
        variants=[
            dict(cephe="dogu"), dict(cephe="bilinmeyen"), dict(oda="bilinmeyen"),
            dict(genislik_cm=69),dict(genislik_cm=161),dict(genislik_cm=True),
            dict(denizlik_cm=89),dict(yukseklik_cm=61),dict(cam="https://example.invalid"),
            dict(uri="/tmp/x"),
        ]
        for change in variants:
            row=json.loads(BASE)
            row["pencereler"][0].update(change)
            with self.assertRaises(ValueError):
                parse(row)
        value["pencereler"].append(value["pencereler"][0])
        with self.assertRaisesRegex(ValueError,"duvar başına tek pencere"):
            parse(value)
        value["pencereler"]*=10
        with self.assertRaisesRegex(ValueError,"En fazla 32"):
            parse(value)

    def test_frame_panels_fit_exact_open_area_in_all_directions_and_bounds(self):
        for side,width,sill,height in itertools.product(WALL_DIRECTIONS,(70,160),(90,130),(60,90)):
            # Use a fixture with a single center room and one adjacent room on
            # the opposite side so every facade may be tested in isolation.
            dx,dy=WALL_DIRECTIONS[side]
            choice=dict(oda="oda",cephe=side,genislik_cm=width,denizlik_cm=sill,yukseklik_cm=height,cam="saydam")
            doc=dict(surum=3,odalar=[dict(id="oda",mekan="avlu",x=0,y=0,zemin="tas",kot_cm=48),
                                    dict(id="diger",mekan="avlu",x=-dx,y=-dy,zemin="tas",kot_cm=48)],
                     gecitler=[dict(a="oda",b="diger",genislik_cm=110)],baslangic="oda",varis="diger",pencereler=[choice])
            all_pieces={p.id:p for p in geometry(parse(doc))}
            sample=all_pieces["pencere-cam-oda-"+side]
            axis=0 if dx else 1
            flank=1-axis
            self.assertEqual(sample.kind,WINDOW_PANE)
            self.assertAlmostEqual(sample.center[axis],2.*(dx or dy))
            self.assertAlmostEqual(sample.extent[axis],.009)
            self.assertAlmostEqual(sample.extent[flank],width/100)
            self.assertAlmostEqual(sample.extent[2],height/100)
            low=.48+sill/100
            high=low+height/100
            self.assertAlmostEqual(sample.center[2],(low+high)/2)
            ID="pencere-cerceve-oda-"+side
            lower=all_pieces[ID+"-alt"];upper=all_pieces[ID+"-ust"]
            self.assertEqual(lower.kind,WINDOW_FRAME)
            self.assertAlmostEqual(lower.center[2]+lower.extent[2]/2,low)
            self.assertAlmostEqual(upper.center[2]-upper.extent[2]/2,high)
            for name in ("sol","sag"):
                jamb=all_pieces[ID+"-"+name]
                self.assertAlmostEqual(abs(jamb.center[flank])-jamb.extent[flank]/2,width/200)
            self.assertTrue(all(math.isfinite(v) for piece in (sample,lower,upper) for v in piece.center+piece.extent))
            self.assertNotIn("duvar-oda-"+side,all_pieces)
            self.assertIn("duvar-oda-"+side+"-denizlik",all_pieces)
            doc["pencereler"][0]["cam"]="acik"
            self.assertNotIn("pencere-cam-oda-"+side,{p.id for p in geometry(parse(doc))})

    def test_v2_without_windows_stays_identical_when_empty_v3(self):
        old=parse_level(UP,STORY)
        new=json.loads(UP);new["surum"]=3;new["pencereler"]=[]
        self.assertEqual(list(geometry(old)),list(geometry(parse(new))))

if __name__=="__main__":
    unittest.main()
