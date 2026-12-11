"""Write the original (not evaluated or masked) topology of one Blender mesh.

Open the chosen file in a clean background Blender with autoexec disabled,
then run this script with -- OBJECT_NAME new-report.json.
"""
import json
from pathlib import Path
import sys
import bpy


def main():
    remainder = sys.argv[sys.argv.index("--") + 1:]
    if len(remainder) != 2:
        raise ValueError("Expected explicit object name and new output JSON")
    name, filename = remainder
    mesh_object = bpy.data.objects.get(name)
    if mesh_object is None or mesh_object.type != "MESH":
        raise ValueError("Named mesh does not exist")
    mesh = mesh_object.data
    payload = {
        "vertices": len(mesh.vertices),
        "faces": [list(face.vertices) for face in mesh.polygons],
    }
    with Path(filename).open("x", encoding="utf-8") as file:
        json.dump(payload, file, separators=(",", ":"))


if __name__ == "__main__":
    main()
