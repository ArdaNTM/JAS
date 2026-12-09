"""Sized story plans cannot truncate an approved roster to a convenient ten actors."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from test_story_narrative_ollama import local_server

CORE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(CORE/"scripts"))
from build_story_game_assets_blender import cast_anchor,parse_story,require_story_roster
from story_narrative_review import compile_narrative,bake
from story_quest_route_plan import check_route_positions
from story_practical_light_plan import placement

FIXTURE=CORE/"tests/fixtures/son-seferin-isigi.json"


def roster(count):
    base=json.loads(FIXTURE.read_bytes())
    original=base["characters"]
    people=[]
    for i in range(count):
        person=dict(original[i%len(original)])
        person.update(id=f"oyuncu-{i+1}",name=f"Özgün kişi {i+1}",goal=f"{i+1}. ölçümü inceler.",
                      location=base["locations"][0 if i<=12 else 1+(i%2)]["id"])
        people.append(person)
    base["characters"]=people
    base["locations"]=[row for row in base["locations"] if any(x["location"]==row["id"] for x in people)]
    return base


def raw(value):
    return json.dumps(value,ensure_ascii=False).encode()


class StoryCastRosterTest(unittest.TestCase):
    def test_exact_parsing_no_truncation_or_identity_rewrite(self):
        for count in (1,10,20,25):
            plan=roster(count)
            approved=parse_story(raw(plan))
            self.assertEqual(len(approved["characters"]),count)
            self.assertEqual(approved["characters"],plan["characters"])
        with self.assertRaisesRegex(ValueError,"liste kısaltılmadı"):
            parse_story(raw(roster(26)))

    def test_every_approved_field_location_and_order_is_bound(self):
        plan=parse_story(raw(roster(25)))
        manifest={**plan,"locations":[{**loc,"cast_ids":[a["id"] for a in plan["characters"]
                                                        if a["location"]==loc["id"]]}
                                      for loc in plan["locations"]]}
        require_story_roster(plan,manifest)
        for group,field,replacement in (("locations","label","Başka mekân"),
                                         ("locations","cast_ids",["oyuncu-1"]),
                                         ("characters","goal","Başka hedef")):
            altered=json.loads(raw(manifest))
            altered[group][0][field]=replacement
            with self.assertRaises(ValueError):require_story_roster(plan,altered)
        for rows in (plan["characters"][:-1],list(reversed(plan["characters"]))):
            with self.assertRaises(ValueError):
                require_story_roster(plan,{**manifest,"characters":rows})

    def test_large_spacing_and_guided_route_only_in_reachable_strip(self):
        full=[cast_anchor(i,25,True) for i in range(25)]
        self.assertEqual(len(set(full)),25)
        self.assertTrue(all(-1.8<=x<=1.8 and -2.08<=y<=1.24 and z==.12 for x,y,z in full))
        room=roster(25)["locations"][0]["id"]
        people=[{**a,"location":room} for a in roster(25)["characters"]]
        step={"mekan":room,"karakter":people[9]["id"]}
        check_route_positions({"adimlar":[step]},people,expanded=True)
        with self.assertRaisesRegex(ValueError,"görev koridoruna uzak"):
            check_route_positions({"adimlar":[{**step,"karakter":people[24]["id"]}]},people,expanded=True)
        with self.assertRaisesRegex(ValueError,"60 cm"):
            placement({"lambalar":[{"x_cm":0,"y_cm":124}]},people,expanded=True)
        placement({"lambalar":[{"x_cm":0,"y_cm":124}]},people)

    def test_failed_or_over_budget_bake_leaves_no_partial_target(self):
        with tempfile.TemporaryDirectory() as work:
            folder=Path(work)
            plan=folder/"plan.json"
            target=folder/"editable"
            view=raw(roster(25))
            plan.write_bytes(view)

            def renderer(*args,**unused):
                args[3].mkdir()
                (args[3]/"partial.tmp").touch()
                raise ValueError("renderer blocked")
            with patch("story_narrative_review._bake",side_effect=renderer):
                with self.assertRaisesRegex(ValueError,"renderer blocked"):
                    bake(plan,hashlib.sha256(view).hexdigest(),target,"unused")
            self.assertEqual(list(folder.iterdir()),[plan])
            over=raw(roster(26))
            plan.write_bytes(over)
            with patch("story_narrative_review._bake") as not_called:
                with self.assertRaisesRegex(ValueError,"liste kısaltılmadı"):
                    bake(plan,hashlib.sha256(over).hexdigest(),target,"unused")
            not_called.assert_not_called()
            self.assertFalse(target.exists())

    def test_plain_turkish_labelled_format_applies_same_budget(self):
        header="Öykü: Sessiz iskele\nKonu: Ölçüm ekibi kayıtları inceler."
        room="Mekân: Avlu\nTür: giriş\nÖyküde: Notlar burada birikir."
        character=lambda i: (f"Karakter: Kişi {i}\nRol: Ölçümcü\nMekân: Avlu\nAmaç: {i}. kaydı bulur."
                             "\nBoy: 160 cm\nOmuz: 25 cm\nKol: 33 cm\nRenk: turkuaz\nEşya: kayıt makinesi")
        def rich(count):
            return "\n\n".join([header,room,*[character(i) for i in range(count)]]).encode()
        self.assertEqual(len(json.loads(compile_narrative(rich(25)))["characters"]),25)
        with self.assertRaises(ValueError):compile_narrative(rich(26))


class StoryCountOllamaTest(unittest.TestCase):
    def run_adapter(self, output_count, requested, *, override_approval=None, expected=0):
        plan=roster(output_count)
        canonical=plan["premise"]
        source=canonical.encode()
        approval=override_approval or hashlib.sha256(source).hexdigest()
        def returned(body):body["message"]["content"]=raw(plan).decode()
        with tempfile.TemporaryDirectory() as work, local_server(change=returned) as (port, seen):
            folder=Path(work)
            narrative=folder/"source.txt"
            output=folder/"plan.json"
            narrative.write_bytes(source)
            result=subprocess.run([sys.executable,str(CORE/"scripts/story_narrative_ollama.py"),
                "--model","qwen3:4b","--oyku",str(narrative),"--plan",str(output),
                "--port",str(port),"--kaynak-onayi",approval,"--karakter-sayisi",str(requested)],
                capture_output=True,encoding="utf-8",timeout=8)
            self.assertEqual(result.returncode,expected,result.stdout+result.stderr)
            if expected==0:
                self.assertEqual(len(json.loads(output.read_bytes())["characters"]),requested)
                schema=seen[-1][1]["format"]["properties"]["characters"]
                self.assertEqual((schema["minItems"],schema["maxItems"]),(requested,requested))
                self.assertEqual(seen[-1][1]["messages"][1]["content"],canonical)
            else:
                self.assertFalse(output.exists())
            return [r[0] for r in seen]

    def test_exact_count_20_and_25_and_single_person(self):
        for count in (1,20,25):
            with self.subTest(count=count):
                self.assertEqual(self.run_adapter(count,count),["/api/status","/api/show","/api/chat"])

    def test_wrong_count_no_partial_larger_output_no_request_and_bad_approval(self):
        self.assertEqual(self.run_adapter(20,25,expected=1),["/api/status","/api/show","/api/chat"])
        self.assertEqual(self.run_adapter(25,26,expected=1),[])
        self.assertEqual(self.run_adapter(25,25,override_approval="0"*64,expected=1),[])
