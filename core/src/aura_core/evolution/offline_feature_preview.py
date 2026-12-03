"""Non-deploying preview for an allowlisted, zero-cost image operation.

Research may suggest a recipe ID and bounded options as data. It cannot provide
an implementation, dependency, path, tool name, or credentials. An accepted
recipe is applied automatically to a copy of already-decoded RGB pixels. No
I/O, network, installation, or runtime activation is available in this lane.
"""
from __future__ import annotations

import hashlib
from dataclasses import dataclass

_MAX_EDGE = 512
_RECIPE = "grayscale-rgb-v1"


@dataclass(frozen=True, slots=True)
class OfflineFeaturePreview:
    recipe_id: str
    rgb: bytes
    width: int
    height: int
    input_sha256: str
    output_sha256: str


def apply_offline_feature_preview(
    recipe: object, pixels: bytes, *, width: int, height: int,
) -> OfflineFeaturePreview:
    """Apply a fixed free built-in algorithm; reject unknown recipe fields."""
    if type(recipe) is not dict:
        raise ValueError("Unsupported offline preview recipe")
    # Reject non-JSON key objects before reading values from an untrusted dict.
    if len(recipe) != 1 or any(type(key) is not str for key in recipe):
        raise ValueError("Unsupported offline preview recipe")
    recipe_id = recipe.get("recipe_id")
    if type(recipe_id) is not str or recipe_id != _RECIPE:
        raise ValueError("Unsupported offline preview recipe")
    if (type(width) is not int or type(height) is not int
            or not 1 <= width <= _MAX_EDGE or not 1 <= height <= _MAX_EDGE):
        raise ValueError("Image dimensions exceed the offline preview bounds")
    if type(pixels) is not bytes or len(pixels) != width * height * 3:
        raise ValueError("Packed RGB bytes do not match preview dimensions")

    preview = bytearray(len(pixels))
    for start in range(0, len(pixels), 3):
        # Integer BT.601 luma approximation, rounded deterministically.
        red, green, blue = pixels[start:start + 3]
        value = (299 * red + 587 * green + 114 * blue + 500) // 1000
        preview[start] = preview[start + 1] = preview[start + 2] = value
    output = bytes(preview)
    return OfflineFeaturePreview(
        recipe_id=recipe_id, rgb=output, width=width, height=height,
        input_sha256=hashlib.sha256(pixels).hexdigest(),
        output_sha256=hashlib.sha256(output).hexdigest(),
    )
