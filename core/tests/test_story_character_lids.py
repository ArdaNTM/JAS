"""Conforming aperture seam model and strict sparse morph validation."""
import hashlib
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest

CORE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(CORE/"scripts"))
from story_character_lids import LID_TARGETS, aperture_motion, morph_points


class LidShapeTest(unittest.TestCase):
    def test_mapped_seams_and_fixed_outer_corners(self):
        for mode in LID_TARGETS:
            for u in (-1.,-.55,0.,.55,1.):
                low,high=-.004,.006
                _,a=aperture_motion(u,high,low,high,"upper",mode)
                _,b=aperture_motion(u,low,low,high,"lower",mode)
                self.assertAlmostEqual(aperture_motion(u,high,low,high,"sclera",mode)[1],a)
                self.assertAlmostEqual(aperture_motion(u,low,low,high,"sclera",mode)[1],b)
                self.assertAlmostEqual(aperture_motion(u,high,low,high,"lash",mode)[1],a)
                if abs(u)==1:
                    self.assertEqual((a,b),(0.,0.))
                else:
                    self.assertGreater(abs(a),abs(b))
                    self.assertGreater((high+a)-(low+b),.003)

    def test_squint_cover_includes_the_iris_front_depth(self):
        low,high=-.004,.006
        squint=LID_TARGETS[0]
        for u in (-.32,0.,.32):
            # Centre and edges of normal iris: the old narrow falloff
            # left the iris visible through these opaque lid ribbons.
            for role,z in (("upper",high+.0020),("lower",low-.0013)):
                dy,_=aperture_motion(u,z,low,high,role,squint)
                self.assertLess(dy,-.0031)
        self.assertEqual(aperture_motion(0.,high+.006,low,high,"upper",squint),(0.,0.))
        self.assertEqual(aperture_motion(1.,high,low,high,"upper",squint),(0.,0.))

    def test_sparse_only_reads_ordered_indices_inside_exact_chunk(self):
        data=bytes((1,3,0,0))+struct.pack("<6f",0.,.004,0.,0.,-.003,0.)
        entry={"componentType":5126,"type":"VEC3","count":4,"sparse":{"count":2,
               "indices":{"bufferView":0,"componentType":5121},"values":{"bufferView":1}}}
        doc={"accessors":[entry],"bufferViews":[{"buffer":0,"byteOffset":0,"byteLength":2},
                                               {"buffer":0,"byteOffset":4,"byteLength":24}]}
        values=morph_points(doc,data,0,4)
        self.assertEqual(values[0],(0.,0.,0.))
        self.assertAlmostEqual(values[1][1],.004)
        self.assertAlmostEqual(values[3][1],-.003)
        for bad in (bytes((3,1))+data[2:],bytes((1,1))+data[2:],bytes((1,4))+data[2:],data[:-1]):
            with self.assertRaises(ValueError):
                morph_points(doc,bad,0,4)
        entry["bufferView"]=0
        with self.assertRaises(ValueError):
            morph_points(doc,data,0,4)

    def test_unknown_or_duplicate_actor_rejected_before_renderer(self):
        source=Path(__file__).with_name("fixtures")/"son-seferin-isigi.json"
        digest=hashlib.sha256(source.read_bytes()).hexdigest()
        with tempfile.TemporaryDirectory() as work:
            for ids in (["olmayan"],["ipek","ipek"]):
                with self.subTest(ids=ids):
                    target=Path(work)/"never"
                    command=[sys.executable,str(CORE/"scripts"/"story_narrative_review.py"),
                             "uret","--plan",str(source),"--onay",digest,"--cikti",str(target),"--blender","not-called"]
                    for actor in ids: command.extend(["--goz-ifadesi",actor])
                    process=subprocess.run(command,capture_output=True,encoding="utf-8",timeout=10)
                    self.assertEqual(process.returncode,1)
                    self.assertIn("Göz açıklığı için öyküdeki farklı karakter kimliklerini seç.",process.stderr)
                    self.assertFalse(target.exists())
