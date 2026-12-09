"""Approval boundaries and true annular topology for the editable trim."""
import hashlib
from collections import Counter
import math
from pathlib import Path
import struct
import sys
import tempfile
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))

from story_cast_project import encode
from story_station_trim_plan import check, check_faces, parts, positions, read_trim, triangles, xyz


class StationTrimTest(unittest.TestCase):
    def setUp(self):
        self.rooms=[{"id":"peron","kind":"entry"},{"id":"atolye","kind":"workshop"}]
        self.story="a"*64
        self.plan={"surum":1,"oyku_sha256":self.story,"mekan":"peron","baslangic_x_cm":-423,
                   "genislik_cm":705,"yukseklik_cm":127,"goz_sayisi":7,"profil":"oyma","bitis":"cini"}

    def test_exact_input(self):
        with tempfile.TemporaryDirectory() as folder:
            plan=Path(folder)/"kaplama.json"
            raw=encode(self.plan)
            plan.write_bytes(raw)
            sha=hashlib.sha256(raw).hexdigest()
            self.assertEqual(read_trim(plan,self.rooms,self.story,sha),(self.plan,raw,sha))
            plan.write_bytes(raw+b" ")
            with self.assertRaisesRegex(ValueError,"onay izi"):
                read_trim(plan,self.rooms,self.story,sha)
            duplicate=b'{"surum":1,'+raw[1:]
            plan.write_bytes(duplicate)
            with self.assertRaisesRegex(ValueError,"yineleniyor"):
                read_trim(plan,self.rooms,self.story)
            plan.write_bytes(raw)
            alias=plan.with_name("bag.json")
            alias.symlink_to(plan)
            with self.assertRaises(ValueError):
                read_trim(alias,self.rooms,self.story,sha)

    def test_closed_relational_ranges(self):
        self.assertEqual(check(self.plan,self.rooms,self.story),self.plan)
        for key,value in (
            ("surum",True),("mekan","atolye"),("mekan","olmayan"),("oyku_sha256","b"*64),
            ("baslangic_x_cm",-400),("genislik_cm",200),("yukseklik_cm",138),("genislik_cm",705.0),
            ("goz_sayisi",11),("goz_sayisi",False),("profil","serbest"),("bitis",[]),("fazla",1),
        ):
            with self.subTest(key=key,value=value),self.assertRaises(ValueError):
                check({**self.plan,key:value},self.rooms,self.story)

    def test_editable_manifold_and_three_surface_choices(self):
        def manifold(mesh):
            links=Counter(frozenset((a,b)) for f in mesh.faces for a,b in zip(f,f[1:]+f[:1]))
            self.assertTrue(all(count==2 for count in links.values()),mesh.id)
            self.assertTrue(all(all(math.isfinite(x) for x in point) for point in mesh.vertices))
        carved=parts(self.plan)
        fluted=parts({**self.plan,"goz_sayisi":8,"profil":"yivli","bitis":"mese"})
        self.assertEqual((len(carved),len(fluted)),(38,59))
        self.assertEqual(len({p.id for p in carved}),38)
        self.assertEqual(len({p.id for p in fluted}),59)
        for alternative in (carved,fluted):
            for part in alternative:
                manifold(part)
                self.assertGreater(min(part.xyz[1]+point[1] for point in part.vertices),2.690)
                self.assertLessEqual(max(part.xyz[0]+point[0] for point in part.vertices),2.86)
            frame=next(part for part in alternative if part.id=="goz-1-cerceve")
            self.assertEqual(len(frame.vertices),48)
            self.assertTrue(all(len(face)==4 for face in frame.faces))
            self.assertGreater(max(v[1] for v in frame.vertices)-min(v[1] for v in frame.vertices),.045)
            self.assertTrue(any("Girinti" in part.label for part in alternative))
        # Unsupported plans do not gain authority from generating the same geometry.
        basalt={**self.plan,"bitis":"bazalt"}
        self.assertEqual(parts(self.plan),parts(check(basalt,self.rooms,self.story)))
        self.assertNotEqual(encode(self.plan),encode(basalt))

    def test_exact_topology_rejects_gaps_and_filled_recess(self):
        rim=next(part for part in parts(self.plan) if part.id=="goz-1-cerceve")
        coords=tuple(xyz(v) for v in rim.vertices)
        readable=[tuple([face[0],face[i],face[i+1]]) for face in rim.faces for i in range(1,len(face)-1)]
        check_faces(rim,coords,readable)
        with self.assertRaisesRegex(ValueError,"yönü ters"):
            check_faces(rim,coords,[readable[0][::-1],*readable[1:]])
        with self.assertRaisesRegex(ValueError,"girintiyi"):
            check_faces(rim,coords,[*readable,(0,3,7)])
        with self.assertRaisesRegex(ValueError,"eksik"):
            check_faces(rim,coords,readable[:-1])
        with self.assertRaisesRegex(ValueError,"yinelenen"):
            check_faces(rim,coords,[*readable,readable[0]])
        with self.assertRaisesRegex(ValueError,"gerçek ağ"):
            check_faces(rim,(*coords[:-1],(2,2,2)),readable)

    def test_binary_is_checked_not_labels(self):
        start=b"\0"*8
        xyz_buffer=b"".join(struct.pack("<ffff",float(i),.5,.75,123.) for i in range(8))
        indices=struct.pack("<6H",0,1,2,0,2,3)
        data=start+xyz_buffer+indices
        doc={"bufferViews":[{"buffer":0,"byteOffset":len(start),"byteLength":len(xyz_buffer),"byteStride":16},
                            {"buffer":0,"byteOffset":len(start)+len(xyz_buffer),"byteLength":len(indices)}],
             "accessors":[{"bufferView":0,"componentType":5126,"type":"VEC3","count":8,"min":[123.,123.,123.]},
                          {"bufferView":1,"componentType":5123,"type":"SCALAR","count":6}]}
        self.assertEqual(positions(doc,data,0)[0],(0.,.5,.75))
        self.assertEqual(list(triangles(doc,data,1,8)),[(0,1,2),(0,2,3)])
        with self.assertRaisesRegex(ValueError,"olmayan"):
            list(triangles(doc,data,1,3))
        bad=bytearray(data)
        struct.pack_into("<f",bad,len(start),float("nan"))
        with self.assertRaisesRegex(ValueError,"sonlu"):
            positions(doc,bad,0)
        doc["bufferViews"][0]["byteLength"]=4
        with self.assertRaisesRegex(ValueError,"sınırı"):
            positions(doc,data,0)
