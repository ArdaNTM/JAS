"""Bound review-byte and punctual-light contracts; real engine proof is separate."""
from copy import deepcopy
from pathlib import Path
import struct
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from story_cast_project import encode, sha
from story_route_lighting import BLENDER_W_TO_GLTF_CD, GLTF_LIGHT, inspect_lighting, linear_rgb, validate_light_glb


SCOPE="a"*64
ROUTE="b"*64

def lamp(name,x,z):
    return {"id":name,"x_cm":x,"derinlik_cm":z,"yukseklik_cm":210,"menzil_cm":380,
            "once":{"renk":"#f3a448","guc":24},"sonra":{"renk":"#42a8ff","guc":133}}

def plan():
    return {"surum":1,"calisma_sha256":SCOPE,"rota_sha256":ROUTE,"mekanlar":[
        {"paket":1,"mekan":"oda-1","gozlem":2,"isiklar":[lamp("sol",-115,155),lamp("sag",105,184)]},
        {"paket":2,"mekan":"oda-1","gozlem":1,"isiklar":[lamp("arka",-70,158)]},
    ]}

def source():
    def observation(kind,x,name):
        return {"ad":name,"tur":kind,"x_cm":x,"derinlik_cm":145}
    return {"surum":7,"calisma_sha256":SCOPE,"ipuclari":[
        {"paket":1,"mekan":"oda-1","gozlemler":[observation("defter",0,"İlk kayıt"),observation("mercek",130,"İkinci mercek")]},
        {"paket":2,"mekan":"oda-1","gozlemler":[observation("numune",-130,"Başka mekân numunesi")]},
    ]}

def educational_model(lights,phase):
    points=[]
    nodes=[]
    for i,element in enumerate(sorted(lights,key=lambda light:light["id"])):
        state=element[phase]
        points.append({"type":"point","name":element["id"],"range":element["menzil_cm"]/100,
                       "intensity":state["guc"]*BLENDER_W_TO_GLTF_CD,"color":linear_rgb(state["renk"])})
        nodes.append({"name":element["id"],"extensions":{GLTF_LIGHT:{"light":i}},
                      "translation":[element["x_cm"]/100,element["yukseklik_cm"]/100,element["derinlik_cm"]/100],
                      "rotation":[-.70710678,0,0,.70710678]})
    nodes.append({"name":"AURA_Isik_Duzeni","children":list(range(len(lights)))})
    return {"asset":{"version":"2.0"},"extensionsUsed":[GLTF_LIGHT],"extensionsRequired":[GLTF_LIGHT],
            "extensions":{GLTF_LIGHT:{"lights":points}},"scene":0,"scenes":[{"name":"Özgün oda","nodes":[len(lights)]}],"nodes":nodes}

def glb(job):
    raw=encode(job)
    raw+=b" "*((-len(raw))%4)
    return struct.pack("<4sIIII",b"glTF",2,20+len(raw),len(raw),0x4E4F534A)+raw

class LightingReview(unittest.TestCase):
    def checked(self,job=None,data=None,approval=None):
        raw=encode(job or plan())
        return inspect_lighting(raw,data or source(),ROUTE,sha(raw) if approval is None else approval)

    def test_exact_scene_identity_not_same_named_room(self):
        actual=self.checked()
        self.assertEqual(actual.raw,encode(plan()))
        self.assertEqual(actual.digest,sha(actual.raw))
        self.assertEqual(actual.route,ROUTE)
        self.assertEqual([row["tetik_adi"] for row in actual.rooms],["İkinci mercek","Başka mekân numunesi"])
        self.assertEqual([light["id"] for light in actual.rooms[0]["isiklar"]],["sol","sag"])
        altered=plan()
        altered["mekanlar"][0]["paket"]=2
        with self.assertRaisesRegex(ValueError,"gerçek ve yinelenmeyen"):self.checked(altered)

    def test_wrong_digest_cardinality_schema_or_earlier_version(self):
        with self.assertRaisesRegex(ValueError,"onay izi dosyayla"):self.checked(approval="0"*64)
        with self.assertRaisesRegex(ValueError,"teslim izi"):self.checked({**plan(),"calisma_sha256":"0"*64})
        with self.assertRaisesRegex(ValueError,"rota izi"):self.checked({**plan(),"rota_sha256":"0"*64})
        with self.assertRaisesRegex(ValueError,"Sürüm 4–7"):self.checked(data={**source(),"surum":3})
        with self.assertRaisesRegex(ValueError,"1–3 ayrı"):self.checked({**plan(),"mekanlar":[]})
        with self.assertRaisesRegex(ValueError,"8 KiB"):
            inspect_lighting(b" "*8193,source(),ROUTE)
        with self.assertRaises(ValueError):inspect_lighting(b'{"surum":1,"surum":1}',source(),ROUTE)
        with self.assertRaisesRegex(ValueError,"alan"):self.checked({**plan(),"calistir":"oyun"})

    def test_anchor_clearance_unique_explicit_and_integer(self):
        for changes in ({"x_cm":-75,"derinlik_cm":155},{"id":"sol"},{"yukseklik_cm":169},{"menzil_cm":True},
                        {"id":"Sol planı"},{"dosya":"oda.glb"}):
            with self.subTest(changes=changes):
                bad=plan()
                bad["mekanlar"][0]["isiklar"][1].update(changes)
                with self.assertRaises(ValueError):self.checked(bad)
        exactly=plan()
        exactly["mekanlar"][0]["isiklar"][1].update(x_cm=-55,derinlik_cm=155)
        self.assertEqual(len(self.checked(exactly).rooms[0]["isiklar"]),2)

    def test_independent_states_and_no_unreviewed_movement(self):
        for change in ({"renk":"#000000"},{"renk":"#FDAA00"},{"guc":True},{"guc":181},{"guc":11},{"x_cm":50}):
            with self.subTest(change=change):
                bad=plan()
                bad["mekanlar"][0]["isiklar"][0]["sonra"].update(change)
                with self.assertRaises(ValueError):self.checked(bad)
        bad=plan()
        item=bad["mekanlar"][0]["isiklar"][0]
        item["sonra"]=dict(item["once"])
        with self.assertRaisesRegex(ValueError,"değişmeli"):self.checked(bad)

    def test_closed_glb_profile_matches_authorized_phase_and_exact_positions(self):
        lights=plan()["mekanlar"][0]["isiklar"]
        first=educational_model(lights,"once")
        second=educational_model(lights,"sonra")
        self.assertEqual(validate_light_glb(glb(first),lights,"once")["nodes"][0]["name"],"sag")
        self.assertNotEqual(validate_light_glb(glb(first),lights,"once"),validate_light_glb(glb(second),lights,"sonra"))
        with self.assertRaisesRegex(ValueError,"konumu veya"):
            validate_light_glb(glb(first),lights,"sonra")
        tampered=deepcopy(first)
        tampered["nodes"][0]["translation"][2]=2.15
        with self.assertRaisesRegex(ValueError,"konumu veya"):validate_light_glb(glb(tampered),lights,"once")
        with self.assertRaisesRegex(ValueError,"tek JSON"):validate_light_glb(glb(first)+b"\x00",lights,"once")

    def test_native_light_profile_does_not_accept_external_or_other_assets(self):
        lights=plan()["mekanlar"][0]["isiklar"]
        for extra in ("buffers","meshes","animations","images"):
            with self.subTest(extra=extra):
                unsuitable=educational_model(lights,"once")
                unsuitable[extra]=[]
                with self.assertRaisesRegex(ValueError,"alan"):validate_light_glb(glb(unsuitable),lights,"once")
        altered=educational_model(lights,"once")
        altered["nodes"][0]["extensions"][GLTF_LIGHT]["light"]=1
        with self.assertRaisesRegex(ValueError,"konumu veya"):validate_light_glb(glb(altered),lights,"once")
        altered=educational_model(lights,"once")
        altered["extensions"][GLTF_LIGHT]["lights"][0]["type"]="spot"
        with self.assertRaisesRegex(ValueError,"konumu veya"):validate_light_glb(glb(altered),lights,"once")

if __name__=="__main__":
    unittest.main()
