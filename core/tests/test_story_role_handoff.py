"""Actual local CLI: exact document and every source are checked before loopback."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from test_story_narrative_ollama import ADAPTER, STORY, local_server


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def encode(value):
    return (json.dumps(value,ensure_ascii=False,separators=(",",":"))+"\n").encode()


def roles(count):
    return [{"kimlik":f"rol-{i+1}","rol":f"{i+1}. ses kayıt sorumlusu","amac":f"{i+1}. kaydı bulur.",
             "gerekce":f"{i+1}. ses ayrı bir durak açar."} for i in range(count)]


class RoleHandoffCLI(unittest.TestCase):
    def setUp(self):
        target=tempfile.TemporaryDirectory()
        self.addCleanup(target.cleanup)
        home=Path(target.name)
        self.story=home/"kaynak.txt"
        self.story.write_bytes((STORY+"\n").encode())
        self.job_path=home/"islem.json"
        self.role_path=home/"roller.json"
        self.output=home/"sonuc.json"
        self.raw_source=self.story.read_bytes()
        self.propose={"surum":1,"islem":"rol-oner","kaynak_sha256":sha(self.raw_source),"rol_sayisi":None,"rol_sha256":None}

    def cli(self,port,raw,*,approval=None,extras=(),error=None,model="qwen3:4b"):
        self.job_path.write_bytes(raw)
        digest=approval if approval is not None else sha(raw)
        cmd=[sys.executable,"-B",str(ADAPTER),"--oyku",str(self.story),"--plan",str(self.output),
             "--model",model,"--port",str(port),"--islem-belgesi",str(self.job_path),"--islem-onayi",digest,*extras]
        completed=subprocess.run(cmd,capture_output=True,encoding="utf-8",timeout=10)
        output=completed.stderr+completed.stdout
        self.assertEqual(completed.returncode,1 if error else 0,output)
        if error:
            self.assertIn(error,output)
            self.assertFalse(self.output.exists())
        else:
            self.assertIn(f"Yerel işlem onay izi: {digest}",output)
            self.assertTrue(self.output.is_file())

    def test_auto_and_explicit_include_full_list(self):
        for wanted, count in ((None,3),(37,37)):
            def model(body):
                body["message"]["content"]=json.dumps({"onerilen_sayi":count,"gerekce":"Kayıtları ayrı duraklar taşır.",
                                                       "roller":roles(count)},ensure_ascii=False)
            with self.subTest(wanted=wanted),local_server(change=model) as (port,events):
                self.cli(port,encode({**self.propose,"rol_sayisi":wanted}))
                self.assertEqual([event[0] for event in events],["/api/status","/api/show","/api/chat"])
                payload=events[-1][1]
                self.assertEqual(payload["messages"][-1]["content"],STORY)
                self.assertEqual(payload["format"]["properties"]["roller"]["minItems"],wanted or 1)
                self.assertEqual(payload["format"]["properties"]["roller"]["maxItems"],wanted or 60)
                self.assertNotIn("tools",payload)
                self.assertEqual(json.loads(self.output.read_bytes())["roller"],roles(count))
                self.output.unlink()

    def test_all_approval_mismatches_fail_before_network(self):
        request=encode(self.propose)
        cases=[
            (request,"f"*64,(),"onay izi dosyayla eşleşmiyor"),
            (encode({**self.propose,"kaynak_sha256":"a"*64}),None,(),"Öykü dosyası işlem belgesindeki onaylı izle"),
            (encode({**self.propose,"rol_sayisi":True}),None,(),"arası tam sayı"),
            (encode({**self.propose,"rol_sayisi":61}),None,(),"arası tam sayı"),
            (encode({**self.propose,"rol_sha256":"b"*64}),None,(),"daha önceki bir rol dosyasını yetkilendiremez"),
            (encode({**self.propose,"url":"https://example.invalid"}),None,(),"beklenmeyen alan"),
            (b'{"surum":1,'+request[1:],None,(),"yinelenen"),
            (request,None,("--kaynak-onayi",sha(self.raw_source)),"bayrağıyla değiştirilemez"),
            (request,None,("--rol-plani-onayi","0"*64),"bayrağıyla değiştirilemez"),
            (request,None,("--rol-dosyasi",str(self.role_path)),"Yalnız kadro taslağı işlemi"),
            (b" "*2049,None,(),"en çok 2048"),
        ]
        with local_server() as (port,events):
            for raw,approval,extra,error in cases:
                with self.subTest(raw=raw[:90],error=error):
                    self.cli(port,raw,approval=approval,extras=extra,error=error)
            self.cli(port,request,error="uzak model seçilemez",model="model:cloud")
            self.assertEqual(events,[])

    def test_source_file_replaced_after_review_never_sent(self):
        request=encode(self.propose)
        self.story.write_bytes(self.raw_source+"Farklı kaynak.\n".encode())
        with local_server() as (port,events):
            self.cli(port,request,error="Öykü dosyası işlem belgesindeki onaylı izle")
        self.assertEqual(events,[])

    def test_real_gate_cloud_and_non_completion_unchanged(self):
        raw=encode(self.propose)
        for kwargs,expected,paths in (
            ({"cloud_disabled":False},"Ollama bulut özellikleri kapalı değil",["/api/status"]),
            ({"show":{"remote_model":"uzak","capabilities":["completion"]}},"Yerelde metin üretebilen",["/api/status","/api/show"]),
        ):
            with self.subTest(kwargs=kwargs),local_server(**kwargs) as (port,events):
                self.cli(port,raw,error=expected)
                self.assertEqual([event[0] for event in events],paths)
                self.assertNotIn(STORY,repr(events))

    def test_adoption_all_sources_bind_role_count_and_never_adopt_foreign(self):
        role={"surum":1,"kaynak_sha256":sha(self.raw_source),"onerilen_sayi":2,
              "gerekce":"İki ayrı kayıt gözden geçirilir.","roller":roles(2)}
        primary=encode(role)
        self.role_path.write_bytes(primary)
        handoff={**self.propose,"islem":"kadro-taslagi","rol_sayisi":2,"rol_sha256":sha(primary)}
        choice=["--rol-dosyasi",str(self.role_path)]
        with local_server() as (port,events):
            self.cli(port,encode(handoff),error="ayrıca incelenen --rol-dosyasi")
            self.cli(port,encode({**handoff,"rol_sayisi":3}),extras=choice,error="incelenen rol dosyasıyla eşleşmiyor")
            self.role_path.write_bytes(encode({**role,"gerekce":"Yeniden yazılmış taslak."}))
            self.cli(port,encode(handoff),extras=choice,error="Ayrı rol planı onayı dosyayla eşleşmiyor")
            self.role_path.write_bytes(primary)
            self.cli(port,encode({**handoff,"rol_sha256":None}),extras=choice,error="ayrı rol izi")
            self.assertEqual(events,[])

    def test_wrong_provider_count_refuses_without_substitute(self):
        def wrong(body):
            body["message"]["content"]=json.dumps({"onerilen_sayi":2,"gerekce":"Farklı duraklar.","roller":roles(2)})
        with local_server(change=wrong) as (port,events):
            self.cli(port,encode({**self.propose,"rol_sayisi":3}),error="İstenen 3 rol")
            self.assertEqual([entry[0] for entry in events],["/api/status","/api/show","/api/chat"])
