"""Approved whole-project local roster planning; no implicit renderer or merge."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

CORE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(CORE/"scripts"))
from build_story_game_assets_blender import parse_story
from story_cast_project import (
    PROJECT_INDEX,PROJECT_SOURCE,REVIEW_SOURCE_BYTES,_new_output,encode,split,validate_files,write_review,
)

SOURCE=CORE/"tests/fixtures/son-seferin-isigi.json"
CLI=CORE/"scripts/story_cast_project.py"


def project(count, *, room_count=3):
    fixture=json.loads(SOURCE.read_bytes())
    original=fixture["characters"]
    rooms=[{**fixture["locations"][i%3],"id":f"oda-{i+1}","label":f"Atölye bölümü {i+1}"}
           for i in range(room_count)]
    actors=[]
    for i in range(count):
        place=0 if room_count==3 and i<count-4 else (i%room_count)
        actors.append({**original[i%len(original)],"id":f"kisi-{i+1}","name":f"Özgün kişi {i+1}",
                       "role":f"{i+1}. çalışma sorumlusu","goal":f"{i+1}. kaydı yerinde inceler.",
                       "location":rooms[place]["id"]})
    return {"surum":1,"title":fixture["title"],"premise":fixture["premise"],
            "locations":rooms,"characters":actors}


class CastProjectSplitTest(unittest.TestCase):
    def test_explicit_30_is_two_verified_editable_plans_without_a_missing_actor(self):
        plan=project(30)
        raw=encode(plan)
        reviewed=split(raw)
        self.assertEqual(len(reviewed.batches),2)
        self.assertEqual([len(x.document["characters"]) for x in reviewed.batches],[25,5])
        self.assertEqual([a for b in reviewed.batches for a in b.document["characters"]],plan["characters"])
        self.assertEqual(reviewed.index["kaynak_sha256"],hashlib.sha256(raw).hexdigest())
        first=reviewed.index["mekanlar"][0]
        self.assertEqual(first["paketler"],[1,2])
        self.assertEqual(first["dayanak_sha256"],hashlib.sha256(encode(plan["locations"][0])).hexdigest())
        for batch,record in zip(reviewed.batches,reviewed.index["paketler"],strict=True):
            self.assertEqual(batch.document,parse_story(batch.raw))
            self.assertEqual(record["sha256"],hashlib.sha256(batch.raw).hexdigest())
            self.assertEqual(record["dosya"],batch.name)

    def test_room_budget_and_different_project_sizes_not_a_fixed_count(self):
        for size,rooms in ((26,5),(51,3),(101,6)):
            with self.subTest(size=size,rooms=rooms):
                plan=project(size,room_count=rooms)
                review=split(encode(plan))
                self.assertEqual(len(review.index["karakterler"]),size)
                self.assertEqual(len(review.index["mekanlar"]),rooms)
                self.assertEqual([a["kimlik"] for a in review.index["karakterler"]],
                                 [a["id"] for a in plan["characters"]])
                self.assertTrue(all(1<=len(b.document["characters"])<=25 and
                                    1<=len(b.document["locations"])<=3 for b in review.batches))

    def test_expanded_utf8_text_uses_native_byte_budget_without_truncating_any_field(self):
        plan=project(25)
        plan["title"]="𐐷"*80
        plan["premise"]="𐐷"*480
        for room in plan["locations"]:
            room["label"]="𐐷"*80
            room["hook"]="𐐷"*260
        for actor in plan["characters"]:
            actor["name"]="𐐷"*52
            actor["role"]="𐐷"*74
            actor["goal"]="𐐷"*180
        review=split(encode(plan))
        self.assertGreater(len(review.batches),1)
        self.assertTrue(all(len(b.raw)<=32768 for b in review.batches))
        self.assertEqual([a for b in review.batches for a in b.document["characters"]],plan["characters"])
        self.assertTrue(all(b.document["premise"]==plan["premise"] for b in review.batches))

    def test_no_silent_duplicates_bad_room_metadata_or_whitespace_rewrites(self):
        for mutation in (lambda p:p["characters"][-1].update(id=p["characters"][0]["id"]),
                         lambda p:p["characters"][-1].update(location="lost"),
                         lambda p:p["characters"][-1].update(role=" Kalem sorumlusu "),
                         lambda p:p["characters"][-1].update(height=True),
                         lambda p:p["locations"].append(p["locations"][0]),
                         lambda p:p["locations"].append({**p["locations"][0],"id":"yalniz"}),
                         lambda p:p["locations"][0].update(kind="portal"),
                         lambda p:p.update(surum=True)):
            plan=project(30)
            mutation(plan)
            with self.assertRaises(ValueError):split(encode(plan))
        with self.assertRaisesRegex(ValueError,"1 MiB"):
            split(b" "*(REVIEW_SOURCE_BYTES+1))
        with self.assertRaisesRegex(ValueError,"yinelenen"):
            split(encode(project(30)).replace(b'"surum":1',b'"surum":1,"surum":1'))

    def test_output_is_new_atomic_and_exact_against_real_files(self):
        review=split(encode(project(30)))
        with tempfile.TemporaryDirectory() as work:
            folder=Path(work)
            result=folder/"packages"
            with patch("story_cast_project.validate_files",side_effect=ValueError("incomplete")):
                with self.assertRaisesRegex(ValueError,"incomplete"):write_review(review,result)
            self.assertEqual(list(folder.iterdir()),[])
            write_review(review,result)
            with self.assertRaisesRegex(ValueError,"henüz oluşturulmamış"):
                write_review(review,result)
            validate_files(review,result)
            batch=result/review.batches[1].name
            batch.write_bytes(batch.read_bytes()+b" ")
            with self.assertRaisesRegex(ValueError,"içerikleri"):validate_files(review,result)
            batch.unlink()
            batch.symlink_to(result/review.batches[0].name)
            with self.assertRaisesRegex(ValueError,"normal"):validate_files(review,result)
            batch.unlink()
            with self.assertRaisesRegex(ValueError,"eksik"):validate_files(review,result)

    def test_intervening_empty_destination_is_not_replaced(self):
        review=split(encode(project(30)))
        with tempfile.TemporaryDirectory() as work:
            folder=Path(work)
            result=folder/"packages"

            def race(stage,target):
                target.mkdir()
                _new_output(stage,target)

            with patch("story_cast_project._new_output",side_effect=race):
                with self.assertRaisesRegex(ValueError,"üzerine yazılmaz"):
                    write_review(review,result)
            self.assertEqual(list(result.iterdir()),[])
            self.assertEqual(list(folder.iterdir()),[result])


class CastProjectCliTest(unittest.TestCase):
    def run_cli(self,*args,expected=0):
        result=subprocess.run([sys.executable,str(CLI),*map(str,args)],
                              capture_output=True,encoding="utf-8",timeout=8)
        self.assertEqual(result.returncode,expected,result.stdout+result.stderr)
        return result.stdout+result.stderr

    def test_exact_source_approved_preview_write_and_recheck(self):
        with tempfile.TemporaryDirectory() as work:
            folder=Path(work)
            source=folder/"owner-source.json"
            target=folder/"output"
            raw=json.dumps(project(30),ensure_ascii=False,indent=2).encode()+b"\n"
            source.write_bytes(raw)
            approval=hashlib.sha256(raw).hexdigest()
            text=self.run_cli("goster","--plan",source)
            self.assertIn(approval,text)
            self.assertIn('"karakter_sayisi": 30',text)
            self.assertFalse(target.exists())
            self.run_cli("paketle","--plan",source,"--onay","0"*64,"--cikti",target,expected=1)
            self.assertFalse(target.exists())
            self.assertIn("3B üretim veya Godot birleştirmesi yapılmadı",
                          self.run_cli("paketle","--plan",source,"--onay",approval,"--cikti",target))
            self.assertEqual((target/PROJECT_SOURCE).read_bytes(),raw)
            self.assertTrue((target/PROJECT_INDEX).is_file())
            self.run_cli("dogrula","--plan",source,"--onay",approval,"--paketler",target)
            source.write_bytes(raw+b" ")
            self.run_cli("dogrula","--plan",source,"--onay",approval,"--paketler",target,expected=1)
            self.assertFalse(list(target.glob("*.glb")))
            self.assertFalse(list(target.glob("*.blend")))


if __name__=="__main__":
    unittest.main()
