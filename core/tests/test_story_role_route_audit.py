"""Check non-migrating impact semantics for linear and branched old routes."""
from __future__ import annotations

from pathlib import Path
import unittest
from unittest.mock import patch

from test_story_cast_project import encode
from story_role_route_audit import Studio, endpoint_impact, route_impacts


def variant(site,packet,cast,mark):
    return {"mekan":site,"paket":packet,"kadro":cast,"sahne_sha256":mark*64}


def endpoint(site,packet,caption,x):
    return {"mekan":site,"paket":packet,"ad":caption,"x_cm":x,"derinlik_cm":190,"scene":f"p{packet:04d}-{site}"}


def studios():
    before=Studio(Path("onceki"),"a"*64,{},{"atolye":{"kind":"workshop"},"giris":{"kind":"entry"},"arsiv":{"kind":"workshop"}},
        {"rol-1":{"sahne":"p0001-atolye"},"rol-2":{"sahne":"p0001-atolye"},"rol-3":{"sahne":"p0002-giris"},
         "rol-4":{"sahne":"p0003-arsiv"}},
        {"p0001-atolye":variant("atolye",1,["rol-1","rol-2"],"a"),"p0002-giris":variant("giris",2,["rol-3"],"e"),
         "p0003-arsiv":variant("arsiv",3,["rol-4"],"a")}, {})
    after=Studio(Path("sonraki"),"b"*64,{},{"atolye":{"kind":"workshop"},"giris":{"kind":"roof"},"arsiv":{"kind":"workshop"}},
        {"rol-1":{"sahne":"p0002-giris"},"rol-2":{"sahne":"p0004-atolye"},"rol-3":{"sahne":"p0002-giris"},
         "rol-4":{"sahne":"p0003-arsiv"}},
        {"p0004-atolye":variant("atolye",4,["rol-2"],"a"),"p0002-giris":variant("giris",2,["rol-1","rol-3"],"a"),
         "p0003-arsiv":variant("arsiv",3,["rol-4"],"a")}, {})
    return before,after


class RoleRouteImpactTests(unittest.TestCase):
    def test_exact_missing_slice_does_not_transfer_coordinates_to_same_room(self):
        old,new=studios()
        point=endpoint("atolye",1,"Önceki atölye eşiği",165)
        outcome=endpoint_impact(point,old,new)
        self.assertEqual(outcome["bulgular"],["dilim-yok"])
        self.assertEqual(outcome["sonraki_ayni_mekan_dilimleri"],["p0004-atolye"])
        self.assertIsNone(outcome["sonraki_kadro"])
        self.assertEqual((outcome["sahne"],outcome["x_cm"],outcome["derinlik_cm"]),("p0001-atolye",165,190))
        self.assertNotIn("yeni_varis",outcome)

    def test_geometry_roster_and_packed_byte_differences_remain_separate(self):
        old,new=studios()
        changed=endpoint_impact(endpoint("giris",2,"Eski giriş eşiği",-165),old,new)
        stable=endpoint_impact(endpoint("arsiv",3,"Eski arşiv eşiği",-160),old,new)
        self.assertEqual(changed["bulgular"],["duzen-degisti","kadro-degisti","sahne-dosyasi-degisti"])
        self.assertEqual(changed["onceki_kadro"],["rol-3"])
        self.assertEqual(changed["sonraki_kadro"],["rol-1","rol-3"])
        self.assertEqual(stable["bulgular"],[])
        self.assertNotIn("onay",stable)

    def test_the_same_player_cannot_arrive_where_revised_cast_already_placed_it(self):
        old,new=studios()
        source={"surum":1,"oyuncu":{"kimlik":"rol-1"},"baglanti":{"kimlik":"tek",
            "cikis":endpoint("atolye",1,"Eski atölye",165),"varis":endpoint("giris",2,"Eski giriş",-165)}}
        unchanged=encode(source)
        with patch("story_role_route_audit.verify_touched") as verify:
            result=route_impacts(source,old,new)
        self.assertEqual(encode(source),unchanged)
        self.assertFalse(result["oyuncu"]["ilk_dilimde"])
        self.assertTrue(result["oyuncu"]["varista_yinelenir"])
        self.assertEqual(verify.call_args_list[0].args[1],{"p0001-atolye","p0002-giris"})
        self.assertEqual(verify.call_args_list[1].args[1],{"p0001-atolye","p0002-giris"})

    def test_version_three_keeps_both_actual_and_old_clue_actor_placement(self):
        old,new=studios()
        source={"surum":3,"oyuncu":{"kimlik":"rol-1"},"baglantilar":[{"kimlik":"tek",
            "cikis":endpoint("atolye",1,"Eski atölye",165),"varis":endpoint("giris",2,"Eski giriş",-165)}],
            "ipuclari":[{"sahne":"p0001-atolye","ad":"Ön not","karakter":"rol-2"},
                        {"sahne":"p0002-giris","ad":"Yeni kayıt","karakter":"rol-3"},
                        {"sahne":"p0002-giris","ad":"Ayrı kayıt","karakter":None}]}
        with patch("story_role_route_audit.verify_touched") as verify:
            result=route_impacts(source,old,new)
        self.assertEqual([item["yerinde"] for item in result["gozlem_kisileri"]],[False,True])
        self.assertEqual(result["gozlem_kisileri"][0]["sonraki_sahne"],"p0004-atolye")
        self.assertIn("p0004-atolye",verify.call_args_list[1].args[1])
        self.assertNotIn("p0004-atolye",verify.call_args_list[0].args[1])

    def test_version_six_does_not_rebind_lost_recalled_consequence(self):
        old,new=studios()
        source={"surum":6,"oyuncu":{"kimlik":"rol-1"},"baglantilar":[{"kimlik":"ilk",
            "cikis":endpoint("atolye",1,"Eski atölye",165),"varis":endpoint("giris",2,"Eski giriş",-165)},
            {"kimlik":"son","cikis":endpoint("giris",2,"Eski giriş çıkışı",165),
             "varis":endpoint("arsiv",3,"Eski arşiv",-165)}],
            "ipuclari":[{"sahne":"p0001-atolye","gozlemler":[{"karakter":"rol-2","ad":"Not","sahne":"p0001-atolye"}],
                         "karar":{"hatirla":None}},
                         {"sahne":"p0002-giris","gozlemler":[{"karakter":"rol-3","ad":"Kayıt","sahne":"p0002-giris"}],
                          "karar":{"hatirla":{"paket":1,"mekan":"atolye"}}}]}
        with patch("story_role_route_audit.verify_touched"):
            result=route_impacts(source,old,new)
        self.assertEqual(result["karar_dayanaklari"],[{"sahne":"p0002-giris","dayanak_sahne":"p0001-atolye","dayanak_var":False}])
        self.assertEqual(result["gecitler"][1]["varis"]["bulgular"],[])
