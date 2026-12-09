"""Parametric restraints verified independently of any render or receiver."""
import itertools
import math
from pathlib import Path
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from character_lip_craft import COLUMNS, MouthProfile, ROLLS, THICKNESS, parameter, shape_rows
from character_face_detail_blender import grid_shell


def front(x,z):
    return -.060+3.1*x*x+2.25*(z+.028)**2


SKINS=((.140,.075,.050,1.),(.285,.128,.081,1.),(.56,.31,.21,1.))
WARM=(.30,.073,.060,1.)


def edge_count(faces):
    result={}
    for face in faces:
        for i,j in zip(face,(*face[1:],face[0]),strict=True):
            edge=tuple(sorted((i,j)))
            result[edge]=result.get(edge,0)+1
    return result


class AuthoredLipCraftTest(unittest.TestCase):
    def setUp(self):
        self.neutral=MouthProfile.from_traits((0.,)*7)

    def test_contour_and_thickness_hold_for_all_corner_combinations(self):
        for traits in itertools.product((-1.,1.),repeat=7):
            profile=MouthProfile.from_traits(traits)
            self.assertTrue(.016<profile.half_width<.021)
            for direction in (1,-1):
                grid=shape_rows(profile,direction,front)
                self.assertEqual(len(grid),len(ROLLS))
                self.assertTrue(all(len(row)==COLUMNS for row in grid))
                self.assertTrue(all(all(a[0]<b[0] for a,b in zip(row,row[1:])) for row in grid))
                for col in range(COLUMNS):
                    u=parameter(col)
                    x,seam,bell=profile.outline(u)
                    self.assertAlmostEqual(grid[0][col][0],x,places=14)
                    self.assertAlmostEqual(grid[0][col][2],seam,places=14)
                    self.assertTrue(.000078<=profile.boundary(u,direction)<=.0058)
                    for a,b in zip(grid,grid[1:]):
                        self.assertGreater((b[col][2]-a[col][2])*direction,0.)
                    for row in grid:
                        px,py,pz=row[col]
                        relief=front(px,pz)-py
                        self.assertTrue(.00009<relief<.0044)
                    x,y,z=grid[-1][col]
                    self.assertLess(front(x,z)-y,.00029)
                width=abs(grid[0][0][0]-grid[0][-1][0])
                self.assertTrue(.033<width<.043)
                if direction==1:
                    self.assertGreater(profile.boundary(-.28,1),profile.boundary(0.,1)+.00085)
                    self.assertGreater(profile.boundary(.28,1),profile.boundary(0.,1)+.00085)
                else:
                    self.assertGreater(profile.boundary(0.,-1),profile.boundary(.42,-1)+.00045)

    def test_shell_is_closed_positive_and_uses_same_number_of_paint_points(self):
        for direction in (1,-1):
            points,faces=grid_shell(shape_rows(self.neutral,direction,front),THICKNESS)
            self.assertEqual(len(points),2*COLUMNS*len(ROLLS))
            self.assertEqual(set(edge_count(faces).values()),{2})
            n=len(points)//2
            for a,b in zip(points[:n],points[n:],strict=True):
                self.assertAlmostEqual(b[1]-a[1],THICKNESS,places=14)
                self.assertEqual((a[0],a[2]),(b[0],b[2]))
            self.assertTrue(all(len(set(face))==4 for face in faces))
        chamber=self.neutral.chamber_rows(front)
        self.assertEqual(len(chamber),2)
        for i,col in enumerate(zip(*chamber,strict=True)):
            x,seam,bell=self.neutral.outline(parameter(i))
            self.assertLess(col[0][2],seam)
            self.assertGreater(col[1][2],seam)
            self.assertEqual(col[0][0],x)
            self.assertLess(col[1][2]-col[0][2],.0011)
            self.assertGreater(col[1][2]-col[0][2],.00021)

    def test_editable_linear_colors_rejoin_skin_without_artifact(self):
        for skin in SKINS:
            for direction in (1,-1):
                for i in range(COLUMNS):
                    u=parameter(i)
                    self.assertEqual(self.neutral.color(u,1.,direction,skin,WARM),skin)
                    for t in ROLLS:
                        paint=self.neutral.color(u,t,direction,skin,WARM)
                        self.assertTrue(all(math.isfinite(x) and 0<=x<=1 for x in paint))
                        self.assertEqual(paint[3],1.)
                        if u in (-1.,1.):
                            self.assertEqual(paint,skin)
                a=self.neutral.color(0.,0.,direction,skin,WARM)
                b=self.neutral.color(0.,.48,direction,skin,WARM)
                self.assertGreater(math.dist(a,skin),.019)
                self.assertGreater(math.dist(a,b),.016)
                self.assertGreater(math.dist(b,skin),.016)
        changed=MouthProfile.from_traits((.72,-.13,.53,.44,.60,-.57,.82))
        self.assertNotEqual(changed.outline(-.35),changed.outline(.35))
        self.assertNotEqual(self.neutral.color(.30,.48,1,SKINS[1],WARM),
                            changed.color(.30,.48,1,SKINS[1],WARM))

    def test_shape_changes_are_bounded_and_do_not_alter_faces_away_from_seam(self):
        p=self.neutral
        self.assertLess(abs(p.outline(0.)[1]+.033),.0004)
        self.assertLess(abs(p.outline(-1.)[1]-p.outline(1.)[1]),.00001)
        self.assertGreater(p.boundary(.31,1),p.boundary(.65,1))
        self.assertLess(p.boundary(.97,-1),.001)
        for direction in (1,-1):
            z=p.section(.27,.48,direction,front)[2]
            forward=front(.27*p.half_width,z)-p.section(.27,.48,direction,front)[1]
            dry=p.section(.27,1.,direction,front)
            self.assertGreater(forward,.0030)
            self.assertLess(front(dry[0],dry[2])-dry[1],.00028)

    def test_invalid_profiles_cannot_create_new_geometry(self):
        for traits in ((0.,)*6,(0.,)*8,(float("nan"),)*7,(1.001,)*7):
            with self.assertRaises(ValueError):
                MouthProfile.from_traits(traits)
        for index in (-1,COLUMNS,1.5,True):
            with self.assertRaises(ValueError):
                parameter(index)
        with self.assertRaises(ValueError):
            self.neutral.boundary(.4,0)
