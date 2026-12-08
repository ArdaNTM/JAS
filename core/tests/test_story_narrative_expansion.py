"""Loopback synthetic model contract; never runs a real model or uses a private story."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

import test_story_narrative_ollama as legacy

BRIEF="Kurgusal Ilgın Meydanı'nın yerel müzesinde kapanış çanı bozulur. On komşu, atölye ve terasta eski tasarımları karşılaştırıp çanı onarır."
MODEL="qwen3:4b"
SPOTS=[
    {"id":"meydan","label":"Ilgın Meydanı","kind":"entry","hook":"Komşular ilk çan sesini burada karşılaştırır."},
    {"id":"yazi-atolyesi","label":"Müze Atölyesi","kind":"workshop","hook":"Eski çizimler tezgâhta birleştirilir."},
    {"id":"kil-terasi","label":"Kiremit Terası","kind":"roof","hook":"Onarılan çanın yankısı bu terastan dinlenir."},
]
CAST=[
    ("narin","Narin Taş","Müze görevlisi","Kapanış sırasındaki sesin yerini kaydetmek."),
    ("sedef","Sedef Ayaz","Çizim arşivcisi","Menteşenin sol işaretini çizimlerde bulmak."),
    ("yaman","Yaman Ilgaz","Avlu rehberi","Merdiveni açık bırakacak bir toplama noktası kurmak."),
    ("inci","İnci Örnek","Kayıt meraklısı","Meydandaki yankıyı asıl ritimden ayırmak."),
    ("evrim","Evrim Yalın","Ahşap ustası","Kırılan askının kâğıt modelini çıkarmak."),
    ("bilge","Bilge Çağ","Teras gönüllüsü","Çatıdaki dinleme yerlerini işaretlemek."),
    ("tuna","Tuna Işık","Saat koleksiyoncusu","Eski tasarımda kullanılan ölçü birimini çözmek."),
    ("bade","Bade Türkmen","Mahalle yazıcısı","Onarımda kimin neyi bulduğunu kayda geçirmek."),
    ("poyraz","Poyraz Söğüt","Malzeme sorumlusu","Eski ve yeni halkaların numarasını ayırmak."),
    ("anil","Anıl Gürgen","Çatı düzenleyicisi","Son yankı notunu meydandaki ekibe ulaştırmak."),
]


def plan():
    return {"title":"Ilgın Meydanı'nın Kayıp Çanı","premise":BRIEF,
            "characters":[{"id":key,"name":name,"role":role,"goal":goal,
                "location":SPOTS[i%3]["id"],"prop":("notDefteri","arsivkutusu","saksilik")[i%3],
                "palette":("mavi","kil","turkuaz")[i%3],"height":round(1.56+i*.036,3),
                "shoulders":round(.205+i*.007,3),"arms":round(.286+i*.009,3)}
             for i,(key,name,role,goal) in enumerate(CAST)],
            "locations":[dict(x) for x in SPOTS]}


def synthetic_reply(mutate=None):
    def answer(body):
        document=plan()
        if mutate:mutate(document)
        body["message"]["content"]=json.dumps(document,ensure_ascii=False)
    return answer


class LocalFictionExpansionTest(unittest.TestCase):
    def setUp(self):
        work=tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root=Path(work.name)
        self.source=self.root/"kisa-kurmaca.txt"
        self.output=self.root/"on-karakter.json"
        # Leading/trailing whitespace makes byte approval different from the
        # model premise, which uses the bounded single-line native format.
        self.raw=("  "+BRIEF.replace(". On",".\n\tOn")+"\n").encode()
        self.source.write_bytes(self.raw)
        self.sha=hashlib.sha256(self.raw).hexdigest()

    def cli(self,script,*args):
        return subprocess.run([sys.executable,str(script),*map(str,args)],
                              capture_output=True,encoding="utf-8",timeout=240,check=False)

    def invoke(self,port,*,extra=None,model=MODEL):
        if extra is None:extra=["--on-karakter","--kaynak-onayi",self.sha]
        return self.cli(legacy.ADAPTER,"--oyku",self.source,"--plan",self.output,
                        "--model",model,"--port",port,*extra)

    def test_exact_approved_source_and_expanded_schema_go_to_loopback_only(self):
        with legacy.local_server(change=synthetic_reply()) as (port, seen):
            result=self.invoke(port)
        self.assertEqual(result.returncode,0,result.stderr)
        self.assertEqual([x[0] for x in seen],["/api/status","/api/show","/api/chat"])
        body=seen[-1][1]
        props=body["format"]["properties"]
        self.assertEqual((props["characters"]["minItems"],props["characters"]["maxItems"]),(10,10))
        self.assertEqual((props["locations"]["minItems"],props["locations"]["maxItems"]),(2,3))
        self.assertEqual(props["premise"]["enum"],[BRIEF])
        self.assertNotIn("tools",body)
        self.assertIn("tam on",body["messages"][0]["content"])
        self.assertEqual(body["messages"][1],{"role":"user","content":BRIEF})
        self.assertEqual(json.loads(self.output.read_bytes()),plan())
        self.assertEqual(set(self.root.iterdir()),{self.source,self.output})
        self.assertIn("Kurmaca kaynak onay izi: "+self.sha,result.stdout)
        self.assertIn("Kurmaca taslak onay izi: "+hashlib.sha256(self.output.read_bytes()).hexdigest(),result.stdout)
        self.assertIn("3B üretim yapılmadı",result.stdout)

    def test_size_approval_and_remote_alias_fail_before_any_request(self):
        with legacy.local_server(change=synthetic_reply()) as (port,seen):
            for args in (["--on-karakter"],["--on-karakter","--kaynak-onayi","0"*64],["--kaynak-onayi",self.sha]):
                with self.subTest(args=args):
                    self.assertEqual(self.invoke(port,extra=args).returncode,1)
            self.assertEqual(self.invoke(port,model="qwen3:4b-cloud").returncode,1)
            self.source.write_text("a"*481)
            oversize=hashlib.sha256(self.source.read_bytes()).hexdigest()
            rejected=self.invoke(port,extra=["--on-karakter","--kaynak-onayi",oversize])
            self.assertEqual(rejected.returncode,1)
            self.assertIn("480 karakter",rejected.stderr)
        self.assertEqual(seen,[])
        self.assertFalse(self.output.exists())

    def test_preflight_faults_never_send_or_launch_a_story(self):
        for config in ({"cloud_disabled":False},{"redirect":True},
                       {"show":{"remote_host":"https://example.invalid","capabilities":["completion"]}}):
            with self.subTest(config=config),legacy.local_server(**config) as (port,seen):
                self.assertEqual(self.invoke(port).returncode,1)
                self.assertNotIn("/api/chat",[x[0] for x in seen])
                self.assertNotIn(BRIEF,repr(seen))
                self.assertFalse(self.output.exists())

    def test_wrong_count_source_or_duplicate_cast_fails_without_fallback(self):
        def bad_links(document):
            document["characters"][0]["location"]="olmayan"
        def too_many(document):
            document["characters"].append({**document["characters"][0],"id":"fazla"})
        def one_place(document):
            document["locations"]=document["locations"][:1]
            for row in document["characters"]:row["location"]="meydan"
        cases=(
            lambda doc:doc["characters"].pop(),too_many,one_place,bad_links,
            lambda doc:doc.update(premise="Onaylanmayan bambaşka bir tema"),
            lambda doc:doc["characters"][1].update(name=doc["characters"][0]["name"].upper()),
            lambda doc:doc["characters"][1].update(goal=doc["characters"][0]["goal"]),
            lambda doc:doc["locations"][1].update(label=doc["locations"][0]["label"]),
            lambda doc:doc["characters"][1].update(role="Arşivci\u200b"),
        )
        for mutation in cases:
            with self.subTest(mutation=mutation),legacy.local_server(change=synthetic_reply(mutation)) as (port,seen):
                result=self.invoke(port)
                self.assertEqual(result.returncode,1,result.stdout)
                self.assertEqual(len([s for s in seen if s[0]=="/api/chat"]),1)
                self.assertFalse(self.output.exists())

    @unittest.skipUnless(shutil.which("blender"),"Yerel Blender gerekli")
    def test_separate_native_owner_approval_bakes_exact_ten_original_drafts(self):
        with legacy.local_server(change=synthetic_reply()) as (port,_):
            result=self.invoke(port)
        self.assertEqual(result.returncode,0,result.stderr)
        self.assertEqual(set(self.root.iterdir()),{self.source,self.output})
        approved=hashlib.sha256(self.output.read_bytes()).hexdigest()
        review=self.cli(legacy.REVIEW,"goster","--plan",self.output)
        self.assertEqual(review.returncode,0,review.stderr)
        self.assertIn("Onay izi: "+approved,review.stdout)
        target=self.root/"asset-package"
        rejected=self.cli(legacy.REVIEW,"uret","--plan",self.output,"--onay",self.sha,"--cikti",target)
        self.assertEqual(rejected.returncode,1)
        self.assertFalse(target.exists())
        production=self.cli(legacy.REVIEW,"uret","--plan",self.output,"--onay",approved,"--cikti",target)
        self.assertEqual(production.returncode,0,production.stderr+production.stdout[-2500:])
        manifest=json.loads((target/"manifest.json").read_bytes())
        self.assertEqual(manifest["brief_sha256"],approved)
        self.assertEqual(manifest["premise"],BRIEF)
        self.assertEqual({row["id"] for row in manifest["characters"]},{r[0] for r in CAST})
        self.assertEqual({row["id"] for row in manifest["locations"]},{r["id"] for r in SPOTS})
        self.assertEqual(len(list(target.glob("karakter-*.blend"))),10)
        self.assertEqual(len(list(target.glob("mekan-*.glb"))),3)
        self.assertEqual({len(row["cast_ids"]) for row in manifest["locations"]},{3,4})
