import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1] / "scripts"))
from fractions import Fraction as F
import itertools
import math
import pytest

from story_actor_pose_continuity import _bernstein, _classify, _half, checked_all, triangle_envelope

N = [(0., 0., 0.), (1., 0., 0.), (0., 1., 0.)]
UNIT = triangle_envelope(N,N,N)

def test_neutral_translation_constant():
    shifted = [(x+2, y+1, z-.8) for x,y,z in N]
    assert all(x.state=="geçti" for x in UNIT.values())
    assert all(x.state=="geçti" for x in triangle_envelope(N,N,shifted).values())

def test_previous_can_need_subdivision_but_candidate_identity_is_valid():
    p = [(0,0,0),(1,0,0),(0,1,1)]
    assert all(x.state=="geçti" for x in triangle_envelope(N,p,p).values())

def test_endpoint_inversion_is_a_failure_not_high_angle():
    flipped=[N[0],N[2],N[1]]
    state=triangle_envelope(N,N,flipped)
    assert state["yon_isareti"].state=="aşıldı"
    assert state["yon_isareti"].witness==1
    assert state["aday_dejenere_degil"].witness==F(1,2)

def test_collapse_between_unchanged_normal_endpoints_matters():
    # 180 degree in-plane rotation leaves the cross product unchanged at
    # 0 and 1 while the linear interpolation collapses halfway.
    other=[(0,0,0),(-1,0,0),(0,-1,0)]
    assert triangle_envelope(N,N,other)["aday_dejenere_degil"].witness==F(1,2)

def test_middle_failure_with_normalized_ends():
    # The two magnitudes change in opposite directions between two equal
    # end areas; the interval's midpoint area is instead 2.08333.
    neutral=[(0,0,0),(1,0,0),(0,F(1,3),0)]
    still=[(0,0,0),(F(1,3),0,0),(0,1,0)]
    state=triangle_envelope(neutral,neutral,still,area_ratio_max=F(11,10))
    assert state["alan_ust_sinir"].state=="aşıldı" and state["alan_ust_sinir"].witness==F(1,2)

def test_relative_orientation_against_moving_previous():
    old=[(0,0,0),(1,0,0),(0,1,1)]
    new=[(0,0,0),(1,0,0),(0,1,-1)]
    state=triangle_envelope(N,old,new)
    assert state["yon_acisi"].witness==1 and state["yon_isareti"].witness==1

def test_minor_continuous_translation_plus_rotation():
    u=[(0,0,0),(1,0,0),(0,1,1)]
    v=[(0,F(1,5),0),(1,F(1,5),0),(0,F(6,5),F(6,5))]
    result=triangle_envelope(N,u,v)
    assert all(row.state=="geçti" for row in result.values())

@pytest.mark.parametrize("record",[[], [N[0]], [(0,0),(0,0),(0,0)], [(1,2,3,4)]*3,
                                  [(math.inf,0,0)]*3, [(math.nan,0,0)]*3,
                                  [("1",0,0)]*3, [(True,0,0)]*3, [(11,0,0)]*3])
def test_bad_input_rejected(record):
    with pytest.raises(ValueError):
        triangle_envelope(N,N,record)

@pytest.mark.parametrize("args",[
 {"budget":True},{"budget":11},{"budget":-1},{"area_ratio_min":0},
 {"area_ratio_max":F(9,10)},{"orientation_min":1},{"orientation_min":0},
 {"area_twice_floor":0},{"area_twice_floor":-1}
])
def test_policy_is_bounded(args):
    with pytest.raises(ValueError):
        triangle_envelope(N,N,N,**args)

def test_power_curve_split_exactly():
    p=(F(0),F(0),F(1))
    assert _bernstein(p)==(0,0,1)
    assert _half((F(0),F(0),F(1)))==((0,0,F(1,4)),(F(1,4),F(1,2),1))

def test_conservative_inconclusive_never_passes():
    # Positive minimum at non-dyadic 1/3, a root nearby still has a safe
    # lower bound, but the original controls do not certify it.
    p=(F(1,9)+F(1,1000),F(-2,3),F(1))
    low=_classify(p,budget=0,strict=True)
    assert low.state=="belirsiz" and low.witness==(0,1)
    assert _classify(p,budget=7,strict=True).state=="geçti"

def test_touching_zero_is_allowed_only_for_closed_bounds():
    p=(F(1,4),-F(1),F(1))
    assert _classify(p,budget=7,strict=False).state=="geçti"
    assert _classify(p,budget=7,strict=True).witness==F(1,2)

def test_stop_first_fault_and_report_position():
    reversed_pose=[N[0],N[2],N[1]]
    def values():
        yield N,N,N
        yield N,N,reversed_pose
        pytest.fail("No records after this failure should be read.")
    tested, fault=checked_all(values())
    assert tested==2
    assert fault[0]==1
    assert fault[1]["yon_isareti"].state=="aşıldı"

def test_cannot_report_success_for_empty_or_oversized_input():
    with pytest.raises(ValueError):
        checked_all([])
    with pytest.raises(ValueError):
        checked_all(itertools.repeat((N,N,N)),maximum=2)

def test_pass_count_returns_no_failure():
    assert checked_all([(N,N,N)]*7)==(7,None)
