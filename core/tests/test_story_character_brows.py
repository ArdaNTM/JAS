"""Portable brow controls, actor scope and actual non-rigid nearby deformation."""
from pathlib import Path
import copy
import hashlib
import struct
import subprocess
import sys
import tempfile
import unittest

CORE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(CORE/"scripts"))
from story_character_brows import BROW_PROFILE,BROW_TARGETS,brow_point,has_brow_expression,inspect_brows


def payload():
    raw=struct.pack("<18f",-.002,-.006,.001,0.,0.,0.,.0004,.007,.001,0.,.002,0.,.002,-.006,.001,0.,0.,0.)
    ext={"aura_brow_expression":BROW_PROFILE}
    entries=[{"bufferView":0,"byteOffset":24*i,"componentType":5126,"type":"VEC3","count":2} for i in range(3)]
    def mesh(frown):
        return {"weights":[0,0,0],"extras":{"targetNames":["Kaş kaldır",*BROW_TARGETS]},
                "primitives":[{"attributes":{"POSITION":0},"targets":[{"POSITION":0},{"POSITION":frown},{"POSITION":1}]}]}
    nodes=[{"mesh":i,"skin":0,"extras":{**ext,"aura_face_side":side,"aura_portrait_part":"brow"}}
           for i,side in enumerate("LR")]
    return {"nodes":nodes,"meshes":[mesh(0),mesh(2)],"accessors":entries,
            "bufferViews":[{"buffer":0,"byteLength":len(raw)}]},raw,ext


class StoryBrowTest(unittest.TestCase):
    def test_native_curve_follows_face(self):
        front=lambda x,z: .09+3.*x*x+.7*z
        for sign in (-1,1):
            center=.025*sign
            def change(t,mode):
                x=center+(2*t-1)*.025*sign
                p=x,front(x,.03)-.001,.03
                q=brow_point(p,center,.025,sign,mode,front)
                self.assertAlmostEqual(q[1]-front(q[0],q[2]),-.001)
                return q[0]-x,q[2]-.03
            inner,outer=change(0.,BROW_TARGETS[0]),change(1.,BROW_TARGETS[0])
            self.assertLess(sign*inner[0],-.0015)
            self.assertLess(inner[1],-.003)
            self.assertAlmostEqual(outer[1],0.)
            middle,edge=change(.5,BROW_TARGETS[1]),change(0.,BROW_TARGETS[1])
            self.assertGreater(middle[1]-edge[1],.004)

    def test_rejects_assigned_first_and_repeated_actor(self):
        source=Path(__file__).with_name("fixtures")/"son-seferin-isigi.json"
        sha=hashlib.sha256(source.read_bytes()).hexdigest()
        with tempfile.TemporaryDirectory() as work:
            for ids in (["olmayan"],["ipek","ipek"]):
                with self.subTest(ids=ids):
                    destination=Path(work)/"never"
                    command=[sys.executable,str(CORE/"scripts"/"story_narrative_review.py"),
                             "uret","--plan",str(source),"--onay",sha,"--cikti",str(destination),"--blender","not-called"]
                    for actor in ids: command.extend(["--kas-mimigi",actor])
                    response=subprocess.run(command,capture_output=True,encoding="utf-8",timeout=10)
                    self.assertEqual(response.returncode,1)
                    self.assertIn("Kaş mimikleri için öyküdeki farklı karakter kimliklerini seç.",response.stderr)
                    self.assertFalse(destination.exists())

    def test_portable_accepts_only_real_bilateral_deltas(self):
        doc,raw,rig=payload()
        self.assertTrue(has_brow_expression(doc))
        self.assertFalse(has_brow_expression({"nodes":[],"meshes":[]}))
        self.assertTrue(inspect_brows(doc,raw,doc["nodes"],rig,BROW_PROFILE))
        for mode in ("wrong_part","equal_target","grafted_morph","animated_override","missing_buffer","nonfinite"):
            with self.subTest(mode=mode):
                changed=copy.deepcopy(doc)
                data=raw
                if mode=="wrong_part":
                    changed["nodes"][0]["extras"]["aura_face_side"]="R"
                if mode=="equal_target":
                    changed["meshes"][0]["primitives"][0]["targets"][1]["POSITION"]=1
                if mode=="grafted_morph":
                    changed["meshes"].append(changed["meshes"][0])
                if mode=="animated_override":
                    changed["animations"]=[{"channels":[{"target":{"node":0,"path":"weights"}}]}]
                if mode=="missing_buffer":
                    data=raw[:-1]
                if mode=="nonfinite":
                    data=struct.pack("<f",float("nan"))+raw[4:]
                with self.assertRaises(ValueError):
                    inspect_brows(changed,data,changed["nodes"],rig,BROW_PROFILE)
