"""Approved V4 actor quest uses distinct named, local room boundaries."""
from __future__ import annotations

import copy
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

CORE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(CORE/"scripts"))
from build_story_game_assets_blender import parse_story
from story_quest_passage_plan import check_clearance,coordinates,ends,extras_for,verify_passages
from story_quest_route_plan import check_route,check_route_positions
from story_staging_plan import portable_xyz

STORY=CORE/"tests/fixtures/son-seferin-isigi.json"
OLD=STORY.with_name("son-sefer-gorev-rotasi.json")
CLI=CORE/"scripts/story_narrative_review.py"


def route():
    value=json.loads(OLD.read_bytes())
    value.update(surum=4,oyuncu="jale")
    for step in value["adimlar"]:step["sohbet"]=None
    value["gecitler"]=[
        {"kimlik":"avlu-atolye",
         "cikis":{"mekan":"avlu","ad":"Avlu kemeri","x_cm":171,"derinlik_cm":195},
         "varis":{"mekan":"atolye","ad":"Atölye alt eşiği","x_cm":-170,"derinlik_cm":182}},
        {"kimlik":"atolye-cati",
         "cikis":{"mekan":"atolye","ad":"Üst merdiven ağzı","x_cm":188,"derinlik_cm":190},
         "varis":{"mekan":"cati","ad":"Çatı bağlantısı","x_cm":-175,"derinlik_cm":186}},
    ]
    return value


class QuestPassagePlanTest(unittest.TestCase):
    def setUp(self):
        story=parse_story(STORY.read_bytes())
        self.locations=story["locations"]
        self.cast=story["characters"]
        self.route=route()

    def check(self,value):
        return check_route(value,self.locations,self.cast)

    def test_exact_directional_links_and_optional_v4_dialogue(self):
        checked=self.check(self.route)
        self.assertEqual(checked,self.route)
        self.assertEqual([x[:2] for x in ends(checked,"atolye")],
                         [("avlu-atolye","varis"),("atolye-cati","cikis")])
        self.assertEqual(list(ends(checked,"unknown")),[])
        check_route_positions(checked,self.cast)

    def test_reject_extra_missing_reversed_or_shared_placements(self):
        def changed(mutator):
            value=copy.deepcopy(self.route)
            mutator(value["gecitler"])
            return value
        faults=[changed(lambda r:r.pop()),
                changed(lambda r:r[0]["varis"].update(mekan="cati")),
                changed(lambda r:r[0]["cikis"].update(mekan="atolye")),
                changed(lambda r:r[0]["cikis"].update(x_cm=True)),
                changed(lambda r:r[0]["cikis"].update(derinlik_cm=211)),
                changed(lambda r:r[0].update(allowed_command="open")),
                changed(lambda r:r[1].update(kimlik=r[0]["kimlik"])),
                changed(lambda r:r[1]["cikis"].update(x_cm=-170,derinlik_cm=182)),
                changed(lambda r:r[0]["varis"].update(ad="avlu kemeri "))]
        for value in faults:
            with self.subTest(value=value),self.assertRaises(ValueError):self.check(value)

    def test_actual_clue_distance_before_native_directory_creation(self):
        plan=self.check(self.route)
        check_clearance(plan,"atolye",(.36,-1.62,.16))
        plan["gecitler"][1]["cikis"].update(x_cm=36,derinlik_cm=162)
        with self.assertRaisesRegex(ValueError,"60 cm"):
            check_route_positions(plan,self.cast)

    def test_import_only_bound_and_exact_real_gate_nodes(self):
        wanted=list(ends(self.route,"atolye"))
        def node(key,role,data):
            return {"translation":portable_xyz(coordinates(data)),"extras":extras_for(key,role,data,"a"*64)}
        ordered=[{"children":[1,2],"extras":{"aura_location_id":"atolye"}},
                 *(node(*value) for value in wanted)]
        doc={"nodes":ordered,"scenes":[{"nodes":[0]}]}
        source={"origin":[.36,.16,1.62]}
        self.assertEqual([x["role"] for x in verify_passages(doc,"atolye",self.route,"a"*64,source)],["varis","cikis"])
        for tamper in (lambda d:d["nodes"][1]["extras"].update(aura_gate_route_sha256="b"*64),
                       lambda d:d["nodes"][1]["extras"].update(aura_gate_room="cati"),
                       lambda d:d["nodes"][1]["extras"].update(aura_gate_role="cikis"),
                       lambda d:d["nodes"][1]["extras"].update(aura_gate_title="Onaysız ad"),
                       lambda d:d["nodes"][1]["translation"].__setitem__(0,0.),
                       lambda d:d["nodes"][1].update(mesh=0),
                       lambda d:d["nodes"][2].update(children=[1]),
                       lambda d:d["nodes"][0].update(children=[1]),
                       lambda d:d["nodes"].append(d["nodes"][1])):
            altered=copy.deepcopy(doc)
            tamper(altered)
            with self.assertRaises(ValueError):verify_passages(altered,"atolye",self.route,"a"*64,source)

    def test_same_exact_route_bytes_required_before_render(self):
        with tempfile.TemporaryDirectory() as work:
            folder=Path(work)
            source=folder/"rota.json"
            target=folder/"not-created"
            raw=json.dumps(self.route,ensure_ascii=False).encode()
            source.write_bytes(raw)
            command=[sys.executable,str(CLI),"goster","--plan",str(STORY),"--gorev-rotasi-plani",str(source)]
            answer=subprocess.run(command,capture_output=True,encoding="utf-8",timeout=8)
            self.assertEqual(answer.returncode,0,answer.stderr)
            digest=hashlib.sha256(raw).hexdigest()
            self.assertIn(digest,answer.stdout)
            self.assertIn("Avlu kemeri",answer.stdout)
            source.write_bytes(raw.replace("Avlu kemeri".encode(),"Dış kemer".encode()))
            command=[sys.executable,str(CLI),"uret","--plan",str(STORY),"--onay",hashlib.sha256(STORY.read_bytes()).hexdigest(),
                     "--gorev-rotasi-plani",str(source),"--gorev-rotasi-onayi",digest,
                     "--cikti",str(target),"--blender","not-called"]
            answer=subprocess.run(command,capture_output=True,encoding="utf-8",timeout=8)
            self.assertEqual(answer.returncode,1)
            self.assertIn("Görev rotası onay izi dosyayla eşleşmiyor.",answer.stderr)
            self.assertFalse(target.exists())
