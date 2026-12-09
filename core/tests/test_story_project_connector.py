"""Approved exact Godot workspace and cross-package connector boundaries."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import tempfile
import unittest
import sys

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))

from story_cast_project import encode,sha
from story_project_connector import inspect_plan,prepare,vetted_scene
from story_project_receipt import EXTRA_SUPPORT,PROVENANCE_NAME,RECEIPT_NAME,SUPPORT,write_project_receipt


RAW_SCENE=b'[gd_scene format=4]\n\n[node name="Fixture" type="Node3D"]\n'


def documents(extended=True):
    actors=[{"id":key,"name":key,"location":"iskele","sha256":hexadecimal*64}
            for key,hexadecimal in (("saha-a","a"),("saha-b","b"))]
    rooms=[{"id":"iskele","scene_id":f"p{i:04d}-iskele","project_package":i,
            "project_room_sha256":"a"*64,"sha256":str(i)*64,"cast":[actors[i-1]["id"]]}
           for i in (1,2)]
    origin={"surum":1,"profil":"yerel-kadro-birlesik-inceleme-1","proje_sha256":"b"*64,
            "dizin_sha256":"c"*64,"sahneler_ayri":True,
            "mekan_dayanaklari":[{"kimlik":"iskele","dayanak_sha256":"a"*64,
                                  "karakterler":["saha-a","saha-b"],"paketler":[1,2]}],
            "paketler":[{"sira":i,"plan_sha256":str(i)*64,"paket_sha256":str(i)*64,
                         "karakterler":[actors[i-1]["id"]],"sahneler":[rooms[i-1]["scene_id"]]} for i in (1,2)]}
    meta={"manifest_sha256":sha(encode(origin)), "characters":actors,"locations":rooms}
    if extended:meta["portable_tools"]=list(EXTRA_SUPPORT[-1])
    reports={"manifest_sha256":meta["manifest_sha256"],"characters":[{"id":a["id"],"source_sha256":a["sha256"]} for a in actors],
             "locations":[{"id":r["id"],"scene_id":r["scene_id"],"source_sha256":r["sha256"],"cast_count":len(r["cast"])} for r in rooms]}
    return meta,origin,reports


def plan(digest):
    return {"surum":1,"calisma_sha256":digest,"oyuncu":{"paket":1,"kimlik":"saha-a","tasima":True},
            "baglantilar":[{"kimlik":"iskele-gecidi",
             "cikis":{"paket":1,"mekan":"iskele","ad":"Kaynak eşiği","x_cm":165,"derinlik_cm":190},
             "varis":{"paket":2,"mekan":"iskele","ad":"Hedef eşiği","x_cm":-165,"derinlik_cm":188}}]}


def make_workspace(root,extended=True):
    meta,origin,reports=documents(extended)
    for relative in SUPPORT+(EXTRA_SUPPORT[-1] if extended else ()):
        (root/relative).write_bytes(b"fixture")
    (root/"aura-story.json").write_bytes(encode(meta))
    (root/PROVENANCE_NAME).write_bytes(encode(origin))
    (root/"godot-aktarim.json").write_bytes(encode(reports))
    for directory,key,id_field in (("karakterler","characters","id"),("mekanlar","locations","scene_id")):
        (root/directory).mkdir()
        for row in meta[key]:
            (root/directory/f"{row[id_field]}.tscn").write_bytes(RAW_SCENE)
    return write_project_receipt(root)


def triple():
    metadata,provenance,reports=documents()
    actor={"id":"saha-c","name":"saha-c","location":"iskele","sha256":"c"*64}
    room={"id":"iskele","scene_id":"p0003-iskele","project_package":3,
          "project_room_sha256":"a"*64,"sha256":"3"*64,"cast":["saha-c"]}
    metadata["characters"].append(actor)
    metadata["locations"].append(room)
    provenance["mekan_dayanaklari"][0]["karakterler"].append(actor["id"])
    provenance["mekan_dayanaklari"][0]["paketler"].append(3)
    provenance["paketler"].append({"sira":3,"plan_sha256":"3"*64,"paket_sha256":"3"*64,
                                   "karakterler":[actor["id"]],"sahneler":[room["scene_id"]]})
    metadata["manifest_sha256"]=reports["manifest_sha256"]=sha(encode(provenance))
    reports["characters"].append({"id":actor["id"],"source_sha256":actor["sha256"]})
    reports["locations"].append({"id":room["id"],"scene_id":room["scene_id"],
                                 "source_sha256":room["sha256"],"cast_count":1})
    return metadata,provenance,reports


def chain(digest):
    value=plan(digest)
    value["surum"]=2
    value["baglantilar"].append({"kimlik":"sonraki-gecit",
        "cikis":{"paket":2,"mekan":"iskele","ad":"Ara çıkış","x_cm":160,"derinlik_cm":189},
        "varis":{"paket":3,"mekan":"iskele","ad":"Son varış","x_cm":-170,"derinlik_cm":193}})
    return value


def story_chain(digest):
    value=chain(digest)
    value["surum"]=3
    value["ipuclari"]=[{"paket":i,"mekan":"iskele","ad":label,"metin":description,
                       "x_cm":0,"derinlik_cm":145,"karakter":resident}
                      for i,(label,description,resident) in enumerate((
                          ("İlk kayıt","İlk ölçüm doğru.",None),
                          ("Orta kayıt","Bu çizgi yerel masaya ait.","saha-b"),
                          ("Son kayıt","Gözlem güvenli yerde sona eriyor.","saha-c")),1)]
    return value


def observations_chain(digest):
    source=story_chain(digest)
    source["surum"]=4
    tracks=[]
    for i,clue in enumerate(source["ipuclari"]):
        packet,room=clue["paket"],clue["mekan"]
        first={name:value for name,value in clue.items() if name not in ("paket","mekan")}
        first["tur"]="defter"
        stations=[first]
        if i==1:
            stations.append({**first,"x_cm":70,"metin":"İkinci özgün işaret.", "tur":"mercek"})
        tracks.append({"paket":packet,"mekan":room,"gozlemler":stations})
    source["ipuclari"]=tracks
    return source


def decision_chain(digest):
    source=observations_chain(digest)
    source["surum"]=5
    for i,group in enumerate(source["ipuclari"]):
        group["karar"]={"soru":f"{i+1}. mekânda dayanak hangisi?",
                       "secenekler":["Defterdeki çizgi","İncelenen numune"],"dogru":i%2,
                       "yanlis_yanit":"Gözlemlerini karşılaştırıp yeniden dene.",
                       "dogru_yanit":"Yerel gözlem kararı doğruluyor."}
    return source


def branch_chain(digest):
    source=decision_chain(digest)
    source["surum"]=6
    for i,group in enumerate(source["ipuclari"]):
        group["karar"]={"soru":f"{i+1}. mekânda yolunu seç.",
                       "secenekler":["Defterdeki çizgi","İncelenen numune"],
                       "sonuclar":["Yerel defter görüşü destekliyor.","Numune görüşü destekliyor."],
                       "hatirla":None if i==0 else {"paket":1,"mekan":"iskele",
                           "yanitlar":["Önce defteri seçtin.","Önce numuneyi seçtin."]}}
    return source


def diamond_docs():
    data,original,reports=triple()
    actor={"id":"saha-d","name":"saha-d","location":"teras","sha256":"d"*64}
    room={"id":"teras","scene_id":"p0002-teras","project_package":2,
          "project_room_sha256":"d"*64,"sha256":"e"*64,"cast":["saha-d"]}
    data["characters"].append(actor)
    data["locations"].append(room)
    original["mekan_dayanaklari"].append({"kimlik":"teras","dayanak_sha256":"d"*64,
                                          "karakterler":["saha-d"],"paketler":[2]})
    original["paketler"][1]["karakterler"].append(actor["id"])
    original["paketler"][1]["sahneler"].append(room["scene_id"])
    data["manifest_sha256"]=reports["manifest_sha256"]=sha(encode(original))
    reports["characters"].append({"id":actor["id"],"source_sha256":actor["sha256"]})
    reports["locations"].append({"id":room["id"],"scene_id":room["scene_id"],
                                 "source_sha256":room["sha256"],"cast_count":1})
    return data,original,reports


def diamond_example(digest):
    source=branch_chain(digest)
    source["surum"]=7
    a,b,c,d=(1,"iskele"),(2,"iskele"),(2,"teras"),(3,"iskele")
    def part(room,x,word):
        return {"paket":room[0],"mekan":room[1],"ad":word,"x_cm":x,"derinlik_cm":190}
    source["baglantilar"]=[{"kimlik":key,"cikis":part(fr,x,key+" çıkışı"),"varis":part(to,-x,key+" varışı")}
        for key,fr,to,x in (("bir",a,b,165),("iki",a,c,-165),("uc",b,d,165),("dort",c,d,-165))]
    source["yol"]={"secimler":["bir","iki"],"donusler":["uc","dort"]}
    source["ipuclari"].insert(2,{"paket":2,"mekan":"teras","karar":source["ipuclari"][1]["karar"].copy(),
        "gozlemler":[{"ad":"Teras işareti","metin":"Teras ölçümü.","tur":"numune",
                      "karakter":"saha-d","x_cm":0,"derinlik_cm":145}]})
    return source


class ConnectorPlanTest(unittest.TestCase):
    def test_explicit_same_room_name_different_exact_slices_and_v1_v2(self):
        for extended in (False,True):
            with self.subTest(extended=extended),tempfile.TemporaryDirectory() as work:
                root=Path(work)
                digest=make_workspace(root,extended)
                raw=encode(plan(digest))
                connection=prepare(root,digest,raw,sha(raw))
                self.assertEqual(connection.plan_raw,raw)
                self.assertEqual(connection.data["baglanti"]["cikis"]["scene"],"p0001-iskele")
                self.assertEqual(connection.data["baglanti"]["varis"]["scene"],"p0002-iskele")
                self.assertEqual(connection.data["baglanti"]["varis"]["origin"],[-1.65,.16,1.88])
                self.assertEqual(set(connection.files),{"karakterler/saha-a.tscn","karakterler/saha-b.tscn",
                                                       "mekanlar/p0001-iskele.tscn","mekanlar/p0002-iskele.tscn"})

    def test_original_digest_and_approved_connector_bytes_both_match(self):
        with tempfile.TemporaryDirectory() as work:
            root=Path(work)
            digest=make_workspace(root)
            value=plan(digest)
            raw=encode(value)
            with self.assertRaisesRegex(ValueError,"planı onay izi"):
                prepare(root,digest,raw+b" ",sha(raw))
            with self.assertRaisesRegex(ValueError,"makbuzu onaylanan"):
                prepare(root,"f"*64,raw,sha(raw))
            (root/"mekanlar/p0002-iskele.tscn").write_bytes(RAW_SCENE+b"\n")
            with self.assertRaisesRegex(ValueError,"orijinal makbuzla artık"):
                prepare(root,digest,raw,sha(raw))

    def test_no_inferred_edges_or_player_without_authorization(self):
        digest="a"*64
        meta,origin,reports=documents()
        for replace in (
            lambda p:p.update(calisma_sha256="b"*64),
            lambda p:p["oyuncu"].update(tasima=1),
            lambda p:p["oyuncu"].update(kimlik="saha-b"),
            lambda p:p["baglantilar"][0]["varis"].update(paket=1),
            lambda p:p["baglantilar"][0]["varis"].update(mekan="yanlis"),
            lambda p:p["baglantilar"][0]["varis"].update(ad="kaynak eşiği"),
            lambda p:p["baglantilar"][0]["varis"].update(x_cm=True),
            lambda p:p["baglantilar"][0]["varis"].update(derinlik_cm=211),
            lambda p:p["baglantilar"].append(p["baglantilar"][0]),
            lambda p:p.update(komut="res://mod.gd"),
        ):
            value=plan(digest)
            replace(value)
            with self.assertRaises(ValueError):inspect_plan(encode(value),digest,meta,origin,reports)
        reports["locations"][1]["source_sha256"]="f"*64
        with self.assertRaisesRegex(ValueError,"gerçek Godot"):
            inspect_plan(encode(plan(digest)),digest,meta,origin,reports)

    def test_chain_exact_same_named_rooms_are_distinguished_by_packet(self):
        digest="a"*64
        docs=triple()
        value=chain(digest)
        output=inspect_plan(encode(value),digest,*docs)
        self.assertEqual(output["surum"],2)
        self.assertEqual([x["kimlik"] for x in output["baglantilar"]],
            ["iskele-gecidi","sonraki-gecit"])
        self.assertEqual([x["varis"]["scene"] for x in output["baglantilar"]],
            ["p0002-iskele","p0003-iskele"])
        self.assertEqual(output["baglantilar"][1]["cikis"]["origin"],[1.6,.16,1.89])
        self.assertNotIn("baglanti",output)

    def test_chain_forbids_unapproved_jump_revisit_overlap_and_altered_engine_evidence(self):
        digest="a"*64
        docs=triple()
        for change in (
            lambda v:v["baglantilar"].reverse(),
            lambda v:v["baglantilar"][1].update(kimlik=v["baglantilar"][0]["kimlik"]),
            lambda v:v["baglantilar"][1]["cikis"].update(paket=1),
            lambda v:v["baglantilar"][1]["cikis"].update(paket=3),
            lambda v:v["baglantilar"][1]["varis"].update(paket=1),
            lambda v:v["baglantilar"][1]["cikis"].update(x_cm=-160),
            lambda v:v["baglantilar"][1]["cikis"].update(ad="HEDEF EŞİĞİ"),
            lambda v:v["baglantilar"][1]["varis"].update(paket=4),
            lambda v:v["baglantilar"].pop(),
            lambda v:v["baglantilar"].extend(v["baglantilar"]*3),
        ):
            value=chain(digest)
            change(value)
            with self.assertRaises(ValueError):inspect_plan(encode(value),digest,*docs)
        docs[2]["locations"][2]["source_sha256"]="f"*64
        with self.assertRaisesRegex(ValueError,"gerçek Godot"):
            inspect_plan(encode(chain(digest)),digest,*docs)

    def test_chain_refuses_second_copy_of_explicit_source_player(self):
        digest="a"*64
        metadata,provenance,reports=triple()
        metadata["locations"][2]["cast"]=["saha-a"]
        provenance["paketler"][2]["karakterler"]=["saha-a"]
        with self.assertRaisesRegex(ValueError,"varışta yinelenemez"):
            inspect_plan(encode(chain(digest)),digest,metadata,provenance,reports)

    def test_story_clues_follow_exact_source_slices_residents_and_final_room(self):
        digest="a"*64
        result=inspect_plan(encode(story_chain(digest)),digest,*triple())
        self.assertEqual(result["profil"],"ayri-paket-gecidi-3")
        self.assertEqual([x["sahne"] for x in result["ipuclari"]],
                         ["p0001-iskele","p0002-iskele","p0003-iskele"])
        self.assertEqual([x["karakter"] for x in result["ipuclari"]],[None,"saha-b","saha-c"])
        self.assertEqual(result["ipuclari"][2]["origin"],[0.,.16,1.45])

    def test_story_clues_refuse_wrong_slice_cast_coordinates_and_extra_execution_field(self):
        digest="a"*64
        docs=triple()
        for change in (
            lambda v:v.update(surum=2),
            lambda v:v["ipuclari"].pop(),
            lambda v:v["ipuclari"].reverse(),
            lambda v:v["ipuclari"].append(v["ipuclari"][0]),
            lambda v:v["ipuclari"][0].update(karakter="saha-a"),
            lambda v:v["ipuclari"][1].update(karakter="saha-c"),
            lambda v:v["ipuclari"][1].update(x_cm=-160),
            lambda v:v["ipuclari"][1].update(x_cm=160),
            lambda v:v["ipuclari"][0].update(derinlik_cm=False),
            lambda v:v["ipuclari"][2].update(metin="x"*221),
            lambda v:v["ipuclari"][1].update(metin="çizgi\u202e"),
            lambda v:v["ipuclari"][1].update(komut="özel motor komutu"),
        ):
            value=story_chain(digest)
            change(value)
            with self.assertRaises(ValueError):inspect_plan(encode(value),digest,*docs)
        value=story_chain(digest)
        value["ipuclari"][1].update(x_cm=-85,derinlik_cm=188)
        self.assertEqual(inspect_plan(encode(value),digest,*docs)["ipuclari"][1]["x_cm"],-85)
        value["ipuclari"][1]["x_cm"]=-86
        with self.assertRaisesRegex(ValueError,"80 cm"):
            inspect_plan(encode(value),digest,*docs)

    def test_v4_observations_exactly_ordered_with_real_room_and_style(self):
        digest="a"*64
        result=inspect_plan(encode(observations_chain(digest)),digest,*triple())
        self.assertEqual(result["profil"],"ayri-paket-gecidi-4")
        self.assertEqual([len(g["gozlemler"]) for g in result["ipuclari"]],[1,2,1])
        self.assertEqual([o["tur"] for o in result["ipuclari"][1]["gozlemler"]],["defter","mercek"])
        self.assertEqual(result["ipuclari"][1]["gozlemler"][1]["origin"],[.70,.16,1.45])

    def test_v4_rejects_repeated_interaction_point_bad_shape_and_legacy_laundering(self):
        digest="a"*64
        docs=triple()
        for change in (
            lambda v:v.update(surum=3),
            lambda v:v["ipuclari"].pop(),
            lambda v:v["ipuclari"][1].update(paket=True),
            lambda v:v["ipuclari"][1].update(mekan="yanlis"),
            lambda v:v["ipuclari"][1]["gozlemler"].clear(),
            lambda v:v["ipuclari"][1]["gozlemler"].extend(v["ipuclari"][1]["gozlemler"]),
            lambda v:v["ipuclari"][1]["gozlemler"][1].update(x_cm=69),
            lambda v:v["ipuclari"][1]["gozlemler"][1].update(x_cm=-160),
            lambda v:v["ipuclari"][1]["gozlemler"][1].update(tur="tanınmayan-şekil"),
            lambda v:v["ipuclari"][1]["gozlemler"][1].update(calisabilir=True),
            lambda v:v["ipuclari"][1]["gozlemler"][1].update(karakter="saha-a"),
        ):
            value=observations_chain(digest)
            change(value)
            with self.assertRaises(ValueError):inspect_plan(encode(value),digest,*docs)
        value=observations_chain(digest)
        value["ipuclari"][1]["gozlemler"][1]["x_cm"]=70
        inspect_plan(encode(value).ljust(24576,b" "),digest,*docs)
        with self.assertRaisesRegex(ValueError,"24 KiB"):
            inspect_plan(encode(value).ljust(24577,b" "),digest,*docs)

    def test_v5_exact_decision_is_part_of_each_original_room_not_route_connectivity(self):
        digest="a"*64
        docs=triple()
        source=decision_chain(digest)
        review=inspect_plan(encode(source),digest,*docs)
        self.assertEqual(review["profil"],"ayri-paket-gecidi-5")
        self.assertEqual(review["baglantilar"],inspect_plan(encode(observations_chain(digest)),digest,*docs)["baglantilar"])
        self.assertEqual([g["karar"]["dogru"] for g in review["ipuclari"]],[0,1,0])
        self.assertEqual([g["karar"] for g in review["ipuclari"]],[g["karar"] for g in source["ipuclari"]])

    def test_v5_refuses_missing_final_decision_ambiguous_answers_and_unreviewed_commands(self):
        digest="a"*64
        docs=triple()
        for change in (
            lambda v:v.update(surum=4),
            lambda v:v["ipuclari"][-1].pop("karar"),
            lambda v:v["ipuclari"][1]["karar"].update(dogru=True),
            lambda v:v["ipuclari"][1]["karar"].update(dogru="0"),
            lambda v:v["ipuclari"][1]["karar"].update(dogru=2),
            lambda v:v["ipuclari"][1]["karar"].update(secenekler=["ışık","IŞIK"]),
            lambda v:v["ipuclari"][1]["karar"].update(secenekler=["Yerel defter"]),
            lambda v:v["ipuclari"][1]["karar"].update(soru="ş"*141),
            lambda v:v["ipuclari"][1]["karar"].update(dogru_yanit="x"*221),
            lambda v:v["ipuclari"][1]["karar"].update(yanlis_yanit="YEREL GÖZLEM KARARI DOĞRULUYOR."),
            lambda v:v["ipuclari"][1]["karar"].update(komut="özel motor komutu"),
        ):
            value=decision_chain(digest)
            change(value)
            with self.assertRaises(ValueError):inspect_plan(encode(value),digest,*docs)
        inspect_plan(encode(decision_chain(digest)).ljust(32768,b" "),digest,*docs)
        with self.assertRaisesRegex(ValueError,"32 KiB"):
            inspect_plan(encode(decision_chain(digest)).ljust(32769,b" "),digest,*docs)

    def test_v6_recall_is_an_earlier_exact_variant_and_never_authors_a_jump(self):
        digest="a"*64
        docs=triple()
        source=branch_chain(digest)
        review=inspect_plan(encode(source),digest,*docs)
        self.assertEqual(review["profil"],"ayri-paket-gecidi-6")
        self.assertEqual(review["baglantilar"],inspect_plan(encode(decision_chain(digest)),digest,*docs)["baglantilar"])
        self.assertIsNone(review["ipuclari"][0]["karar"]["hatirla"])
        self.assertEqual(review["ipuclari"][1]["karar"]["hatirla"]["onceki"],0)
        source["ipuclari"][2]["karar"]["hatirla"]["paket"]=2
        self.assertEqual(inspect_plan(encode(source),digest,*docs)["ipuclari"][2]["karar"]["hatirla"]["onceki"],1)
        self.assertEqual(review["ipuclari"][2]["karar"]["hatirla"]["onceki"],0)

    def test_v6_rejects_repeated_outcome_recall_of_current_future_or_unapproved_fields(self):
        digest="a"*64
        docs=triple()
        for change in (
            lambda v:v.update(surum=5),
            lambda v:v["ipuclari"][0]["karar"].update(hatirla=v["ipuclari"][1]["karar"]["hatirla"]),
            lambda v:v["ipuclari"][1]["karar"]["hatirla"].update(paket=2),
            lambda v:v["ipuclari"][1]["karar"]["hatirla"].update(paket=3),
            lambda v:v["ipuclari"][1]["karar"]["hatirla"].update(paket=True),
            lambda v:v["ipuclari"][1]["karar"]["hatirla"].update(mekan="yanlis"),
            lambda v:v["ipuclari"][1]["karar"]["hatirla"].update(onceki=0),
            lambda v:v["ipuclari"][1]["karar"]["hatirla"].update(yanitlar=["İZ","iz"]),
            lambda v:v["ipuclari"][1]["karar"].update(sonuclar=["ışık","IŞIK"]),
            lambda v:v["ipuclari"][1]["karar"].update(sonuclar=["a","b"*221]),
            lambda v:v["ipuclari"][1]["karar"].update(dogru=0),
            lambda v:v["ipuclari"][1]["karar"].update(hedef="sonraki-paket"),
        ):
            value=branch_chain(digest)
            change(value)
            with self.assertRaises(ValueError):inspect_plan(encode(value),digest,*docs)
        inspect_plan(encode(branch_chain(digest)).ljust(32768,b" "),digest,*docs)
        with self.assertRaisesRegex(ValueError,"32 KiB"):
            inspect_plan(encode(branch_chain(digest)).ljust(32769,b" "),digest,*docs)

    def test_v7_requires_four_explicit_portals_and_preserves_a_real_alternative(self):
        digest="a"*64
        docs=diamond_docs()
        plan=diamond_example(digest)
        review=inspect_plan(encode(plan),digest,*docs)
        self.assertEqual(review["profil"],"ayri-paket-gecidi-7")
        self.assertEqual([edge["varis"]["scene"] for edge in review["baglantilar"]],
            ["p0002-iskele","p0002-teras","p0003-iskele","p0003-iskele"])
        self.assertEqual([room["sahne"] for room in review["ipuclari"]],
            ["p0001-iskele","p0002-iskele","p0002-teras","p0003-iskele"])
        plan["baglantilar"].reverse()
        self.assertEqual(inspect_plan(encode(plan),digest,*docs),review)

    def test_v7_never_infers_missing_duplicate_rejoin_or_recall_of_unvisited_alternate(self):
        digest="a"*64
        docs=diamond_docs()
        for change in (
            lambda v:v.update(surum=6),
            lambda v:v["baglantilar"].pop(),
            lambda v:v["yol"]["secimler"].__setitem__(1,"bir"),
            lambda v:v["yol"]["donusler"].reverse(),
            lambda v:v["baglantilar"][1]["varis"].update(mekan="iskele"),
            lambda v:v["baglantilar"][3]["varis"].update(x_cm=-150),
            lambda v:v["baglantilar"][1]["cikis"].update(x_cm=106),
            lambda v:v["ipuclari"][2]["gozlemler"][0].update(x_cm=160),
            lambda v:v["ipuclari"][3]["karar"]["hatirla"].update(paket=2),
            lambda v:v["ipuclari"][3]["karar"]["hatirla"].update(paket=2,mekan="teras"),
        ):
            value=diamond_example(digest)
            change(value)
            with self.assertRaises(ValueError):inspect_plan(encode(value),digest,*docs)

    def test_vetted_allowlist_no_external_code_or_target_path(self):
        room="mekanlar/p0001-iskele.tscn"
        actor="karakterler/saha-a.tscn"
        original=RAW_SCENE+b'\n[ext_resource type="PackedScene" path="res://karakterler/saha-a.tscn" id="1"]\n'
        vetted_scene(original,room,{actor})
        for altered in (
            original.replace(b"saha-a.tscn",b"../../custom.tscn"),
            original.replace(b"saha-a.tscn",b"saha-b.tscn"),
            original.replace(b"PackedScene",b"Script"),
            original+b"script = ExtResource(1)\n",
            original+b'[sub_resource type="GDScript" id="Script1"]\n',
            original+b'[node name="Host" type="HTTPRequest"]\n',
            original+b'[connection signal="tree_entered"]\n',
            original+b'[sub_resource type="Curve" id="unknown"]\n',
            original+b'visible = SubResource("missing")\n',
            original+b'tracks/0/type = "method"\n',
        ):
            with self.assertRaises(ValueError):vetted_scene(altered,room,{actor})

    def test_source_file_and_receipt_stay_unchanged_on_plain_inspection(self):
        with tempfile.TemporaryDirectory() as work:
            root=Path(work)
            digest=make_workspace(root)
            raw=encode(plan(digest))
            before={p.relative_to(root):hashlib.sha256(p.read_bytes()).hexdigest()
                    for p in root.rglob("*") if p.is_file()}
            prepare(root,digest,raw,sha(raw))
            after={p.relative_to(root):hashlib.sha256(p.read_bytes()).hexdigest()
                   for p in root.rglob("*") if p.is_file()}
            self.assertEqual(before,after)
            self.assertEqual(before[Path(RECEIPT_NAME)],digest)
