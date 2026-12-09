"""Compound face scopes are exact approved bytes, never implicit worker grants."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import sys

CORE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(CORE/"scripts"))
from build_story_game_assets_blender import parse_story
from story_character_face_craft import PROFILE,TARGETS,displacement,ring_radii,selected_face,selected_faces
from story_godot_export import read_package
from story_narrative_review import bake
from story_portrait_options import (
    FACE_OPTIONS_SOURCE,FACE_PORTRAIT_SOURCE,FACE_REVIEW_RECORD,check_face_review,
    face_review_record,parse_portrait_options,
)
from story_portrait_plan import parse_portraits
from portrait_production_worker import run as run_one_actor

STORY=CORE/"tests/fixtures/son-seferin-isigi.json"
PORTRAITS=STORY.with_name("son-seferin-portreleri.json")


def encode(value):
    return json.dumps(value,ensure_ascii=False,separators=(",",":")).encode()


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def fixture_recipe(ids):
    fixture=json.loads(PORTRAITS.read_bytes())["portreler"]
    return {"surum":2,"portreler":[
        {**fixture[i%len(fixture)],"karakter":id_,"sac_hacmi":105,"sac_dokusu":"dalgali","sac_ayrimi":"sol"}
        for i,id_ in enumerate(ids)]}


def fixture_options(story_raw,portrait_raw,who):
    return {"surum":3,"oyku_sha256":sha(story_raw),"portre_sha256":sha(portrait_raw),
            "ayrintili_iris":[],"yatay_bakis":[],"kas_mimigi":[],"goz_ifadesi":[],"yuz_isciligi":list(who)}


class MultiFaceOptionsTest(unittest.TestCase):
    def setUp(self):
        story=STORY.read_bytes()
        self.story=story
        self.ids=["ipek","jale","arda"]
        self.portrait=fixture_recipe(self.ids)
        self.portrait_raw=encode(self.portrait)
        self.options=fixture_options(story,self.portrait_raw,["arda","ipek"])
        self.options_raw=encode(self.options)

    def parse(self,raw=None,portrait=None):
        raw=self.options_raw if raw is None else raw
        return parse_portrait_options(raw,self.portrait if portrait is None else portrait,story_sha=sha(self.story),
                                      portrait_sha=sha(self.portrait_raw),approved_sha=sha(raw))

    def test_explicit_v3_order_and_large_native_roster_are_not_cropped(self):
        options,reviewed=self.parse()
        self.assertEqual(options["yuz_isciligi"],("arda","ipek"))
        self.assertEqual(options["goz_ifadesi"],())
        self.assertEqual(reviewed,sha(self.options_raw))
        ids=[f"kisi-{i}" for i in range(1,26)]
        self.portrait=fixture_recipe(ids)
        self.portrait_raw=encode(self.portrait)
        opts=fixture_options(self.story,self.portrait_raw,ids[::-1])
        full,_=self.parse(encode(opts))
        self.assertEqual(full["yuz_isciligi"],tuple(ids[::-1]))
        self.assertEqual(len(parse_portraits(self.portrait_raw,[{"id":i} for i in ids])["portreler"]),25)
        self.assertEqual(len(selected_faces(full["yuz_isciligi"],{r["karakter"]:r for r in self.portrait["portreler"]})),25)

    def test_legacy_receipt_and_single_actor_emitter_unchanged(self):
        legacy=self.options.copy()
        del legacy["yuz_isciligi"]
        legacy["surum"]=2
        legacy["goz_ifadesi"]=["arda","ipek"]
        result,_=self.parse(encode(legacy))
        self.assertEqual(result["goz_ifadesi"],("ipek","arda"))
        self.assertNotIn("yuz_isciligi",result)
        legacy["surum"]=1
        del legacy["goz_ifadesi"]
        legacy["kas_mimigi"]=["ipek"]
        result,_=self.parse(encode(legacy))
        self.assertNotIn("yuz_isciligi",result)
        by_id={row["karakter"]:row for row in self.portrait["portreler"]}
        self.assertEqual(selected_face(["ipek"],by_id),"ipek")
        with self.assertRaisesRegex(ValueError,"yalnız bir karakter"):
            selected_face(["ipek","arda"],by_id)

    def test_scope_before_processing(self):
        variants=[{"surum":True},{"surum":2},{"yuz_isciligi":[]},{"yuz_isciligi":["ipek","ipek"]},
                  {"yuz_isciligi":["sun"]},{"yuz_isciligi":[{"id":"ipek"}]},
                  {"yuz_isciligi":["../ipek"]},{"portre_sha256":"0"*64},{"komut":"bypass"}]
        for edit in variants:
            with self.subTest(edit=edit),self.assertRaises(ValueError):
                self.parse(encode({**self.options,**edit}))
        with self.assertRaisesRegex(ValueError,"v2 portre"):
            self.parse(portrait={**self.portrait,"surum":1})

    def test_bake_refuses_exact_bytes_or_single_actor_override_before_launch(self):
        with tempfile.TemporaryDirectory() as work:
            folder=Path(work)
            portrait=folder/"portre.json"
            receipt=folder/"secenekler.json"
            target=folder/"no-output"
            portrait.write_bytes(self.portrait_raw)
            receipt.write_bytes(self.options_raw)
            args=dict(portrait_file=portrait,portrait_sha=sha(self.portrait_raw),portrait_options_file=receipt)
            with patch("story_narrative_review.shutil.which",side_effect=AssertionError("Renderer resolved")):
                for conflict in ({},{"portrait_options_sha":"0"*64},
                                 {"portrait_options_sha":sha(self.options_raw),"face_actors":("jale",)},
                                 {"portrait_options_sha":sha(self.options_raw),"lid_actors":("ipek",)}):
                    with self.assertRaises(ValueError):
                        bake(STORY,sha(self.story),target,"must-not-launch",**args,**conflict)
                receipt.write_bytes(self.options_raw+b" ")
                with self.assertRaisesRegex(ValueError,"onay izi dosyayla eşleşmiyor"):
                    bake(STORY,sha(self.story),target,"must-not-launch",**args,portrait_options_sha=sha(self.options_raw))
            self.assertFalse(target.exists())

    def test_narrow_actual_ring_does_not_lose_signed_jaw_motion(self):
        for width in (.028,.039,.061):
            with self.subTest(width=width):
                points=[(sign*width*ratio,-.024,-.047) for sign in (-1.,1.) for ratio in (.6,.81,1.)]
                measured=ring_radii(points)[-.047]
                self.assertEqual(measured,width)
                movements=[displacement(x,y,z,TARGETS[1],ring_radius=measured)[0] for x,y,z in points]
                self.assertGreater(max(movements),.004)
                self.assertLess(min(movements),-.004)
                # Cheek lift is fitted horizontally, but must not touch the central nose.
                self.assertGreater(displacement(width*.68,-.031,-.016,TARGETS[0],ring_radius=width)[2],.004)
                self.assertLess(abs(displacement(0.,-.060,-.035,TARGETS[0],ring_radius=width)[2]),.0001)

    def test_existing_mcp_worker_never_adopts_multi_actor_review(self):
        with tempfile.TemporaryDirectory() as work:
            folder=Path(work)
            story=folder/"oyku.json"
            recipe=folder/"portre.json"
            target=folder/"none"
            story.write_bytes(self.story)
            recipe.write_bytes(self.portrait_raw)
            with patch("portrait_production_worker.bake",side_effect=AssertionError("Multi actor must not reach bake")):
                with self.assertRaisesRegex(ValueError,"yalnızca seçilen karakter"):
                    run_one_actor(story=story,story_sha=sha(self.story),portrait=recipe,portrait_sha=sha(self.portrait_raw),
                                  actor="ipek",blender=Path("/not-used"),target=target)
            data=parse_story(self.story)
            actor=next(r for r in data["characters"] if r["id"]=="ipek")
            data["characters"]=[actor]
            data["locations"]=[row for row in data["locations"] if row["id"]==actor["location"]]
            one_story=encode(data)
            one_recipe=encode(fixture_recipe(["ipek"]))
            story.write_bytes(one_story)
            recipe.write_bytes(one_recipe)
            with patch("portrait_production_worker.bake") as worker, patch(
                "portrait_production_worker.read_package",return_value=({"characters":[{"id":"ipek"}]}, {})
            ):
                run_one_actor(story=story,story_sha=sha(one_story),portrait=recipe,portrait_sha=sha(one_recipe),
                              actor="ipek",blender=Path("/not-used"),target=target)
            for flag in ("iris_actors","gaze_actors","brow_actors","lid_actors","face_actors"):
                self.assertEqual(worker.call_args.kwargs[flag],("ipek",))
            self.assertNotIn("portrait_options_file",worker.call_args.kwargs)
            self.assertFalse(target.exists())

    def manifest(self):
        approved,options_sha=self.parse()
        records={row["karakter"]:{"sha256":sha(self.portrait_raw),"plan":row} for row in self.portrait["portreler"]}
        actors=[{"id":who,"local_portrait_plan":records[who]} for who in self.ids]
        for row in actors:
            if row["id"] in {"arda","ipek"}:row["local_face_craft"]=PROFILE
        return {"title":"Öykü","mode":"parametric-game-blockout","external_upload":False,
                "brief_sha256":sha(self.story),"characters":actors,"locations":[{"id":"atolye"}],
                FACE_REVIEW_RECORD:face_review_record(approved,options_sha)}

    def test_receipt_rechecks_actor_positions_fields_and_exact_original_bytes(self):
        manifest=self.manifest()
        self.assertEqual(check_face_review(manifest,self.options_raw,self.portrait_raw)["yuz_isciligi"],["arda","ipek"])
        for bad in (lambda m:m[FACE_REVIEW_RECORD].update(yuz_isciligi=["ipek","arda"]),
                    lambda m:m["characters"][1].update(local_face_craft=PROFILE),
                    lambda m:m["characters"][0].pop("local_face_craft"),
                    lambda m:m["characters"][2].update(local_eye_gaze="hata"),
                    lambda m:m["characters"][1]["local_portrait_plan"]["plan"].update(sac_hacmi=125)):
            value=json.loads(encode(manifest))
            bad(value)
            with self.assertRaises(ValueError):check_face_review(value,self.options_raw,self.portrait_raw)
        for option,portrait in ((self.options_raw+b" ",self.portrait_raw),(self.options_raw,self.portrait_raw+b" ")):
            with self.assertRaises(ValueError):check_face_review(manifest,option,portrait)

    def test_unmatched_manifest_or_sidecar_stops_reader_before_any_glb(self):
        with tempfile.TemporaryDirectory() as work:
            folder=Path(work)
            center=folder/"manifest.json"
            manifest=self.manifest()
            center.write_bytes(encode(manifest))
            (folder/FACE_OPTIONS_SOURCE).write_bytes(self.options_raw)
            (folder/FACE_PORTRAIT_SOURCE).write_bytes(self.portrait_raw)
            manifest["characters"][0].pop("local_face_craft")
            center.write_bytes(encode(manifest))
            with self.assertRaisesRegex(ValueError,"onaylı kaynakla doğrulanamadı"):
                read_package(folder)
            manifest.pop(FACE_REVIEW_RECORD)
            center.write_bytes(encode(manifest))
            with self.assertRaisesRegex(ValueError,"Sürüm 3 makbuzu"):
                read_package(folder)
