"""Run inside Blender: independently reopen the two real editable room files."""
from __future__ import annotations

import math
from pathlib import Path
import sys

import bpy


def room_view(path: Path, expected_name: str, expected_actor: bool, expected_kind: str) -> dict:
    bpy.ops.wm.open_mainfile(filepath=str(path), load_ui=False, use_scripts=False)
    area = bpy.data.objects.get(expected_name)
    assert area is not None and area.get("aura_location_id") == "giris"
    held = {obj.get("aura_character_id") for obj in area.children if "aura_character_id" in obj}
    assert held and ("rol-1" in held) is expected_actor
    geometry = {obj.name: obj for obj in area.children if obj.type == "MESH"}
    assert len(geometry) >= 7
    if expected_kind == "entry":
        floor = geometry["Peron döşemesi"]
        assert {"Giriş sütunu sol", "Giriş sütunu sağ", "Duyuru panosu"} <= geometry.keys()
        assert "Parapet" not in geometry and "Anten direği" not in geometry
        assert math.isclose(floor.dimensions.x, 10.0, abs_tol=.001)
        assert math.isclose(floor.dimensions.y, 6.0, abs_tol=.001)
    else:
        floor = geometry["Çatı döşemesi"]
        assert {"Parapet", "Anten direği", "Sera yatağı sol", "Sera yatağı sağ"} <= geometry.keys()
        assert "Giriş sütunu sol" not in geometry
        assert math.isclose(floor.dimensions.x, 8.0, abs_tol=.001)
        assert math.isclose(floor.dimensions.y, 7.0, abs_tol=.001)
        assert math.isclose(geometry["Parapet"].dimensions.z, 1.30, abs_tol=.001)
    return {"size": (floor.dimensions.x, floor.dimensions.y), "actors": sorted(held)}


first, final = (Path(item).resolve(strict=True) for item in sys.argv[sys.argv.index("--") + 1:])
assert first != final
before = room_view(first, "Giriş kapısı", False, "entry")
after = room_view(final, "Saat çatısı", True, "roof")
assert before["size"] != after["size"]
print("AURA_EDITABLE_ROOM_BEFORE_AFTER_OK", before, after)
