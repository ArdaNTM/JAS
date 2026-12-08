"""Assemble three native Blender lip part channels into one portable GLB clip."""
from __future__ import annotations

import bisect
import json
import math
import struct

from story_dialogue_plan import CLIP_NAME, FPS, PARTS, POSES, need


def chunks(raw):
    need(len(raw)>=28 and struct.unpack_from("<4sII",raw)==(b"glTF",2,len(raw)),
         "Diyalog GLB başlığı geçersiz.")
    json_size,json_tag=struct.unpack_from("<I4s",raw,12)
    start=20+json_size
    need(json_tag==b"JSON" and start+8<len(raw),"Diyalog GLB JSON bölümü geçersiz.")
    bin_size,bin_tag=struct.unpack_from("<I4s",raw,start)
    need(bin_tag==b"BIN\0" and start+8+bin_size==len(raw),"Diyalog GLB ağ bölümü geçersiz.")
    return json.loads(raw[20:start]), raw[start+8:]


def native_dialogue(raw,job):
    doc,data=chunks(raw)
    native={CLIP_NAME+"-"+part for part in PARTS}
    original=doc["animations"]
    selected=[a for a in original if a["name"] in native]
    need(len(selected)==len(PARTS) and {a["name"] for a in selected}==native,"Blender üç yerel ağız parçasını dışa aktaramadı.")
    merged={"name":CLIP_NAME,"channels":[],"samplers":[]}
    for action in selected:
        need(len(action["channels"])==1 and len(action["samplers"])==1,
             "Diyalog klibi yalnız bir parça ağırlık kanalına sahip olmalı.")
        source=action["channels"][0]
        need(source["sampler"]==0 and source["target"]["path"]=="weights" and doc["nodes"][source["target"]["node"]]
             .get("extras",{}).get("aura_dialogue_part")==action["name"].removeprefix(CLIP_NAME+"-"),
             "Blender ağız kanalı doğru parçaya bağlı değil.")
        merged["channels"].append({**source,"sampler":len(merged["samplers"])})
        merged["samplers"].append(action["samplers"][0])
    doc["animations"]=[a for a in original if a["name"] not in native]+[merged]
    validate_dialogue(doc,data,job)
    encoded=json.dumps(doc,ensure_ascii=False,separators=(",",":"),allow_nan=False).encode("utf-8")
    encoded+=b" "*(-len(encoded)%4)
    return (struct.pack("<4sIII4s",b"glTF",2,28+len(encoded)+len(data),len(encoded),b"JSON")+encoded+
            struct.pack("<I4s",len(data),b"BIN\0")+data)


def float_accessor(doc,data,index,limit):
    accessors=doc["accessors"]
    need(type(index) is int and 0<=index<len(accessors),"Diyalog ağırlık adresi geçersiz.")
    item=accessors[index]
    field=item.get("bufferView")
    views=doc["bufferViews"]
    need(set(item)<={"bufferView","byteOffset","componentType","count","type","max","min"}
         and item.get("type")=="SCALAR" and item.get("componentType")==5126
         and type(field) is int and 0<=field<len(views) and type(item.get("count")) is int
         and 1<=item["count"]<=limit,"Diyalog ağırlığı yalnız sınırlı yerel kayan sayı dizisi olabilir.")
    box=views[field]
    base=box.get("byteOffset",0)
    local=item.get("byteOffset",0)
    length=box.get("byteLength")
    size=item["count"]*4
    need(box.get("buffer")==0 and "byteStride" not in box and
         all(type(v) is int and v>=0 for v in (base,local,length)) and
         (base+local)%4==0 and local+size<=length and base+length<=len(data),
         "Diyalog örneklerinin ağ bölümündeki adresi geçersiz.")
    out=struct.unpack_from("<"+"f"*item["count"],data,base+local)
    need(all(math.isfinite(x) for x in out),"Diyalog örneğinde geçersiz sayı var.")
    return out


def validate_dialogue(doc,data,job):
    animations=[value for value in doc["animations"] if value.get("name")==CLIP_NAME]
    need(len(animations)==1,"Tek bir birleşik Diyalog klibi gerekli.")
    clip=animations[0]
    channels,samplers=clip["channels"],clip["samplers"]
    need(len(channels)==len(samplers)==3 and {ch["sampler"] for ch in channels}=={0,1,2},
         "Diyalog tam üç ağız ağırlığı kanalından oluşmalı.")
    nodes=doc["nodes"]
    expected_parts=set(PARTS)
    keys=job["kareler"]
    duration=(keys[-1]["kare"]-1)/FPS
    targets=["Gülümseme",*POSES.values()]
    timeline=[(row["kare"]-1)/FPS for row in keys]
    for ch in channels:
        target=ch["target"]
        index=target["node"]
        need(type(index) is int and 0<=index<len(nodes) and target["path"]=="weights",
             "Diyalog yalnız üç ağız ağını canlandırabilir.")
        node=nodes[index]
        part=node.get("extras",{}).get("aura_dialogue_part")
        mesh=doc["meshes"][node["mesh"]]
        need(part in expected_parts and mesh.get("extras",{}).get("targetNames")==targets and
             all(len(p.get("targets",[]))==len(targets) for p in mesh["primitives"]),
             "Ağız biçimi dizisi eksik veya başka ağa bağlı.")
        expected_parts.remove(part)
        sampler=samplers[ch["sampler"]]
        need(sampler.get("interpolation")=="LINEAR","Ağız örnekleri doğrusal olmalı.")
        times=float_accessor(doc,data,sampler["input"],241)
        blend=float_accessor(doc,data,sampler["output"],241*len(targets))
        need(len(blend)==len(times)*len(targets) and abs(times[0])<.00001
             and abs(times[-1]-duration)<.00001 and all(a<b for a,b in zip(times,times[1:])),
             "Ağız klibi onaylı zaman çizelgesiyle eşleşmiyor.")
        codes=[None,*POSES]
        for frame,time in enumerate(times):
            # Blender samples may fall within float rounding distance of a
            # key. Evaluate the reviewed curve independently of sample rate.
            at=min(duration,max(0.,time))
            hi=min(len(timeline)-1,max(1,bisect.bisect_right(timeline,at)))
            lo=hi-1
            ratio=(at-timeline[lo])/(timeline[hi]-timeline[lo])
            want=[float(keys[lo]["agiz"]==code)*(1-ratio)+float(keys[hi]["agiz"]==code)*ratio for code in codes]
            sampled=blend[frame*len(targets):(frame+1)*len(targets)]
            need(all(abs(a-b)<.00025 for a,b in zip(want,sampled)),"Diyalog zaman örneği onaylı ağız biçimiyle uyuşmuyor.")
    return duration
