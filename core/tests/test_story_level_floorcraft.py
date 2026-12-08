"""Metric surface fixtures: staggered seams, portable materials, safe thresholds."""
import dataclasses
import itertools
from pathlib import Path
import math
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from story_level_floorcraft import BOUND, FINISH, HIGH, LOW, mesh_data, modules
from story_level_plan import Room

class SurfaceTest(unittest.TestCase):
    def test_patterns_are_deterministic_disjoint_and_bounded(self):
        for style,coord in itertools.product(FINISH,range(-4,5)):
            room=Room("oda","arsi",coord,0,style)
            pieces=list(modules(room))
            self.assertEqual(pieces,list(modules(room)))
            self.assertTrue(8<len(pieces)<110)
            self.assertGreaterEqual(len({p.pigment for p in pieces}),3)
            for p in pieces:
                self.assertTrue(-BOUND<p.x0<p.x1<BOUND)
                self.assertTrue(-BOUND<p.y0<p.y1<BOUND)
                self.assertGreaterEqual(min(p.x1-p.x0,p.y1-p.y0),.18)
            for p,q in itertools.combinations(pieces,2):
                self.assertTrue(p.x1<q.x0 or q.x1<p.x0 or p.y1<q.y0 or q.y1<p.y0)
            coverage=sum((p.x1-p.x0)*(p.y1-p.y0) for p in pieces)/(2*BOUND)**2
            self.assertTrue(.91<coverage<.997)
        self.assertLess(BOUND,2-.18*1.55/2)
        self.assertLess(HIGH,.010)

    def test_each_plank_or_tile_is_a_closed_editable_beveled_component(self):
        base=Room("oda","arsi",0,0,"ahsap")
        fingerprints=set()
        for style in FINISH:
            room=dataclasses.replace(base,floor=style)
            data,faces,shades=mesh_data(room)
            fingerprints.add((len(data),len(faces)))
            self.assertEqual(len(faces),len(shades))
            self.assertEqual({LOW,.005,HIGH},{p[2] for p in data})
            for index in range(len(data)//12):
                tagged=faces[10*index:10*index+10]
                self.assertEqual(set(i for f in tagged for i in f),set(range(index*12,index*12+12)))
                edges={}
                for face in tagged:
                    for a,b in zip(face,(*face[1:],face[0])):
                        edge=tuple(sorted((a,b)))
                        edges[edge]=edges.get(edge,0)+1
                self.assertEqual(set(edges.values()),{2})
                self.assertTrue(math.isclose(len(edges)-len(tagged),10))
        self.assertEqual(len(fingerprints),4)
        rotated=dataclasses.replace(base,x=1)
        self.assertEqual({(p.x0,p.y0,p.x1,p.y1) for p in modules(rotated)},
                         {(p.y0,p.x0,p.y1,p.x1) for p in modules(base)})

if __name__=="__main__":
    unittest.main()
