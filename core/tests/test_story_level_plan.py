"""Exact approvals and deterministic first-party portal geometry."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

CORE=Path(__file__).resolve().parents[1]
SCRIPT=CORE/"scripts"/"story_level_review.py"
FIXTURE=Path(__file__).with_name("fixtures")
STORY=FIXTURE/"son-seferin-isigi.json"
PLAN=FIXTURE/"son-sefer-yuruyus-mekani.json"
PLACES=json.loads(STORY.read_bytes())["locations"]
sys.path.insert(0,str(SCRIPT.parent))
from story_level_plan import DOOR_HEIGHT, edges, geometry, parse_level


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


class Review(unittest.TestCase):
    def invoke(self,*args,ok):
        result=subprocess.run([sys.executable,"-B",str(SCRIPT),*map(str,args)],
                              capture_output=True,encoding="utf-8",timeout=10)
        self.assertEqual(result.returncode,0 if ok else 1,result.stdout+result.stderr)
        return result.stdout+result.stderr

    def test_exact_origins_and_declared_route(self):
        plan=parse_level(PLAN.read_bytes(),PLACES)
        self.assertEqual(plan.route,("giris","maket","arsiv","tohumluk"))
        result=self.invoke("goster","--oyku-plani",STORY,"--mekan-plani",PLAN,ok=True)
        self.assertIn("Öykü onay izi: "+sha(STORY),result)
        self.assertIn("Mekân onay izi: "+sha(PLAN),result)

    def test_same_recipe_independent_of_order_and_explicit_closed_adjacency(self):
        plan=parse_level(PLAN.read_bytes(),PLACES)
        draft=json.loads(PLAN.read_bytes());draft["odalar"].reverse();draft["gecitler"].reverse()
        for door in draft["gecitler"]:door["a"],door["b"]=door["b"],door["a"]
        other=parse_level(json.dumps(draft).encode(),PLACES)
        self.assertEqual(plan,other)
        self.assertEqual(list(geometry(plan)),list(geometry(other)))
        common=[(frozenset((p.id,q.id)),d) for p,q,_,_,_,d in edges(plan) if q]
        self.assertEqual(len(common),5)
        self.assertIn((frozenset(("tohumluk","okuma")),None),common)
        parts=list(geometry(plan))
        self.assertEqual(len({p.id for p in parts}),len(parts))
        self.assertEqual(sum(p.kind=="zemin" for p in parts),5)
        self.assertEqual(sum(p.kind=="esik" for p in parts),4)
        for lintel in [p for p in parts if p.tone=="lento"]:
            self.assertAlmostEqual(lintel.center[2]-lintel.extent[2]/2,DOOR_HEIGHT)

    def test_malformed_and_unsafe_draft_values(self):
        for label,apply in {
            "yabancı mekân":lambda d:d["odalar"][0].update(mekan="baska"),
            "çakışık oda":lambda d:d["odalar"][0].update(x=1),
            "sınır dışı oda":lambda d:d["odalar"][0].update(y=5),
            "mantıksal sayı":lambda d:d["odalar"][0].update(x=False),
            "dosya yolu":lambda d:d["odalar"][0].update(yol="/tmp/bilinmeyen.glb"),
            "harici kaynak":lambda d:d["odalar"][0].update(url="https://example.invalid"),
            "uç oda":lambda d:d.update(varis="giris"),
            "çapraz bağlantı":lambda d:d["gecitler"][0].update(b="arsiv"),
            "bloklu düzen":lambda d:d["gecitler"].pop(),
            "aşırı dar geçit":lambda d:d["gecitler"][0].update(genislik_cm=94),
            "iki kez geçit":lambda d:d["gecitler"].append(d["gecitler"][0]),
        }.items():
            with self.subTest(case=label):
                job=json.loads(PLAN.read_bytes())
                apply(job)
                with self.assertRaises(ValueError):
                    parse_level(json.dumps(job).encode(),PLACES)
        for raw in [b"{}",b'{"surum":1,"\\u0073urum":1}',b"\x80",b" "*(16_384+1)]:
            with self.assertRaises(ValueError):parse_level(raw,PLACES)

    def test_wrong_approval_stops_before_creating_output(self):
        with tempfile.TemporaryDirectory() as work:
            output=Path(work)/"not-yet"
            prefix=("uret","--oyku-plani",STORY,"--mekan-plani",PLAN,"--cikti",output,"--blender","aura-blender-yok")
            result=self.invoke(*prefix,"--oyku-onayi","0"*64,"--mekan-onayi",sha(PLAN),ok=False)
            self.assertIn("Öykü dosyası onay iziyle eşleşmiyor",result)
            result=self.invoke(*prefix,"--oyku-onayi",sha(STORY),"--mekan-onayi","0"*64,ok=False)
            self.assertIn("Mekân planı onay izi dosyayla eşleşmiyor",result)
            self.assertFalse(output.exists())
