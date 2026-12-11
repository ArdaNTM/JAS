import copy
import unittest

from gltf_face_clip import combine, decode, encode


class ClipTests(unittest.TestCase):
    def setUp(self):
        def clip(path, node, inp, out):
            return {"samplers":[{"input":inp,"output":out}],
                    "channels":[{"sampler":0,"target":{"path":path,"node":node}}]}
        self.base={"asset":{"version":"2.0"},"nodes":[{}, {},{}],"accessors":[{}, {}, {}, {}],
                   "animations":[clip("weights",0,0,1),clip("translation",1,0,1),clip("weights",2,2,3)]}

    def test_combine_keeps_only_distinct_weight_channels(self):
        original=copy.deepcopy(self.base)
        new=combine(self.base)["animations"][0]
        self.assertEqual(self.base,original)
        self.assertEqual([x["sampler"] for x in new["channels"]],[0,1])
        self.assertEqual([x["target"]["node"] for x in new["channels"]],[0,2])
        self.assertEqual([x["output"] for x in new["samplers"]],[1,3])

    def test_conflict_rejected(self):
        self.base["animations"].append(self.base["animations"][0])
        with self.assertRaisesRegex(ValueError,"Overlapping"):
            combine(self.base)

    def test_invalid_reference(self):
        self.base["animations"][0]["samplers"][0]["input"]=42
        with self.assertRaisesRegex(ValueError,"accessor"):
            combine(self.base)

    def test_no_morph_tracks(self):
        self.base["animations"]=self.base["animations"][1:2]
        with self.assertRaisesRegex(ValueError,"No morph"):
            combine(self.base)

    def test_binary_body_does_not_change(self):
        tail=b"\x04\x00\x00\x00BIN\x00\x17\x23\x42\xa1"
        doc,body=decode(encode(combine(self.base),tail))
        self.assertEqual(doc,combine(self.base))
        self.assertEqual(body,tail)

    def test_truncation(self):
        content=encode(self.base,b"")
        with self.assertRaises(ValueError):
            decode(content[:-3])


if __name__=="__main__":
    unittest.main()
