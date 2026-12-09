"""Actual local TCP Ollama entry proof for review-only distinct role proposals."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from test_story_narrative_ollama import local_server

CORE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(CORE/"scripts"))
from build_story_game_assets_blender import parse_story
from story_role_proposal import ROLE_REVIEW_LIMIT,proposal

SCRIPT=CORE/"scripts/story_narrative_ollama.py"
SOURCE=b"\xef\xbb\xbf Konkordaki kirik saat onarilir.\r\nCesme kayitlari once incelenir. "
TEXT=SOURCE.decode("utf-8-sig").strip()
SHA=hashlib.sha256(SOURCE).hexdigest()


def roles(count=3):
    return {"onerilen_sayi":count,"gerekce":"Kayıt, saha incelemesi ve onarım aynı öncülde birleşiyor.",
            "roller":[{"kimlik":f"rol-{i+1}","rol":f"{i+1}. çalışma sorumlusu",
                       "amac":f"{i+1}. kayıt bölümünü karşılaştırmak.",
                       "gerekce":f"{i+1}. ölçüm eksik kaldığında olay ilerlemiyor."}
                      for i in range(count)]}


def reply(item,*,done_reason="stop",remote=None):
    def amend(envelope):
        envelope["message"]["content"]=json.dumps(item,ensure_ascii=False)
        envelope["done_reason"]=done_reason
        if remote is not None:envelope["remote_host"]=remote
    return amend


class RolesOllamaTest(unittest.TestCase):
    def setUp(self):
        work=tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.folder=Path(work.name)
        self.source=self.folder/"oyku.txt"
        self.output=self.folder/"kadro-onerisi.json"
        self.source.write_bytes(SOURCE)

    def cli(self,port,*,mode=("--rol-onerisi",),extra=(),model="qwen3:4b",approved=SHA,expected=0):
        proc=subprocess.run([sys.executable,str(SCRIPT),"--oyku",str(self.source),"--plan",str(self.output),
                             "--port",str(port),"--model",model,*mode,
                             *(["--kaynak-onayi",approved] if approved is not None else []),*extra],
                            capture_output=True,encoding="utf-8",timeout=8)
        self.assertEqual(proc.returncode,expected,proc.stdout+proc.stderr)
        return proc.stdout+proc.stderr

    def test_exact_approved_source_returns_distinct_review_only_proposal_over_tcp(self):
        choices=roles(4)
        with local_server(change=reply(choices)) as (port,seen):
            result=self.cli(port)
        data=self.output.read_bytes()
        self.assertIn(SHA,result)
        self.assertIn(hashlib.sha256(data).hexdigest(),result)
        self.assertIn("3B dosyası üretilmedi",result)
        self.assertEqual(json.loads(data),{"surum":1,"kaynak_sha256":SHA,**choices})
        self.assertEqual([x[0] for x in seen],["/api/status","/api/show","/api/chat"])
        body=seen[-1][1]
        self.assertEqual(body["messages"][1],{"role":"user","content":TEXT})
        self.assertNotIn("tools",body)
        self.assertFalse(body["stream"])
        self.assertFalse(body["format"]["additionalProperties"])
        self.assertEqual(body["format"]["properties"]["roller"]["maxItems"],ROLE_REVIEW_LIMIT)
        self.assertNotIn("height",json.dumps(body["format"]))
        with self.assertRaises((ValueError,TypeError)):
            parse_story(data)
        self.assertEqual({p.name for p in self.folder.iterdir()},{self.source.name,self.output.name})

    def test_missing_stale_or_conflicting_approval_never_connects(self):
        with local_server(change=reply(roles())) as (port,seen):
            for approval in (None,"0"*64,SHA.upper()):
                self.cli(port,approved=approval,expected=1)
            self.cli(port,extra=["--karakter-sayisi","20"],expected=2)
            self.cli(port,extra=["--on-karakter"],expected=2)
            self.cli(port,model="qwen3:cloud",expected=1)
            self.source.write_bytes(SOURCE+b" ")
            self.cli(port,expected=1)
            self.assertEqual(seen,[])
        self.assertFalse(self.output.exists())

    def test_existing_output_never_changes_and_preflight_rejects_nonlocal(self):
        self.output.write_bytes(b"keep")
        with local_server(change=reply(roles())) as (port,seen):
            self.cli(port,expected=1)
            self.assertEqual(seen,[])
        self.assertEqual(self.output.read_bytes(),b"keep")
        self.output.unlink()
        for opts,want in (({"cloud_disabled":False},["/api/status"]),
                          ({"cloud_disabled":"true"},["/api/status"]),
                          ({"redirect":True},["/api/status"]),
                          ({"show":{"remote_host":"example.invalid","capabilities":["completion"]}},
                           ["/api/status","/api/show"])):
            with self.subTest(opts=opts), local_server(change=reply(roles()),**opts) as (port,seen):
                self.cli(port,expected=1)
                self.assertEqual([x[0] for x in seen],want)
                self.assertTrue(all(payload is None or "messages" not in payload for _,payload in seen))
        self.assertFalse(self.output.exists())

    def test_symlink_or_oversized_source_never_contacts_local_server(self):
        target=self.folder/"unrelated.txt"
        target.write_bytes(self.source.read_bytes())
        self.source.unlink()
        self.source.symlink_to(target)
        with local_server(change=reply(roles())) as (port,seen):
            self.cli(port,expected=1)
            self.assertEqual(seen,[])
            self.source.unlink()
            self.source.write_bytes(b"x"*8193)
            self.cli(port,expected=1)
            self.assertEqual(seen,[])
        self.assertFalse(self.output.exists())

    def test_completeness_wrong_count_duplicate_injected_fields_and_bidi(self):
        mismatched={**roles(3),"onerilen_sayi":7}
        duplicated=roles(3); duplicated["roller"][0]["amac"]=" IŞIK "
        duplicated["roller"][2]["amac"]="ışık"
        command=roles(3); command["roller"][0]["gerekce"]="file:///store"
        path=roles(3); path["roller"][0]["gerekce"]="Kayıt /tmp/dosya içinde."
        bidi=roles(3); bidi["roller"][1]["rol"]="y\u202ek"
        same=roles(3); same["roller"][0]["rol"]=same["roller"][1]["rol"]
        external={**roles(3),"tool":"gltf"}
        for item,config in ((mismatched,{}),(duplicated,{}),(command,{}),(path,{}),(bidi,{}),(same,{}),(external,{}),
                            (roles(3),{"done_reason":"length"}),(roles(3),{"remote":"other"})):
            with self.subTest(item=item,config=config), local_server(change=reply(item,**config)) as (port,seen):
                self.cli(port,expected=1)
                self.assertEqual([x[0] for x in seen],["/api/status","/api/show","/api/chat"])
                self.assertFalse(self.output.exists())

    def test_a_review_can_exceed_native_single_package_count_without_resizing(self):
        with local_server(change=reply(roles(30))) as (port,seen):
            self.cli(port)
        self.assertEqual(len(json.loads(self.output.read_bytes())["roller"]),30)
        with self.assertRaises(ValueError):
            proposal(json.dumps(roles(ROLE_REVIEW_LIMIT+1)),SHA)
        with self.assertRaises(ValueError):
            proposal(json.dumps(roles(4)).replace('"onerilen_sayi": 4','"onerilen_sayi": 4,"onerilen_sayi": 4'),SHA)


    def test_explicit_role_count_above_single_native_package_has_exact_schema(self):
        for count in (1, 25, 37, ROLE_REVIEW_LIMIT):
            with self.subTest(count=count), local_server(change=reply(roles(count))) as (port, seen):
                output = self.cli(port, mode=("--rol-sayisi", str(count)))
                self.assertEqual([x[0] for x in seen], ["/api/status", "/api/show", "/api/chat"])
                payload=seen[-1][1]
                format=payload["format"]["properties"]
                self.assertEqual((format["onerilen_sayi"]["minimum"],format["onerilen_sayi"]["maximum"]),(count,count))
                self.assertEqual((format["roller"]["minItems"],format["roller"]["maxItems"]),(count,count))
                self.assertIn(f"Tam {count} farklı",payload["messages"][0]["content"])
                self.assertEqual(payload["messages"][1]["content"],TEXT)
                self.assertIsNone(payload.get("tools"))
                self.assertIn("3B dosyası üretilmedi",output)
                result=json.loads(self.output.read_bytes())
                self.assertEqual(result,{"surum":1,"kaynak_sha256":SHA,**roles(count)})
                self.assertEqual(result["roller"][-1]["kimlik"],f"rol-{count}")
                self.output.unlink()

    def test_incorrect_exact_count_is_rejected_not_silently_truncated_or_repeated(self):
        for count in (36,38):
            with self.subTest(count=count), local_server(change=reply(roles(count))) as (port,seen):
                message=self.cli(port,mode=("--rol-sayisi","37"),expected=1)
                self.assertIn(f"İstenen 37 rol ile modelin döndürdüğü {count} rol",message)
                self.assertEqual([x[0] for x in seen],["/api/status","/api/show","/api/chat"])
                self.assertFalse(self.output.exists())

    def test_invalid_or_unapproved_exact_count_keeps_network_and_output_pristine(self):
        with local_server(change=reply(roles(37))) as (port,seen):
            for requested in ("0","-1",str(ROLE_REVIEW_LIMIT+1),"37.5"):
                self.cli(port,mode=("--rol-sayisi",requested),expected=2 if requested=="37.5" else 1)
            exact=("--rol-sayisi","37")
            for approved in (None,"ab"*32):
                self.cli(port,mode=exact,approved=approved,expected=1)
            self.cli(port,mode=exact,extra=["--rol-onerisi"],expected=2)
            self.cli(port,mode=exact,extra=["--karakter-sayisi","25"],expected=2)
            self.assertEqual(seen,[])
            self.assertFalse(self.output.exists())
