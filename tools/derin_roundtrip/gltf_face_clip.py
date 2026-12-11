"""Consolidate disjoint glTF morph tracks into a single diagnostic clip.

Only used with a fresh Blender export. No animation retiming is done and the
binary buffer containing meshes, timings and weights is carried unchanged.
"""
import argparse
import json
from pathlib import Path
import struct

GLB_JSON = b"JSON"
MAGIC = b"glTF"


def decode(data):
    if len(data)<20:
        raise ValueError("Truncated GLB header")
    magic,version,length=struct.unpack_from("<4sII",data)
    size,kind=struct.unpack_from("<I4s",data,12)
    if magic!=MAGIC or version!=2 or len(data)!=length or kind!=GLB_JSON:
        raise ValueError("Need a well-formed GLB 2.0 with JSON first")
    if size<4 or size%4 or size>len(data)-20:
        raise ValueError("Invalid GLB JSON chunk")
    return json.loads(data[20:20+size]),data[20+size:]


def encode(document,binary_tail):
    payload=json.dumps(document,separators=(",",":"),ensure_ascii=False).encode("utf-8")
    payload+=b" "*((-len(payload))%4)
    return (struct.pack("<4sIII4s",MAGIC,2,20+len(payload)+len(binary_tail),len(payload),GLB_JSON)
            +payload+binary_tail)


def combine(document):
    clips=document.get("animations",[])
    samplers=[]
    channels=[]
    claimed=set()
    nodes=document.get("nodes",[])
    accessors=document.get("accessors",[])
    for clip in clips:
        raw_samplers=clip["samplers"]
        for channel in clip["channels"]:
            target=channel["target"]
            if target["path"]!="weights":
                continue
            node=target.get("node")
            if type(node) is not int or not 0<=node<len(nodes):
                raise ValueError("Morph track has invalid node")
            if node in claimed:
                raise ValueError("Overlapping tracks would double-drive a mesh")
            idx=channel.get("sampler")
            if type(idx) is not int or not 0<=idx<len(raw_samplers):
                raise ValueError("Morph track has invalid sampler")
            sampler=raw_samplers[idx]
            if any(type(sampler.get(key)) is not int or not 0<=sampler[key]<len(accessors)
                   for key in ("input","output")):
                raise ValueError("Morph sampler has invalid accessor")
            claimed.add(node)
            channels.append({**channel,"sampler":len(samplers)})
            samplers.append(sampler)
    if not channels:
        raise ValueError("No morph tracks to combine")
    return {**document,"animations":[{
        "name":"AURA_Derin_Diagnostic_Cues","samplers":samplers,"channels":channels}]}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source",type=Path)
    parser.add_argument("output",type=Path)
    s=parser.parse_args()
    try:
        doc,tail=decode(s.source.read_bytes())
        out=encode(combine(doc),tail)
        with s.output.open("xb") as file:
            file.write(out)
    except (OSError,ValueError,TypeError,KeyError) as err:
        parser.exit(2,f"Cannot combine diagnostic tracks: {err}\n")


if __name__=="__main__":
    main()
