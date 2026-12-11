"""Summarize native Blender eyelid overlap evidence without exporting meshes.

Usage: python tools/derin_eyelid_review.py path/to/native-report.json
BVH polygon pairs are diagnostic evidence, not visual defects or acceptance.
"""
import argparse
from collections import Counter
import json
from pathlib import Path
import re

POSES = ("0", "0.5", "0.75", "0.875", "1")
SIDES = ("Left", "Right")
GROUPS = {"upper", "lower", "anchor"}


def index(value):
    return type(value) is int and value >= 0


def summarize_pose(row):
    counts = Counter()
    seen = set()
    for hit in row["pairs"]:
        pair, groups, corners = (hit[key] for key in ("pair", "groups", "source_corners"))
        if len(pair) != 2 or not all(map(index, pair)) or pair[0] == pair[1]:
            raise ValueError("Invalid polygon pair")
        key = tuple(sorted(pair))
        if key in seen:
            raise ValueError("Duplicate polygon pair")
        seen.add(key)
        if len(groups) != 2 or not set(groups) <= GROUPS:
            raise ValueError("Unknown motion group")
        if len(corners) != 2 or any(
            len(face) < 3 or len(set(face)) != len(face) or not all(map(index, face))
            for face in corners
        ):
            raise ValueError("Invalid source corners")
        if set(corners[0]) & set(corners[1]):
            raise ValueError("Pairs sharing source corners are not isolated contacts")
        counts["/".join(sorted(groups))] += 1
    return {"pairs": len(seen), "motion_groups": dict(sorted(counts.items()))}


def summarize(data):
    if not re.fullmatch(r"[a-fA-F0-9]{64}", data["source_sha256"]):
        raise ValueError("Expected source SHA-256")
    raw = data["weight_groups"]
    if set(raw) != set(SIDES):
        raise ValueError("Expected both eyes")
    results = {}
    for side in SIDES:
        readings = raw[side]
        if set(readings) != set(POSES):
            raise ValueError("Missing or unexpected blink pose")
        results[side] = {pose: summarize_pose(readings[pose]) for pose in POSES}
    lashes = []
    for mesh in data["lashes"]:
        n = mesh["vertices"]
        counts = mesh["blink_shape_counts"]
        if not index(n) or any(not index(count) or count > n for count in counts.values()):
            raise ValueError("Invalid lash vertex count")
        lashes.append({
            "vertices": n,
            "armature_present": "ARMATURE" in mesh["modifiers"] or "Armature" in mesh["modifiers"],
            "left_blink_vertices": counts.get("eyeBlinkLeft"),
            "right_blink_vertices": counts.get("eyeBlinkRight"),
            "driver_count": len(mesh["animation_drivers"]),
        })
    return {
        "classification": "diagnostic-only",
        "visibility_tested": False,
        "visual_accepted": False,
        "eyes": results,
        "lash_meshes": lashes,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path)
    args = parser.parse_args()
    try:
        result = summarize(json.loads(args.report.read_text(encoding="utf-8-sig")))
    except (OSError, ValueError, KeyError, TypeError) as error:
        parser.exit(2, f"Invalid native evidence: {error}\n")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
