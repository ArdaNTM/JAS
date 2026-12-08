"""Split-level plan input and measured solid ramp geometry invariants."""
from collections import Counter
import itertools
import json
from pathlib import Path
import sys
import unittest

CORE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(CORE/"scripts"))
from story_level_plan import Door, RAMP_INSET, Ramp, Room, geometry, parse_level, point, ramp_mesh, ramps

FIXTURES=Path(__file__).with_name("fixtures")
STORY=json.loads((FIXTURES/"son-seferin-isigi.json").read_bytes())["locations"]
BASE=(FIXTURES/"son-sefer-kotlu-mekan.json").read_bytes()
PLAIN=(FIXTURES/"son-sefer-yuruyus-mekani.json").read_bytes()

def parse(value):
    return parse_level(json.dumps(value).encode(),STORY)

class TestSplitLevel(unittest.TestCase):
    def test_existing_flat_recipe_keeps_flat_structural_coordinates(self):
        plan=parse_level(PLAIN,STORY)
        self.assertFalse(list(ramps(plan)))
        self.assertEqual({point(room)[2] for room in plan.rooms},{0})
        self.assertEqual(len([piece for piece in geometry(plan) if piece.kind=="esik"]),len(plan.doors))

    def test_height_limits_and_no_unapproved_or_duplicated_fields(self):
        for bad in (48.5, -24, 120, True, 1, None):
            data=json.loads(BASE)
            data["odalar"][1]["kot_cm"]=bad
            with self.assertRaisesRegex(ValueError,"Oda kotu"):parse(data)
        for bad in ({"surum":1}, {"surum":True}, {"surum":3}):
            data=json.loads(BASE)
            data.update(bad)
            with self.assertRaises(ValueError):parse(data)
        data=json.loads(BASE)
        data["odalar"][2].pop("kot_cm")
        with self.assertRaises(ValueError):parse(data)
        with self.assertRaises(ValueError):
            parse_level(BASE.replace(b'"kot_cm": 24',b'"kot_cm": 24, "kot_cm": 24',1),STORY)

    def test_bad_ramp_connections_fail_and_closed_raised_wall_remains_solid(self):
        data=json.loads(BASE)
        orig=parse(data)
        self.assertEqual({r.id for r in ramps(orig)},{"rampa-giris-maket","rampa-maket-arsiv","rampa-arsiv-tohumluk"})
        self.assertNotIn("rampa-okuma-tohumluk",{p.id for p in geometry(orig)})
        self.assertTrue(any(p.id=="duvar-okuma-kuzey" and p.kind=="duvar" for p in geometry(orig)))
        changes=[
            lambda row: row["gecitler"][0].update(genislik_cm=121),
            lambda row: row["odalar"][1].update(kot_cm=48),
            lambda row: row["odalar"][2].update(kot_cm=48),
        ]
        for change in changes:
            altered=json.loads(BASE)
            change(altered)
            with self.assertRaisesRegex(ValueError,"Kot geçidi"):parse(altered)

    def test_closed_ramp_endpoints_all_four_directions_and_width_limits(self):
        origin=Room("alt","avlu",0,0,"tas",0)
        for (dx,dy),width in itertools.product(((1,0),(-1,0),(0,1),(0,-1)),(95,120)):
            high=Room("ust","avlu",dx,dy,"ahsap",24)
            vertices,faces=ramp_mesh(Ramp("rampa-alt-ust",origin,high,Door("alt","ust",width)))
            self.assertEqual(len(vertices),8)
            self.assertEqual(len(faces),6)
            edges=Counter(tuple(sorted((a,b))) for face in faces for a,b in zip(face,(*face[1:],face[0])))
            self.assertEqual(set(edges.values()),{2})
            forward=lambda p: p[0]*dx+p[1]*dy
            flank=lambda p: p[0]*(-dy)+p[1]*dx
            for index in (4,7):
                self.assertEqual(forward(vertices[index]),RAMP_INSET)
                self.assertEqual(vertices[index][2],0.)
            for index in (5,6):
                self.assertEqual(forward(vertices[index]),2.)
                self.assertEqual(vertices[index][2],.24)
            self.assertEqual(max(map(flank,vertices))-min(map(flank,vertices)),width/100.)

if __name__=="__main__":
    unittest.main()
