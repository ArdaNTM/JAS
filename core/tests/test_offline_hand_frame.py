import os
from pathlib import Path
import runpy

import pytest

SCRIPTS = Path(__file__).resolve().parents[2] / "scripts"


@pytest.fixture
def chain(monkeypatch):
    monkeypatch.syspath_prepend(str(SCRIPTS))
    return runpy.run_path(str(SCRIPTS / "check_offline_hand_frame.py"))


def test_regular_bounded_ppm_and_exact_rgb_length_only(chain, tmp_path):
    fixture = tmp_path / "frame.ppm"
    good = b"P6\n16 16\n255\n" + bytes(16 * 16 * 3)
    fixture.write_bytes(good)
    assert chain["read_ppm"](fixture) == (16, 16, bytes(16 * 16 * 3))
    for raw in (good[:-1], good + b"x", good.replace(b"16 16", b"961 16"), b"P6\n# external\n16 16\n255\n"):
        fixture.write_bytes(raw)
        with pytest.raises(ValueError):
            chain["read_ppm"](fixture)


def test_palm_grid_order_and_oriented_square(chain):
    anchors = chain["palm_anchors"]()
    assert len(anchors) == 2016
    assert anchors[:3] == ((0.5 / 24, 0.5 / 24), (0.5 / 24, 0.5 / 24), (1.5 / 24, 0.5 / 24))
    assert anchors[1152:1158] == ((0.5 / 12, 0.5 / 12),) * 6
    upright = [(100, 120), (92, 110), (100, 100), (108, 105), (109, 110), (91, 112), (93, 113)]
    (left, top), (right, right_top), (bottom_left, bottom) = chain["crop_corners"](upright)
    assert left < right and top < bottom
    assert left == bottom_left and top == right_top
    assert right - left == pytest.approx(bottom - top)
    with pytest.raises(ValueError):
        chain["crop_corners"]([(5, 5)] * 7)


def test_native_positive_and_blank_offline_frames(chain):
    assets = os.getenv("AURA_HAND_TEST_ASSETS")
    positive = os.getenv("AURA_HAND_TEST_POSITIVE_PPM")
    blank = os.getenv("AURA_HAND_TEST_BLANK_PPM")
    if not (assets and positive and blank):
        pytest.skip("Optional pinned ONNX and local PPM fixtures; no download in tests")
    hands = chain["infer_hands"](Path(assets), Path(positive))
    assert len(hands) == 1
    assert 0.8 <= hands[0].confidence <= 1.0
    assert len(hands[0].points) == 21
    assert all(0 <= v <= 1 for pair in hands[0].points for v in pair)
    assert len(set(hands[0].points)) == 21
    assert chain["infer_hands"](Path(assets), Path(blank)) == ()
