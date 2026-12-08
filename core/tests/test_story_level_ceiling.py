"""Exact bounded roof input, physical skylight, and prior-v3 preservation."""
import itertools
import json
from pathlib import Path
import sys
import unittest

CORE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(CORE/"scripts"))
from story_level_plan import CEILING_DEPTH, CEILING_FINISH, ROOM_SIZE, WALL_HEIGHT
from story_level_plan import Ceiling, Room, ceiling_geometry, geometry, parse_level

FIX=Path(__file__).with_name("fixtures")
STORY=json.loads((FIX/"son-seferin-isigi.json").read_bytes())["locations"]
BASE=(FIX/"son-sefer-tavanli-mekan.json").read_bytes()
WINDOWS=(FIX/"son-sefer-pencereli-mekan.json").read_bytes()

def parse(value):
    return parse_level(json.dumps(value).encode(),STORY)

class RoofTest(unittest.TestCase):
    def test_strict_envelope_and_no_unknown_content(self):
        for width in (-60, 59, 61, 169, 99.5, True, None):
            value=json.loads(BASE)
            value["tavanlar"][1]["aciklik_cm"]=width
            with self.assertRaisesRegex(ValueError,"Tepe açıklığı"):parse(value)
        for modify in (
            lambda v:v["tavanlar"].append(v["tavanlar"][0]),
            lambda v:v["tavanlar"][0].update(oda="olmayan"),
            lambda v:v["tavanlar"][0].update(yuzey="https://example.invalid"),
            lambda v:v["tavanlar"][0].update(uri="filename"),
            lambda v:v.update(surum=3),
            lambda v:v["tavanlar"].clear() or v.pop("tavanlar"),
        ):
            value=json.loads(BASE);modify(value)
            with self.assertRaises(ValueError):parse(value)

    def test_exact_area_and_height_without_overlap(self):
        test_room=Room("oda","avlu",1,-2,"tas",72)
        for width,finish in itertools.product((0,*range(60,161,10)),CEILING_FINISH):
            slabs=list(ceiling_geometry(test_room,Ceiling(test_room.id,width,finish)))
            self.assertEqual(len(slabs),4 if width else 1)
            self.assertEqual({s.kind for s in slabs},{"tavan"})
            self.assertEqual({s.tone for s in slabs},{CEILING_FINISH[finish]})
            areas=[]
            bounds=[]
            for slab in slabs:
                x,y,z=slab.extent
                self.assertGreater(min(x,y,z),0)
                self.assertEqual(z,CEILING_DEPTH)
                self.assertAlmostEqual(slab.center[2]-z/2,WALL_HEIGHT+.72)
                areas.append(x*y)
                cx,cy=slab.center[:2]
                bounds.append((cx-x/2,cx+x/2,cy-y/2,cy+y/2))
            self.assertAlmostEqual(sum(areas),ROOM_SIZE**2-(width/100)**2)
            for a,b in itertools.combinations(bounds,2):
                intersection=max(0.,min(a[1],b[1])-max(a[0],b[0]))*max(0.,min(a[3],b[3])-max(a[2],b[2]))
                self.assertAlmostEqual(intersection,0.)

    def test_outside_roof_additions_unchanged_v3_even_on_raised_layout(self):
        old=parse_level(WINDOWS,STORY)
        new=parse_level(BASE,STORY)
        self.assertEqual(old.windows,new.windows)
        self.assertEqual(list(geometry(old)),[p for p in geometry(new) if p.kind!="tavan"])
        self.assertEqual([r.id for r in old.rooms],[r.id for r in new.rooms])

if __name__=="__main__":
    unittest.main()
