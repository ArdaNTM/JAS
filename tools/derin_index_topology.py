"""Check index topology before attempting a direct facial morph transfer.

This is a geometry gate, not evidence that vertex landmarks or dimensions
match. It intentionally never remaps indices or applies a shape key.
"""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import struct


def corners(face, count):
    if (
        len(face) < 3 or len(face) > 1024
        or any(type(i) is not int or i < 0 or i >= count for i in face)
        or len(set(face)) != len(face)
    ):
        raise ValueError("Invalid polygon indices")
    return tuple(face)


def rotate(face):
    """Make polygon comparison independent of its first corner."""
    first = face.index(min(face))
    return face[first:] + face[:first]


def signatures(faces, count):
    if type(count) is not int or not 1 <= count <= 2**32 - 1:
        raise ValueError("Invalid mesh vertex count")
    winding = Counter()
    unoriented = Counter()
    for row in faces:
        face = corners(row, count)
        forward = rotate(face)
        reverse = rotate(face[::-1])
        winding[forward] += 1
        unoriented[min(forward, reverse)] += 1
    if not winding:
        raise ValueError("No polygon data")
    return winding, unoriented


def digest(count, rows):
    stream = hashlib.sha256(struct.pack("<I", count))
    for face, repeats in sorted(rows.items()):
        stream.update(struct.pack("<II", len(face), repeats))
        stream.update(struct.pack(f"<{len(face)}I", *face))
    return stream.hexdigest()


def read_obj(path):
    vertices = 0
    faces = []
    with path.open(encoding="utf-8-sig") as file:
        for line in file:
            pieces = line.partition("#")[0].split()
            if not pieces:
                continue
            if pieces[0] == "v":
                vertices += 1
            elif pieces[0] == "f":
                face = []
                for item in pieces[1:]:
                    raw = int(item.partition("/")[0])
                    if raw == 0:
                        raise ValueError("OBJ indices cannot be zero")
                    face.append(raw - 1 if raw > 0 else vertices + raw)
                faces.append(tuple(face))
    return vertices, faces


def compare(reference, candidate):
    left_count, left = reference
    right_count, right = candidate
    left_winding, left_unsigned = signatures(left, left_count)
    right_winding, right_unsigned = signatures(right, right_count)
    same_count = left_count == right_count
    exact = same_count and left_winding == right_winding
    only_winding = same_count and not exact and left_unsigned == right_unsigned
    return {
        "reference_vertices": left_count,
        "candidate_vertices": right_count,
        "reference_polygons": sum(left_winding.values()),
        "candidate_polygons": sum(right_winding.values()),
        "reference_fingerprint": digest(left_count, left_winding),
        "candidate_fingerprint": digest(right_count, right_winding),
        "same_oriented_index_topology": exact,
        "winding_mismatch_only": only_winding,
        "reference_only_oriented_faces": sum((left_winding - right_winding).values()),
        "candidate_only_oriented_faces": sum((right_winding - left_winding).values()),
        "landmarks_validated": False,
        "transfer_applied": False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reference_obj", type=Path)
    parser.add_argument("candidate_mesh_json", type=Path)
    opts = parser.parse_args()
    try:
        candidate = json.loads(opts.candidate_mesh_json.read_text(encoding="utf-8"))
        report = compare(read_obj(opts.reference_obj), (candidate["vertices"], candidate["faces"]))
    except (OSError, ValueError, KeyError, TypeError) as error:
        parser.exit(2, f"Invalid mesh data: {error}\n")
    print(json.dumps(report, indent=2))
    return 0 if report["same_oriented_index_topology"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
