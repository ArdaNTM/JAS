"""Exact bounded interlocks and a graph witness independent of physical tests."""
import json
from pathlib import Path
import sys
import unittest

CORE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(CORE/"scripts"))
from story_level_plan import geometry, interaction_route, panel_geometry, parse_level

FIX=Path(__file__).with_name("fixtures")
STORY=json.loads((FIX/"son-seferin-isigi.json").read_bytes())["locations"]
BASE=(FIX/"son-sefer-kilitli-mekan.json").read_bytes()

def parse(value):
    return parse_level(json.dumps(value).encode(),STORY)

def chain(size):
    rooms=[dict(id=f"oda-{i}",mekan="avlu",x=i-4,y=0,zemin="tas",kot_cm=0) for i in range(size+1)]
    doors=[dict(a=a["id"],b=b["id"],genislik_cm=110) for a,b in zip(rooms,rooms[1:])]
    gates=[dict(a=d["a"],b=d["b"],acilis=d["b"],yuzey="ahsap") for d in doors]
    locks=[dict(a=d["a"],b=d["b"],kumanda_oda=d["a"],cephe="kuzey") for d in doors]
    return dict(surum=6,odalar=rooms,gecitler=doors,baslangic=rooms[0]["id"],varis=rooms[-1]["id"],
                pencereler=[],tavanlar=[],kanatlar=gates,kilitler=locks)

class TestInterlocks(unittest.TestCase):
    def test_strict_walls_and_schema(self):
        for change in (
            lambda v:v["kilitler"][0].update(cephe="bati"),
            lambda v:v["kilitler"][0].update(cephe="dogu"),
            lambda v:v["kilitler"][0].update(kumanda_oda="olmayan"),
            lambda v:v["kilitler"][0].update(a="giris"),
            lambda v:v["kilitler"][0].update(uri="outside.bin"),
            lambda v:v["kilitler"].append(v["kilitler"][0]),
            lambda v:v.update(surum=5),
        ):
            value=json.loads(BASE);change(value)
            with self.assertRaises(ValueError):parse(value)

    def test_self_lock_and_dependency_cycles_fail_before_bake(self):
        self_lock=json.loads(BASE)
        self_lock["kilitler"][0].update(kumanda_oda="okuma")
        with self.assertRaisesRegex(ValueError,"kumandaların hepsine".capitalize()):
            parse(self_lock)
        cycle=chain(3)
        cycle["kilitler"][0]["kumanda_oda"]="oda-2"
        cycle["kilitler"][1]["kumanda_oda"]="oda-1"
        cycle["kilitler"][2]["cephe"]="guney"
        with self.assertRaisesRegex(ValueError,"kapalı kilit zincirini"):
            parse(cycle)

    def test_canonical_chain_reaches_all_eight_without_using_locked_edges(self):
        recipe=chain(8)
        route=interaction_route(parse(recipe))
        gates=[step["kapi"] for step in route["adimlar"]]
        self.assertEqual(gates,[f"kapi-kanat-oda-{i}-oda-{i+1}" for i in range(8)])
        self.assertEqual([step["canlandir"] for step in route["adimlar"]],[["oda-0"],*
                         ([f"oda-{i-1}",f"oda-{i}"] for i in range(1,8))])
        self.assertEqual(route["varis"],["oda-7","oda-8"])
        recipe["kilitler"].reverse()
        self.assertEqual(interaction_route(parse(recipe)),route)

    def test_outputs_are_local_and_v5_structural_geometry_is_preserved(self):
        model=parse_level(BASE,STORY)
        legacy=json.loads(BASE);legacy["surum"]=5;legacy.pop("kilitler")
        self.assertEqual([p for p in geometry(model) if not p.kind.startswith("kilit-")],list(geometry(parse(legacy))))
        parts=list(panel_geometry(model))
        self.assertEqual([p.kind for _,p in parts],["kilit-panel","kilit-sinyal"])
        _,plate=parts[0];_,signal=parts[1]
        self.assertAlmostEqual(plate.center[1],-1.865)
        self.assertGreater(signal.center[1],plate.center[1])
        self.assertAlmostEqual(plate.center[2],1.32)
        self.assertAlmostEqual(signal.center[2],1.36)

    def test_ambiguous_hyphenated_gate_identity_rejected_before_bake(self):
        layout=chain(3)
        replacements={"oda-0":"a-b","oda-1":"c","oda-2":"a","oda-3":"b-c"}
        for room in layout["odalar"]:room["id"]=replacements[room["id"]]
        for group in ("gecitler","kanatlar"):
            for row in layout[group]:
                for field in row.keys()&{"a","b","acilis"}:row[field]=replacements[row[field]]
        layout.update(baslangic="a-b",varis="b-c",kilitler=[])
        with self.assertRaisesRegex(ValueError,"kimlikleri birleşince çakışıyor"):
            parse(layout)

if __name__=="__main__":
    unittest.main()
