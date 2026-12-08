"""Approval and independent portable gaze validation with deliberate damage cases."""
import copy
import hashlib
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest

CORE = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(CORE/"scripts"))
from story_character_gaze import GAZE_PARTS, GAZE_PROFILE, GAZE_TARGETS, has_gaze, inspect_gaze


def local_payload():
    buffer=struct.pack("<9f",0.,0.,0.,.005,0.,0.,-.005,0.,0.)
    ext={"aura_eye_gaze":GAZE_PROFILE}
    entries=[{"bufferView":0,"byteOffset":12*i,"componentType":5126,"type":"VEC3","count":1} for i in range(3)]
    def mesh():
        return {"weights":[0,0,0],"extras":{"targetNames":["Göz kapama",*[key for key,_ in GAZE_TARGETS]]},
                "primitives":[{"attributes":{"POSITION":0},"targets":[{"POSITION":i} for i in range(3)]}]}
    nodes=[{"mesh":i,"skin":0,"extras":{**ext,"aura_face_side":side,"aura_portrait_part":part}}
           for i,(side,part) in enumerate((side,part) for side in "LR" for part in sorted(GAZE_PARTS))]
    doc={"nodes":nodes,"meshes":[mesh() for _ in nodes],"accessors":entries,
         "bufferViews":[{"buffer":0,"byteLength":len(buffer)}]}
    return doc,buffer,ext

class StoryGazeTest(unittest.TestCase):
    def test_exact_cli_selection_rejected_before_renderer(self):
        story=Path(__file__).with_name("fixtures")/"son-seferin-isigi.json"
        digest=hashlib.sha256(story.read_bytes()).hexdigest()
        with tempfile.TemporaryDirectory() as work:
            for ids in (["olmayan"],["ipek","ipek"]):
                with self.subTest(ids=ids):
                    target=Path(work)/"not-generated"
                    cmd=[sys.executable,str(CORE/"scripts"/"story_narrative_review.py"),
                         "uret","--plan",str(story),"--onay",digest,"--cikti",str(target),"--blender","do-not-run"]
                    for actor in ids:cmd.extend(["--bakis",actor])
                    result=subprocess.run(cmd,capture_output=True,encoding="utf-8",timeout=10)
                    self.assertEqual(result.returncode,1)
                    self.assertIn("Bakış hedefleri için öyküdeki farklı karakter kimliklerini seç.",result.stderr)
                    self.assertFalse(target.exists())

    def test_exact_known_profile_and_unselected_detection(self):
        doc,buffer,rig=local_payload()
        self.assertTrue(inspect_gaze(doc,buffer,doc["nodes"],rig,GAZE_PROFILE))
        self.assertTrue(has_gaze(doc))
        self.assertFalse(has_gaze({"nodes":[{"extras":{"aura_eye_gaze_note":"not a control"}}],"meshes":[]}))

    def test_rejects_bad_motion_and_unbounded_arrays(self):
        doc,buffer,rig=local_payload()
        for displacement in (float("nan"),float("inf"),.075,-.005):
            with self.subTest(displacement=displacement):
                altered=buffer[:12]+struct.pack("<f",displacement)+buffer[16:]
                with self.assertRaisesRegex(ValueError,"yer değiştirmesi sınır dışında"):
                    inspect_gaze(doc,altered,doc["nodes"],rig,GAZE_PROFILE)
        with self.assertRaisesRegex(ValueError,"paket sınırları"):
            inspect_gaze(doc,buffer[:-1],doc["nodes"],rig,GAZE_PROFILE)

    def test_rejects_grafts_overwrites_and_unapproved_animation_weight(self):
        doc,buffer,rig=local_payload()
        for field in ("extra_surface","forced_non_neutral","sibling_motion"):
            with self.subTest(field=field):
                altered=copy.deepcopy(doc)
                if field=="extra_surface":
                    altered["meshes"].append(altered["meshes"][0])
                elif field=="forced_non_neutral":
                    altered["nodes"][0]["weights"]=[0.,1.,0.]
                else:
                    altered["animations"]=[{"channels":[{"target":{"node":0,"path":"weights"}}]}]
                with self.assertRaises(ValueError):
                    inspect_gaze(altered,buffer,altered["nodes"],rig,GAZE_PROFILE)
