"""Approved raw role and brief bytes stay authoritative across the actual local CLI."""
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
from story_cast_project import encode,split
from story_role_adoption import compose
from story_role_proposal import proposal

SCRIPT=CORE/"scripts/story_narrative_ollama.py"
BRIEF=("Mahalle gönüllüleri, durmuş su saatinin kaybolan ölçülerini iskele kayıtlarında arar. "
       "Arşiv, atölye ve terastaki gözlem sonuçları birleştirilince meydandaki eski saat yeniden çalışır.").encode()
NAMES=("Ada","Asu","Barış","Bora","Cansu","Cem","Defne","Derya","Ecem","Eren",
       "Funda","Gizem","Hayal","Işıl","İpek","Jale","Koral","Lale","Mert","Nehir",
       "Oya","Öykü","Pınar","Rüya","Seda","Selin","Tan","Umut","Yelda","Zeynep")
JOBS=("Kayıt arşivcisi","Mühür incelemecisi","İskele çizeri","Defter konservatörü","Saha koordinatörü",
      "Su ölçümcüsü","Gösterge tamircisi","Sergi düzenleyicisi","Vardiya yazıcısı","Kıyı gözlemcisi",
      "Kroki karşılaştırıcısı","Ses belgeleyicisi","Tarih araştırmacısı","Kalibrasyon ustası","Cam işçisi",
      "Saat marangozu","Alet sorumlusu","Ölçü karşılaştırıcısı","Defter dizgicisi","Meydan yönlendiricisi",
      "Renk eşleştiricisi","Gölge çizeri","Gün doğumu gözlemcisi","Hava notçusu","Panel tasarımcısı",
      "Arşiv danışmanı","Pafta saklayıcısı","Kopya doğrulayıcısı","Yerleşim araştırmacısı","Teslim kayıtçısı")
LOCATIONS=(
    {"id":"iskele","kind":"entry","label":"İskele önü","hook":"Su seviyesinin ilk kayıtları burada aranır."},
    {"id":"atolye","kind":"workshop","label":"Saat atölyesi","hook":"Ölçüm ve onarım burada karşılaştırılır."},
    {"id":"teras","kind":"roof","label":"Üst teras","hook":"Gün doğumunda gölge boyu işaretlenir."},
    {"id":"arsiv","kind":"entry","label":"Arşiv girişi","hook":"Son defterin aslı ve kopyası karşılaştırılır."},
)


def documents(count=3,*,brief=BRIEF,summary=None):
    approved=hashlib.sha256(brief).hexdigest()
    roles=[{"kimlik":f"rol-{i+1}","rol":JOBS[i],"amac":f"{i+1}. çalışma kaydını tamamlar.",
            "gerekce":f"{i+1}. kayıt eksikse su saati doğrulanamaz."} for i in range(count)]
    response={"onerilen_sayi":count,"gerekce":"Kayıt, yerinde ölçüm ve kontrollü onarım ayrı işlerdir.","roller":roles}
    raw_role=proposal(encode(response).decode(),approved)
    location_indices=[(0 if i<13 and count>=20 else (3 if i>=25 else i%3)) for i in range(count)]
    actors=[{"id":r["kimlik"],"name":NAMES[i],"location":LOCATIONS[location_indices[i]]["id"],
             "prop":("kamera","notDefteri","tabletlite")[i%3],"height":round(1.47+.013*i,3),
             "shoulders":.22,"arms":.31,"palette":("mavi","turkuaz","kil")[i%3]}
            for i,r in enumerate(roles)]
    locations=[loc for i,loc in enumerate(LOCATIONS) if i in location_indices]
    proposed={"title":"Su saatinin kaydı","premise":summary if summary else " ".join(brief.decode().split()),
              "locations":locations,"characters":actors}
    return raw_role,proposed


def response(payload):
    def amend(envelope):
        envelope["message"]["content"]=json.dumps(payload,ensure_ascii=False)
    return amend


class RoleAdoptionTest(unittest.TestCase):
    def setUp(self):
        work=tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.folder=Path(work.name)
        self.brief=self.folder/"oyku.txt"
        self.role_file=self.folder/"roller.json"
        self.output=self.folder/"uretime-hazir-taslak.json"
        self.raw,self.candidate=documents()
        self.brief.write_bytes(BRIEF)
        self.role_file.write_bytes(self.raw)

    def cli(self,port,*,brief_sha=None,role_sha=None,extra=(),model="qwen3:4b",expected=0):
        brief_sha=hashlib.sha256(self.brief.read_bytes()).hexdigest() if brief_sha is None else brief_sha
        role_sha=hashlib.sha256(self.role_file.read_bytes()).hexdigest() if role_sha is None else role_sha
        run=subprocess.run([sys.executable,str(SCRIPT),"--oyku",str(self.brief),"--plan",str(self.output),
                            "--port",str(port),"--model",model,"--rol-plani",str(self.role_file),
                            "--kaynak-onayi",brief_sha,"--rol-plani-onayi",role_sha,*extra],
                           capture_output=True,encoding="utf-8",timeout=8)
        self.assertEqual(run.returncode,expected,run.stdout+run.stderr)
        return run.stdout+run.stderr

    def test_exact_input_approvals_map_original_roles_goals_order_and_known_ids(self):
        with local_server(change=response(self.candidate)) as (port,seen):
            result=self.cli(port)
        types=[p[0] for p in seen]
        self.assertEqual(types,["/api/status","/api/show","/api/chat"])
        body=seen[-1][1]
        data=json.loads(body["messages"][1]["content"])
        self.assertEqual(data["roller"],json.loads(self.raw)["roller"])
        self.assertEqual(data["oyku"],BRIEF.decode())
        schema=body["format"]["properties"]["characters"]
        self.assertEqual(schema["minItems"],3)
        self.assertNotIn("role",schema["items"]["properties"])
        self.assertNotIn("goal",schema["items"]["properties"])
        raw=self.output.read_bytes()
        plan=parse_story(raw)
        self.assertEqual(result.count("onay izi:"),3)
        self.assertIn(hashlib.sha256(raw).hexdigest(),result)
        self.assertEqual([x["id"] for x in plan["characters"]],[x["kimlik"] for x in data["roller"]])
        self.assertEqual([(x["role"],x["goal"]) for x in plan["characters"]],
                         [(x["rol"],x["amac"]) for x in data["roller"]])
        self.assertEqual({x.name for x in self.folder.iterdir()},{self.brief.name,self.role_file.name,self.output.name})

    def test_tampered_stale_foreign_or_invalid_role_plan_no_tcp_no_file(self):
        original=self.raw
        source_sha=hashlib.sha256(BRIEF).hexdigest()
        role_sha=hashlib.sha256(original).hexdigest()
        with local_server(change=response(self.candidate)) as (port,seen):
            self.cli(port,brief_sha="0"*64,expected=1)
            self.cli(port,role_sha="0"*64,expected=1)
            self.cli(port,extra=["--karakter-sayisi","20"],expected=2)
            self.cli(port,extra=["--rol-onerisi"],expected=2)
            self.role_file.write_bytes(original+b" ")
            self.cli(port,role_sha=role_sha,expected=1)
            self.brief.write_bytes(BRIEF+b" ")
            self.cli(port,brief_sha=source_sha,expected=1)
            self.cli(port,expected=1)  # Matched new raw digest, but roles bind the prior source.
            self.brief.write_bytes(BRIEF)
            item=json.loads(original);item["roller"][0]["rol"]="ç"*75
            self.role_file.write_bytes(encode(item))
            self.cli(port,expected=1)
            self.assertEqual(seen,[])
        self.assertFalse(self.output.exists())

    def test_refuse_role_rewrite_reordering_incomplete_or_unused_rooms(self):
        def changed(mutator):
            value=json.loads(encode(self.candidate))
            mutator(value)
            return value
        results=[changed(lambda value:value["characters"][0].update(role="Sahte rol")),
                 changed(lambda value:value["characters"][0].update(goal="Sahte amaç")),
                 changed(lambda value:value["characters"][0].update(id="beklenmeyen")),
                 changed(lambda value:value["characters"].reverse()),
                 changed(lambda value:value["characters"].pop()),
                 changed(lambda value:value["characters"][0].update(name=value["characters"][1]["name"])),
                 changed(lambda value:value["characters"][0].update(location=value["characters"][1]["location"])),
                 changed(lambda value:value.update(premise="Değiştirilen öykü"))]
        for proposed in results:
            with self.subTest(proposed=proposed), local_server(change=response(proposed)) as (port,seen):
                self.cli(port,expected=1)
                self.assertEqual([x[0] for x in seen],["/api/status","/api/show","/api/chat"])
                self.assertFalse(self.output.exists())

    def test_bad_preflight_cannot_send_brief_or_approved_roles(self):
        for config,expected in (({"cloud_disabled":False},["/api/status"]),
                                ({"show":{"remote_model":"another","capabilities":["completion"]}},
                                 ["/api/status","/api/show"])):
            with self.subTest(config=config),local_server(change=response(self.candidate),**config) as (port,seen):
                self.cli(port,expected=1)
                self.assertEqual([x[0] for x in seen],expected)
                self.assertTrue(all(payload is None or "messages" not in payload for _,payload in seen))
        self.assertFalse(self.output.exists())

    def test_explicit_long_brief_summary_not_silent(self):
        source=BRIEF+b" "+b"Kayitlar incelenir. "*20
        self.brief.write_bytes(source)
        raw,candidate=documents(3,brief=source,summary="Su saati onarımı için eski kayıtlar karşılaştırılır.")
        self.role_file.write_bytes(raw)
        with local_server(change=response(candidate)) as (port,seen):
            note=self.cli(port)
        self.assertIn("düzenlenebilir öneri özetidir",note)
        assert json.loads(seen[-1][1]["messages"][1]["content"])["oncul_aynen"] is None
        self.assertEqual(parse_story(self.output.read_bytes())["premise"],candidate["premise"])

    def test_30_uses_project_schema_and_partitions_all_ids_through_existing_planner(self):
        raw,candidate=documents(30)
        self.role_file.write_bytes(raw)
        with local_server(change=response(candidate)) as (port,seen):
            result=self.cli(port)
        self.assertIn("Bölümlenebilir proje",result)
        review=split(self.output.read_bytes())
        self.assertEqual([len(x.document["characters"]) for x in review.batches],[25,5])
        self.assertEqual([x["kimlik"] for x in review.index["karakterler"]],
                         [x["kimlik"] for x in json.loads(raw)["roller"]])
        self.assertEqual(seen[-1][1]["format"]["properties"]["locations"]["maxItems"],12)

    def test_native_bytes_budget_spills_even_with_25_approved_roles(self):
        count=25
        roles_raw,candidate=documents(count)
        locked=json.loads(roles_raw)["roller"]
        for i,row in enumerate(locked):
            row["rol"]="𐐷"*72+str(i)
            row["amac"]="𐐷"*157+str(i)
            candidate["characters"][i]["name"]="𐐷"*50+str(i)
        candidate["title"]="𐐷"*80
        candidate["premise"]="𐐷"*480
        for i,room in enumerate(candidate["locations"]):
            room["label"]="𐐷"*79+str(i)
            room["hook"]="𐐷"*260
        prepared,multi=compose(encode(candidate).decode(),locked,candidate["premise"])
        self.assertTrue(multi)
        self.assertEqual(len(split(prepared).index["karakterler"]),count)
