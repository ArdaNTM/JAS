"""One reviewed original portrait, local paint, and separately bounded editable targets."""
from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest

CORE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(CORE/"scripts"))
from story_character_face_craft import TARGETS,color_at,displacement,embedded_colors,selected_face

STORY=CORE/"tests/fixtures/son-seferin-isigi.json"
PORTRAITS=STORY.with_name("son-seferin-portreleri.json")


class FaceCraftTests(unittest.TestCase):
    def test_native_choice_pinned_to_exactly_one_reviewed_v2_actor(self):
        v1={"ipek":{"karakter":"ipek"}}
        v2={"ipek":{"karakter":"ipek","sac_dokusu":"dalgali"}}
        self.assertIsNone(selected_face([],{}))
        self.assertEqual(selected_face(["ipek"],v2),"ipek")
        for keys,plan in ((["ipek"],v1),(["ipek"],{}),(["../ipek"],v2),(["ipek","ipek"],v2)):
            with self.subTest(keys=keys,plan=plan):
                with self.assertRaises(ValueError):selected_face(keys,plan)

    def test_complection_is_local_opaque_and_differs_across_actual_landmarks(self):
        base=(.57,.32,.16,1.)
        back=color_at(.04,.04,-.01,base)
        cheek=color_at(.038,-.051,-.012,base)
        ring=color_at(.025,-.051,.012,base)
        self.assertEqual(back,base)
        self.assertGreater(cheek[0],base[0]+.07)
        self.assertLess(ring[1],base[1]-.02)
        self.assertNotEqual(cheek,ring)
        self.assertTrue(all(0<=c<=1 for color in (back,cheek,ring) for c in color))

    def test_bilateral_expressions_are_distinct_and_avoid_lip_center(self):
        cheek=displacement(.043,-.043,-.016,TARGETS[0])
        jaw_r=displacement(.042,-.043,-.047,TARGETS[1])
        jaw_l=displacement(-.042,-.043,-.047,TARGETS[1])
        self.assertGreater(cheek[2],.005)
        self.assertEqual(cheek[0],0.)
        self.assertGreater(jaw_r[0],.004)
        self.assertLess(jaw_l[0],-.004)
        for target in TARGETS:
            self.assertLess(math.dist(displacement(0.,-.06,-.035,target),(0,0,0)),.0001)

    def test_color_channel_declines_malformed_or_transparent_payload(self):
        binary=struct.pack("<8f",.2,.3,.4,1.,.4,.3,.2,1.)
        doc={"bufferViews":[{"buffer":0,"byteLength":len(binary)}],
             "accessors":[{"bufferView":0,"componentType":5126,"count":2,"type":"VEC4"}]}
        colors=embedded_colors(doc,binary,0,2)
        self.assertAlmostEqual(colors[0][0],.2)
        self.assertAlmostEqual(colors[1][0],.4)
        for altered in (binary[:-1],binary[:28]+struct.pack("<f",.5),
                        binary[:20]+struct.pack("<f",float("nan"))+binary[24:]):
            with self.assertRaises(ValueError):embedded_colors(doc,altered,0,2)

    def test_review_and_approval_fail_closed_without_native_launcher(self):
        legacy=json.loads(PORTRAITS.read_bytes())
        base=next(a for a in legacy["portreler"] if a["karakter"]=="ipek")
        enhanced={**base,"sac_dokusu":"dalgali","sac_ayrimi":"sol","sac_hacmi":105}
        with tempfile.TemporaryDirectory() as work:
            folder=Path(work)
            portrait=folder/"portre.json"
            target=folder/"not-created"
            command=[sys.executable,str(CORE/"scripts/story_narrative_review.py")]
            common=["--plan",str(STORY),"--portre-plani",str(portrait),"--yuz-isciligi","ipek"]
            portrait.write_bytes(PORTRAITS.read_bytes())
            result=subprocess.run([*command,"goster",*common],capture_output=True,encoding="utf-8",timeout=8)
            self.assertEqual(result.returncode,1)
            self.assertIn("onaylı v2 portre",result.stderr)
            raw=json.dumps({"surum":2,"portreler":[enhanced]},ensure_ascii=False).encode()
            portrait.write_bytes(raw)
            result=subprocess.run([*command,"goster",*common],capture_output=True,encoding="utf-8",timeout=8)
            self.assertEqual(result.returncode,0,result.stderr)
            self.assertIn("Yüz işçiliği: ipek",result.stdout)
            self.assertIn(hashlib.sha256(raw).hexdigest(),result.stdout)
            result=subprocess.run([*command,"uret",*common,"--onay",hashlib.sha256(STORY.read_bytes()).hexdigest(),
                                   "--portre-onayi","0"*64,"--cikti",str(target),"--blender","not-called"],
                                  capture_output=True,encoding="utf-8",timeout=8)
            self.assertEqual(result.returncode,1)
            self.assertIn("Portre",result.stderr)
            self.assertFalse(target.exists())
