"""Verify review frames, editable lighting, and unchanged geometry/spawns."""
from __future__ import annotations

from array import array
import hashlib
import json
import math
from pathlib import Path
import struct
import sys

import bpy


def glb(p):
    raw=p.read_bytes()
    size,kind=struct.unpack_from("<I4s",raw,12)
    assert kind==b"JSON"
    return json.loads(raw[20:20+size]),raw[28+size:]


def file_record(root,record):
    p=root/record["file"]
    raw=p.read_bytes()
    assert len(raw)==record["bytes"]
    assert hashlib.sha256(raw).hexdigest()==record["sha256"]
    return p


def check_scene(root,row,profile):
    settings=row["local_scene_review"]
    assert settings["lighting"]==profile
    paths={shot:file_record(root,rec) for shot,rec in settings["shots"].items()}
    assert set(paths)=={"genel","ayrinti"}
    for p in paths.values():
        raw=p.read_bytes()
        assert raw[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack_from(">II",raw,16)==(720,480)
    source=file_record(root,row["files"]["blend"])
    bpy.ops.wm.open_mainfile(filepath=str(source),use_scripts=False)
    scene=bpy.context.scene
    assert scene["aura_lighting_profile"]==profile
    assert scene.camera["aura_camera_view"]=="genel"
    editable={o["aura_camera_view"]:o for o in scene.objects if o.get("aura_camera_view")}
    assert set(editable)=={"genel","ayrinti"}
    assert editable["genel"].data.type=="ORTHO" and editable["ayrinti"].data.type=="PERSP"
    assert (editable["genel"].location-editable["ayrinti"].location).length > 2
    assert all(o.name==settings["shots"][shot]["camera"] for shot,o in editable.items())
    lamps=[o for o in scene.objects if o.name.startswith("Mekân lambası ") and o.type=="LIGHT"]
    fixtures=[o for o in scene.objects if o.name.startswith("Lamba gövdesi ") and o.type=="MESH"]
    assert len(lamps)==len(fixtures)==2
    assert all(o.data.materials[0].node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value > 0.
               for o in fixtures)
    outer=next(o for o in scene.objects if o.name in {"Dış ortam ışığı","Kapıdan gelen ışık"})
    assert outer.data.type==("AREA" if row["kind"]=="workshop" else "SUN")
    assert scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value > 0
    data,binary=glb(file_record(root,row["files"]["glb"]))
    assert data.get("cameras",[])==[]
    assert "KHR_lights_punctual" not in data.get("extensionsUsed",[])
    assert not any(n.get("name","").startswith(("Lamba gövdesi","Mekân lambası")) for n in data["nodes"])
    spawns={n["extras"]["aura_character_id"]: n.get("translation") for n in data["nodes"]
            if "aura_character_id" in n.get("extras",{})}
    assert sorted(spawns)==sorted(row["cast_ids"])
    return paths,data,binary,spawns


def samples(p):
    image=bpy.data.images.load(str(p),check_existing=False)
    try:
        values=array("f",[0.])*len(image.pixels)
        image.pixels.foreach_get(values)
        indices=[4*(y*720+x) for y in range(65,410,7) for x in range(76,646,7)]
        return [(values[i],values[i+1],values[i+2]) for i in indices]
    finally:
        bpy.data.images.remove(image)


def rms(a,b):
    return math.sqrt(sum(((x-y)**2) for l,r in zip(a,b) for x,y in zip(l,r))/(3*len(a)))


def luminance(values):
    return sum(.2126*r+.7152*g+.0722*b for r,g,b in values)/len(values)


def verify(day,night):
    manifests=[json.loads((root/"manifest.json").read_bytes()) for root in (day,night)]
    assert manifests[0]["brief_sha256"]==manifests[1]["brief_sha256"]
    for row_a,row_b in zip(manifests[0]["locations"],manifests[1]["locations"],strict=True):
        assert row_a["id"]==row_b["id"]
        shots_a,gl_a,bin_a,spawn_a=check_scene(day,row_a,"gunduz")
        shots_b,gl_b,bin_b,spawn_b=check_scene(night,row_b,"gece")
        assert gl_a==gl_b and bin_a==bin_b and spawn_a==spawn_b
        sample_a={name:samples(p) for name,p in shots_a.items()}
        sample_b={name:samples(p) for name,p in shots_b.items()}
        assert rms(sample_a["genel"],sample_a["ayrinti"])>.035
        assert rms(sample_b["genel"],sample_b["ayrinti"])>.025
        assert luminance(sample_a["genel"])>luminance(sample_b["genel"])*1.15
        # A shaded detail can be brighter at night when a nearby practical is on.
        for name in sample_a:
            diff = rms(sample_a[name],sample_b[name])
            assert diff>.03,(row_a["id"],name,diff)
            print(f"PASS {row_a['id']} / {name}: day-night RGB RMS={diff:.3f}; GLB & spawn unchanged")


if __name__=="__main__":
    verify(*map(Path,sys.argv[sys.argv.index("--")+1:]))
