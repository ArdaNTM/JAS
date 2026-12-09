"""A portrait plan spans the approved package, not the legacy ten-role example."""
import hashlib
import json
from pathlib import Path
import tempfile
import unittest

from test_story_cast_project import project
from story_portrait_plan import MAX_BYTES, parse_portraits, read_portraits
from story_portrait_options import MAX_BYTES as OPTIONS_LIMIT, read_portrait_options
from build_story_game_assets_blender import CAST_PACKAGE_BUDGET


def encode(value):
    return (json.dumps(value,ensure_ascii=False,indent=2)+"\n").encode()


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def actors_and_portfolio(count):
    cast=project(count)["characters"]
    for i,actor in enumerate(cast,start=1):
        actor["id"]=f"kurgu-{i:02}-"+"k"*23  # actual 32-byte token, ensuring nontrivial option size
    rows=[{"karakter":actor["id"],"yuz":"koseli","sac":"yana-taranmis","kas":"kemerli",
           "sac_rengi":"#56443E","iris_rengi":"#5E554A","sac_dokusu":"kivircik","sac_ayrimi":"sag",
           "sac_hacmi":115} for actor in cast]
    return cast,{"surum":2,"portreler":rows}


class ApprovedPortraitBatches(unittest.TestCase):
    def test_exact_source_and_all_four_option_groups_for_20_and_25(self):
        for size in (20,25):
            with self.subTest(count=size), tempfile.TemporaryDirectory() as work:
                source,portraits=actors_and_portfolio(size)
                raw=encode(portraits)
                path=Path(work)/"portre.json"
                path.write_bytes(raw)
                plan,returned,actual=read_portraits(path,source,approved_sha=digest(raw))
                self.assertEqual((returned,actual),(raw,digest(raw)))
                self.assertEqual(plan["portreler"],portraits["portreler"])
                ids=[item["id"] for item in source]
                authored=dict(surum=2,oyku_sha256="b"*64,portre_sha256=actual,
                    ayrintili_iris=ids[::-1],yatay_bakis=ids[::-1],kas_mimigi=ids[::-1],goz_ifadesi=ids[::-1])
                options=Path(work)/"secenek.json"
                raw_options=encode(authored)
                options.write_bytes(raw_options)
                self.assertGreater(len(raw_options),size*4*32)
                consumed,checked=read_portrait_options(options,plan,story_sha="b"*64,
                    portrait_sha=actual,approved_sha=digest(raw_options))
                self.assertEqual(checked,digest(raw_options))
                for kind in ("ayrintili_iris","yatay_bakis","kas_mimigi","goz_ifadesi"):
                    self.assertEqual(consumed[kind],tuple(ids))
                    self.assertEqual(consumed[kind][-1],ids[-1])
                authored["kas_mimigi"][-1]="olmeyen"
                options.write_bytes(encode(authored))
                with self.assertRaisesRegex(ValueError,"bu planda düzenlenmiş"):
                    read_portrait_options(options,plan,story_sha="b"*64,portrait_sha=actual)

    def test_package_never_truncates_higher_count_or_unbound_last_entry(self):
        force=CAST_PACKAGE_BUDGET+1
        cast,plan=actors_and_portfolio(force)
        with self.assertRaisesRegex(ValueError,"Bu paketteki"):
            parse_portraits(encode(plan),cast)
        cast,plan=actors_and_portfolio(25)
        remaining=plan["portreler"][:-1]
        authored=parse_portraits(encode({**plan,"portreler":remaining}),cast)
        self.assertEqual(len(authored["portreler"]),24)
        self.assertNotIn(cast[-1]["id"],[row["karakter"] for row in authored["portreler"]])
        plan["portreler"][-1]["karakter"]=cast[0]["id"]
        with self.assertRaisesRegex(ValueError,"farklı bir karakter"):
            parse_portraits(encode(plan),cast)

    def test_file_size_and_digest_refuse_malformed_inputs_before_native_tools(self):
        cast,plan=actors_and_portfolio(25)
        with self.assertRaisesRegex(ValueError,"16 KiB"):
            parse_portraits(b" "*(MAX_BYTES+1),cast)
        with tempfile.TemporaryDirectory() as work:
            folder=Path(work)
            plan_path=folder/"portre.json"
            plan_path.write_bytes(encode(plan))
            with self.assertRaisesRegex(ValueError,"onay izi dosyayla eşleşmiyor"):
                read_portraits(plan_path,cast,approved_sha="5"*64)
            options_path=folder/"secenek.json"
            options_path.write_bytes(b" "*(OPTIONS_LIMIT+1))
            with self.assertRaisesRegex(ValueError,"8 KiB"):
                read_portrait_options(options_path,plan,story_sha="0"*64,portrait_sha="1"*64)
