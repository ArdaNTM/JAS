"""Richer hair result is said only when the generated rig proves it."""
import unittest

from story_hair_attachment_receipt import FIT, PROFILE, REASON, STATE, hair_fit_receipt, verify_hair_fit_receipt


class HairFitReceiptTest(unittest.TestCase):
    def test_explicit_archive_states_do_not_invent_new_fitting(self):
        for rig in ({},{FIT:PROFILE}):
            self.assertIsNone(hair_fit_receipt(rig))
            self.assertIsNone(verify_hair_fit_receipt({},rig))
            with self.assertRaisesRegex(ValueError,"işareti eksik"):
                verify_hair_fit_receipt({"local_hair_attachment":{"surum":1,"durum":"uygulandi"}},rig)

    def test_typed_success_and_fallback_stay_one_to_one_with_the_actual_rig(self):
        for native,status in (({STATE:"uygulandi",FIT:PROFILE},{"surum":1,"durum":"uygulandi"}),
            ({STATE:"kaynak-korundu",REASON:"geometri-siniri"},
             {"surum":1,"durum":"kaynak-korundu","neden":"geometri-siniri"})):
            with self.subTest(native=native):
                self.assertEqual(hair_fit_receipt(native),status)
                row={"local_face_craft":"onayli", "local_hair_attachment":status}
                self.assertEqual(verify_hair_fit_receipt(row,native),status)
                for altered in ({},{"local_hair_attachment":status},
                    {"local_face_craft":"onayli","local_hair_attachment":{**status,"surum":True}},
                    {"local_face_craft":"onayli","local_hair_attachment":{**status,"neden":"yok"}}):
                    with self.assertRaisesRegex(ValueError,"ayrıntılı portreyle"):
                        verify_hair_fit_receipt(altered,native)

    def test_no_contradictory_tag_or_generic_exception_translation(self):
        for forged in ({STATE:"uygulandi"},{STATE:"kaynak-korundu"},
            {STATE:"uygulandi",FIT:PROFILE,REASON:"geometri-siniri"},
            {STATE:"kaynak-korundu",REASON:"geometri-siniri",FIT:PROFILE},
            {STATE:"kaynak-korundu",REASON:"dosya"},{STATE:1},{REASON:"geometri-siniri"}):
            with self.assertRaisesRegex(ValueError,"gerçek portre işaretiyle"):
                hair_fit_receipt(forged)


if __name__=="__main__":
    unittest.main()
