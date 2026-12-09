"""Approval and closed mesh profile contracts; native builds have separate acceptance."""
from copy import deepcopy
from pathlib import Path
import struct
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from story_cast_project import encode, sha
from story_observation_installation import inspect_installations, validate_ledger_glb


SCOPE="a"*64
ROUTE="b"*64

def source():
    def observation(kind,x):
        return {"ad":"Ölçüm defteri","tur":kind,"x_cm":x,"derinlik_cm":145}
    return {"surum":7,"calisma_sha256":SCOPE,"ipuclari":[
        {"paket":1,"mekan":"oda-1","gozlemler":[observation("defter",0),observation("mercek",130)]},
        {"paket":2,"mekan":"oda-1","gozlemler":[observation("numune",-130),observation("defter",125)]},
    ]}

def plan():
    return {"surum":1,"calisma_sha256":SCOPE,"rota_sha256":ROUTE,"defterler":[
        {"paket":1,"mekan":"oda-1","gozlem":1,"kapak_derece":65,"kaplama":"ceviz"},
        {"paket":2,"mekan":"oda-1","gozlem":2,"kapak_derece":48,"kaplama":"petrol"},
    ]}

def educational_glb_shape():
    # Deliberately reduced finite geometry metadata; not proof of actual art.
    # Native acceptance reopens the actual first-party Blender meshes.
    return {"asset":{"version":"2.0"},"scene":0,"scenes":[{"nodes":[0]}],
        "nodes":[{"name":"GozlemDefteri","children":list(range(1,30))}]+[
            {"name":f"Parca-{i}","mesh":i%25} for i in range(1,30)],
        "materials":[{"name":f"Renk-{i}","pbrMetallicRoughness":{"baseColorFactor":[.2,.3,.4,1]}} for i in range(3)],
        "meshes":[{"primitives":[{"attributes":{"POSITION":0},"indices":1,"material":i%3}]} for i in range(25)],
        "accessors":[{"bufferView":i,"componentType":5126,"count":3,"type":"VEC3"} for i in range(60)],
        "bufferViews":[{"buffer":0,"byteLength":36,"byteOffset":i*36} for i in range(60)],
        "buffers":[{"byteLength":2160}],
    }

def glb(job):
    raw=encode(job)
    raw+=b" "*((-len(raw))%4)
    memory=b"\0"*2160
    return (struct.pack("<4sIIII",b"glTF",2,28+len(raw)+len(memory),len(raw),0x4E4F534A)
            +raw+struct.pack("<II",len(memory),0x004E4942)+memory)


class LedgerApproval(unittest.TestCase):
    def checked(self,job=None,data=None,approval=None):
        raw=encode(job or plan())
        return inspect_installations(raw,data or source(),ROUTE,sha(raw) if approval is None else approval)

    def test_exact_disjoint_slot_identity_and_original_raw_bytes(self):
        actual=self.checked()
        self.assertEqual(actual.raw,encode(plan()))
        self.assertEqual(actual.digest,sha(actual.raw))
        self.assertEqual([(item["paket"],item["mekan"],item["gozlem"],item["x_cm"]) for item in actual.slots],
                         [(1,"oda-1",1,0),(2,"oda-1",2,125)])
        self.assertEqual([item["kaplama"] for item in actual.slots],["ceviz","petrol"])

    def test_approval_and_provenance(self):
        with self.assertRaisesRegex(ValueError,"Dekor onay izi"):
            self.checked(approval="0"*64)
        with self.assertRaisesRegex(ValueError,"Özgün teslim izi"):
            self.checked({**plan(),"calisma_sha256":"0"*64})
        with self.assertRaisesRegex(ValueError,"Özgün rota izi"):
            self.checked({**plan(),"rota_sha256":"0"*64})
        with self.assertRaisesRegex(ValueError,"açık sıralı gözlem"):
            self.checked(data={**source(),"surum":3})

    def test_changing_same_named_room_variant_or_ordinal_cannot_bind_different_prop(self):
        for changed in ({"paket":2},{"gozlem":2},{"mekan":"oda-2"}):
            with self.subTest(changed=changed):
                item=plan()
                item["defterler"][0].update(changed)
                with self.assertRaisesRegex(ValueError,"gerçek defter gözlemi"):self.checked(item)
        duplicated=plan()
        duplicated["defterler"][1]=duplicated["defterler"][0].copy()
        with self.assertRaisesRegex(ValueError,"yinelenemez"):self.checked(duplicated)

    def test_limits_and_no_tool_path(self):
        for update,message in (
            ({"kapak_derece":True},"Kapak açısı"),({"kapak_derece":34},"Kapak açısı"),
            ({"kapak_derece":81},"Kapak açısı"),({"kaplama":"Ceviz"},"Kaplama"),
            ({"kaplama":"metal"},"Kaplama"),({"gozlem":4},"gözlem sırası"),
            ({"dosya":"eskiz.glb"},"alan"),
        ):
            with self.subTest(update=update):
                choice=plan()
                choice["defterler"][0].update(update)
                with self.assertRaisesRegex(ValueError,message):self.checked(choice)
        marker=plan()
        marker["defterler"]=[]
        with self.assertRaisesRegex(ValueError,"1–6 ayrı"):self.checked(marker)
        with self.assertRaisesRegex(ValueError,"8 KiB"):
            inspect_installations(b" "*8193,source(),ROUTE)

    def test_closed_glb_accepts_bounded_mesh_headers_and_exact_inner_ranges(self):
        job=educational_glb_shape()
        self.assertEqual(validate_ledger_glb(glb(job))["nodes"][0]["name"],"GozlemDefteri")
        bigger=deepcopy(job)
        bigger["accessors"][0]["count"]=4
        with self.assertRaisesRegex(ValueError,"görünümünü aşıyor"):validate_ledger_glb(glb(bigger))
        with self.assertRaisesRegex(ValueError,"başlığı|bölümü"):
            validate_ledger_glb(glb(job)[:-1])
        oversized=deepcopy(job)
        oversized["bufferViews"][-1]["byteOffset"]=2160
        with self.assertRaisesRegex(ValueError,"tamponu aşıyor"):validate_ledger_glb(glb(oversized))

    def test_geometry_profile_has_no_external_texture_or_animated_graph(self):
        controls=[
            ("uri",["buffers",0],"desen.glb"),
            ("baseColorTexture",["materials",0,"pbrMetallicRoughness"],{"index":0}),
            ("animations",[],[]),
            ("camera",["nodes",2],0),
        ]
        for item,scope,raw in controls:
            with self.subTest(item=item):
                copy=educational_glb_shape()
                pointer=copy
                for field in scope:pointer=pointer[field]
                pointer[item]=raw
                with self.assertRaises(ValueError):validate_ledger_glb(glb(copy))
        repeat=educational_glb_shape()
        repeat["nodes"][1]["children"]=[3]
        with self.assertRaisesRegex(ValueError,"birden fazla"):validate_ledger_glb(glb(repeat))


if __name__=="__main__":
    unittest.main()
