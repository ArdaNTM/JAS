import hashlib

import pytest

from aura_core.evolution.offline_feature_preview import apply_offline_feature_preview


def test_offline_preview_applies_existing_algorithm_with_provenance():
    colors = bytes((255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255))
    recipe = {"recipe_id": "grayscale-rgb-v1"}
    first = apply_offline_feature_preview(recipe, colors, width=2, height=2)
    second = apply_offline_feature_preview(recipe, colors, width=2, height=2)
    assert first == second
    assert (first.width, first.height) == (2, 2)
    assert first.rgb == bytes((76, 76, 76, 150, 150, 150, 29, 29, 29, 255, 255, 255))
    assert first.input_sha256 == hashlib.sha256(colors).hexdigest()
    assert first.output_sha256 == hashlib.sha256(first.rgb).hexdigest()
    assert colors[:3] == b"\xff\x00\x00"


@pytest.mark.parametrize("recipe", [
    {"recipe_id": "external-package-v1"},
    {"recipe_id": "grayscale-rgb-v1", "dependency": "trial-only"},
    {"recipe_id": "grayscale-rgb-v1", "source": "code"},
    {"recipe_id": "grayscale-rgb-v1", "path": "output.png"},
    {"recipe_id": {"service": "requires-an-account"}},
    ["grayscale-rgb-v1"],
])
def test_offline_preview_rejects_non_allowlisted_recipe_or_extra_fields(recipe):
    with pytest.raises(ValueError, match="Unsupported"):
        apply_offline_feature_preview(recipe, b"\x00" * 3, width=1, height=1)


@pytest.mark.parametrize("width,height,pixels", [
    (True, 1, bytes(3)), (0, 1, b""), (513, 1, bytes(1539)),
    (1, 1, bytes(4)), (1, 1, bytearray(3)),
])
def test_offline_preview_requires_exact_bounded_immutable_input(width, height, pixels):
    with pytest.raises(ValueError):
        apply_offline_feature_preview(
            {"recipe_id": "grayscale-rgb-v1"}, pixels, width=width, height=height,
        )
