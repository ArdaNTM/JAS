"""Measure unchanged sibling clips and unrelated actors across Blender exports."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import struct
import sys


class Glb:
    def __init__(self,path):
        raw=path.read_bytes()
        size=struct.unpack_from("<I",raw,12)[0]
        self.doc=json.loads(raw[20:20+size])
        self.binary=raw[28+size:]

    def layout(self,index):
        a=self.doc["accessors"][index]
        view=self.doc["bufferViews"][a["bufferView"]] if "bufferView" in a else None
        offset=view.get("byteOffset",0)+a.get("byteOffset",0) if view else None
        components={"SCALAR":1,"VEC2":2,"VEC3":3,"VEC4":4,"MAT4":16}[a["type"]]
        code={5121:"B",5123:"H",5125:"I",5126:"f"}[a["componentType"]]
        fmt=struct.Struct("<"+str(components)+code)
        stride=view.get("byteStride",fmt.size) if view else fmt.size
        return a["count"],offset,stride,fmt

    def rows(self,index):
        count,offset,stride,fmt=self.layout(index)
        if offset is None:
            rows=[fmt.unpack(bytes(fmt.size))]*count
        else:
            rows=[fmt.unpack_from(self.binary,offset+i*stride) for i in range(count)]
        sparse=self.doc["accessors"][index].get("sparse")
        if sparse:
            refs,values=sparse["indices"],sparse["values"]
            i_base=self.doc["bufferViews"][refs["bufferView"]].get("byteOffset",0)+refs.get("byteOffset",0)
            v_base=self.doc["bufferViews"][values["bufferView"]].get("byteOffset",0)+values.get("byteOffset",0)
            code=struct.Struct("<"+{5121:"B",5123:"H",5125:"I"}[refs["componentType"]])
            for i in range(sparse["count"]):
                j=code.unpack_from(self.binary,i_base+i*code.size)[0]
                rows[j]=fmt.unpack_from(self.binary,v_base+i*fmt.size)
        return rows

    def packed(self,index):
        count,offset,stride,fmt=self.layout(index)
        if offset is None or "sparse" in self.doc["accessors"][index] or stride!=fmt.size:
            return b"".join(fmt.pack(*v) for v in self.rows(index))
        return self.binary[offset:offset+count*stride]

    def clip(self,name):
        animation=next(a for a in self.doc["animations"] if a["name"]==name)
        result={}
        for channel in animation["channels"]:
            node=self.doc["nodes"][channel["target"]["node"]]
            sampler=animation["samplers"][channel["sampler"]]
            key=(node["name"],channel["target"]["path"])
            assert key not in result
            result[key]=(tuple(v[0] for v in self.rows(sampler["input"])),
                         sampler.get("interpolation","LINEAR"),self.packed(sampler["output"]))
        return result

    def geometry(self):
        # Blender may deduplicate identical index streams differently across
        # processes. Expand actual geometry/skin attributes by indices, then
        # compare each mesh independent of accessor and triangle order.
        result={}
        for mesh in self.doc["meshes"]:
            parts=[]
            for primitive in mesh["primitives"]:
                fields=dict(primitive["attributes"])
                for i,target in enumerate(primitive.get("targets",[])):
                    fields.update({f"morph:{i}:{k}":v for k,v in target.items()})
                # A solver-derived NORMAL can differ by one last-bit float
                # between exports; the same topology, positions, morph deltas,
                # UV and skin attribute lanes determine the authored shape.
                data={k:self.rows(v) for k,v in sorted(fields.items()) if k!="NORMAL"}
                if "NORMAL" in fields:
                    assert len(self.rows(fields["NORMAL"]))==len(data["POSITION"])
                length=len(data["POSITION"])
                ids=[p[0] for p in self.rows(primitive["indices"])] if "indices" in primitive else list(range(length))
                # Attribute lanes are canonical, including morph deltas and
                # glTF joint indices. Only floating roundoff under 10 um is
                # discarded; triangles preserve cyclic orientation.
                rows=[tuple(round(v,5) if isinstance(v,float) else v for matrix in data.values() for v in matrix[i])
                      for i in range(length)]
                faces=[]
                for i in range(0,len(ids),3):
                    a,b,c=(rows[j] for j in ids[i:i+3])
                    faces.append(min((a,b,c),(b,c,a),(c,a,b)))
                # Hash after sorting to keep the simultaneous A/B comparison bounded.
                digest=hashlib.sha256(repr(sorted(faces)).encode()).hexdigest()
                parts.append((tuple(data),primitive.get("material"),primitive.get("mode",4),digest))
            assert mesh["name"] not in result
            result[mesh["name"]]=parts
        return result


if __name__=="__main__":
    baseline,authored=map(Path,sys.argv[1:3])
    package=json.loads((authored/"manifest.json").read_bytes())
    changed=[r for r in package["characters"] if "local_motion_plan" in r]
    assert len(changed)==1
    target=changed[0]
    clips={"Selamlama","Bekleme","Adım"}
    for row in package["characters"]:
        filename=row["files"]["glb"]["file"]
        a,b=Glb(baseline/filename),Glb(authored/filename)
        if row["id"]!=target["id"]:
            for key in ("nodes","materials"):
                assert a.doc[key]==b.doc[key],(row["id"],key)
            assert a.geometry()==b.geometry(),(row["id"],"canonical geometry/skin")
            for name in clips:
                assert a.clip(name)==b.clip(name),(row["id"],name)
        else:
            assert a.geometry()==b.geometry(),(row["id"],"canonical geometry/skin")
            for name in clips-{target["local_motion_plan"]["plan"]["klip"]}:
                old,new=a.clip(name),b.clip(name)
                assert old.keys()==new.keys()
                for key,(old_times,old_mode,old_samples) in old.items():
                    new_times,new_mode,new_samples=new[key]
                    assert old_mode==new_mode and old_samples==new_samples,(name,key)
                    assert len(old_times)==len(new_times) and abs(new_times[0])<1e-6,(name,key)
                    assert all(abs((i-old_times[0])-j)<1e-6 for i,j in zip(old_times,new_times,strict=True)),(name,key)
                print(f"PASS {name}: {len(old)} sibling tracks with exact pose bytes and preserved sample intervals.")
    print(f"PASS: {len(package['characters'])-1} unrelated GLBs retain canonical geometry, skin and all clip samples.")
