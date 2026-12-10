"""Write a new GLB with only the pinned two oral jaw delta accessors changed."""
import hashlib
import json
import struct
import math
import os
import sys

if not __debug__:
    raise RuntimeError("Kapsam denetimleri devre dışı bırakılamaz.")
from copy import deepcopy
from collections import Counter
from pathlib import Path
import numpy as np

def header(path):
    raw=Path(path).read_bytes()
    assert struct.unpack_from("<4sII",raw)==(b"glTF",2,len(raw))
    size,kind=struct.unpack_from("<I4s",raw,12)
    bn,btype=struct.unpack_from("<I4s",raw,20+size)
    assert kind==b"JSON" and btype==b"BIN\0" and bn+28+size==len(raw)
    return json.loads(raw[20:20+size]),raw[28+size:]

source,proof,dest=map(Path,sys.argv[1:])
assert source != dest and source != proof and proof != dest
assert not dest.exists() and not dest.is_symlink()
assert source.name=="karakter.glb" and source.is_file() and source.stat().st_size==25025412
assert proof.name=="morph-native.json" and proof.is_file() and proof.stat().st_size<=14_000_000
assert dest.name=="karakter.glb" and dest.parent.is_dir()
# Both the exact installed base and the generated native evidence are
# required. This is a fixed one-actor recipe, not a generic GLB editor.
assert all(not x.is_symlink() for p in (source,proof,dest.parent) for x in (p,*p.parents))
original,raw=header(source)
assert hashlib.sha256(Path(source).read_bytes()).hexdigest()=="9852859b337e2dcf89ef6f56d45f2ee66bdcafd0adbddd37eba3e4f7949a2323"
body=deepcopy(original)
proof_bytes=proof.read_bytes()
assert hashlib.sha256(proof_bytes).hexdigest()=="ec380b79038f70e752b0975f8d1bbbeda5a1d3ed33720d0a0c2fd92c5a7aa4e0"
native=json.loads(proof_bytes)
assert set(native)=={"teeth_base","tongue01","base.001"}
buf=bytearray(raw)
def dense_window(view_index,byte_length):
    v=body["bufferViews"][view_index]
    assert not v.get("byteStride") and byte_length==v["byteLength"]
    assert v["buffer"]==0 and 0<=v["byteOffset"]<=len(raw)-byte_length
    return v["byteOffset"]
def about(idx):
    a=body["accessors"][idx]
    assert a["type"]=="VEC3" and a["componentType"]==5126 and not a.get("byteOffset")
    n=int(a["count"])
    ids=np.arange(n)
    if "sparse" in a:
        assert "bufferView" not in a
        sp=a["sparse"]
        assert sp["indices"]["componentType"]==5123 and not sp["indices"].get("byteOffset")
        assert not sp["values"].get("byteOffset")
        k=sp["count"]
        loc=dense_window(sp["indices"]["bufferView"],k*2)
        ids=np.frombuffer(raw[loc:loc+k*2],dtype="<u2").astype(int)
        assert np.all(np.diff(ids)>0) and ids[-1]<n
        at=dense_window(sp["values"]["bufferView"],k*12)
    else:
        at=dense_window(a["bufferView"],n*12)
    return a,at,n,ids
def floats(idx):
    _a,start,n,ids=about(idx)
    result=np.zeros((n,3),dtype="<f4")
    result[ids]=np.frombuffer(raw[start:start+len(ids)*12],dtype="<f4").reshape((-1,3))
    return result
def world_to_asset(v):
    return v[:,[0,2,1]]*np.array([1.,1.,-1.])
def bounds(a,x):
    if "min" in a:a["min"]=x.min(0).tolist()
    if "max" in a:a["max"]=x.max(0).tolist()
def put(idx,values):
    a,at,n,ids=about(idx)
    assert len(values)==n
    packed=values.astype("<f4")
    omit=np.ones(n,dtype=bool);omit[ids]=False
    if np.any(omit):
        print("SPARSE_UNSUPPORTED",idx,np.count_nonzero(packed[omit]),np.max(np.abs(packed[omit])))
        assert np.max(np.abs(packed[omit]))<1e-6
        packed[omit]=0
    bounds(a,packed)
    buf[at:at+len(ids)*12]=packed[ids].tobytes()
    windows.append((at,at+len(ids)*12,idx))
windows=[]
mapped={}
for mesh_name,ch in native.items():
    mesh,=[m for m in body["meshes"] if m["name"]==mesh_name]
    names=mesh["extras"]["targetNames"]
    assert names.count("jawOpen")==1
    assert mesh.get("weights")==[0.]*len(names)
    primitive,=mesh["primitives"]
    assert len(primitive["targets"])==len(names)
    target=primitive["targets"][names.index("jawOpen")]
    assert set(target)=={"POSITION","NORMAL"}
    ai=primitive["attributes"]
    basis,base_n=floats(ai["POSITION"]),floats(ai["NORMAL"])
    old,old_n=floats(target["POSITION"]),floats(target["NORMAL"])
    pp=np.asarray(ch["position_rows"]).reshape((-1,3,3))
    cp=np.asarray(ch["corner_rows"])
    ref=world_to_asset(pp[:,0])
    old_key=world_to_asset(pp[:,1])-ref
    correction=world_to_asset(pp[:,2]-pp[:,1])
    corners=cp[:,0].astype(int)
    corner_basis,corner_old,corner_new=map(world_to_asset,(cp[:,1:4],cp[:,4:7],cp[:,7:10]))
    # A vertex may split at UV or smooth-edge seams. Its existing neutral
    # position AND jaw displacement witness the exact physical correspondence.
    # Split normal basis and prior jaw normal pick the original specific corner.
    posout=old.copy()
    normout=old_n.copy()
    by_vertex={}
    for i,corner in enumerate(corners):
        by_vertex.setdefault(corner,[]).append(i)
    for i,row in enumerate(basis):
        ids=np.flatnonzero(np.max(np.abs(ref-row),axis=1)<9e-7)
        assert len(ids)>0,(mesh_name,i,"no neutral",row,np.min(np.max(np.abs(ref-row),axis=1)))
        matched=ids[np.max(np.abs(old_key[ids]-old[i]),axis=1)<1.9e-6]
        if not len(matched):
            alt=np.unique(correction[ids],axis=0)
            if np.max(abs(alt))<9e-8:
                ci=np.concatenate([by_vertex.get(n,[]) for n in ids]).astype(int)
                assert np.max(np.abs(corner_new[ci]-corner_old[ci]))<.0010,(mesh_name,i,"unmatched normal correction")
                continue
            assert len(matched)>0,(mesh_name,i,row,old[i],old_key[ids],alt)
        ids=matched
        corrections=np.unique(correction[ids],axis=0)
        assert np.max(np.ptp(corrections,axis=0))<1e-8
        posout[i]+=corrections[0]
        if not np.any(corrections):
            # Nearby moved vertices can still affect this corner's normal.
            pass
        ci=np.concatenate([by_vertex.get(n,[]) for n in ids]).astype(int)
        assert len(ci)>0
        score=np.max(np.abs(corner_basis[ci]-base_n[i]),axis=1)+np.max(np.abs(corner_old[ci]-(old_n[i]+base_n[i])),axis=1)
        low=min(score)
        changed_norm=corner_new[ci]-corner_old[ci]
        if np.max(np.abs(changed_norm))<1e-8:continue
        assert low<.011,(mesh_name,i,float(low))
        best=ci[score<low+1e-5]
        nd=corner_new[best]-corner_old[best]
        assert max(np.ptp(nd,axis=0))<.0002,(mesh_name,i,len(best))
        normout[i]+=nd.mean(0)
    moved=np.linalg.norm(posout-old,axis=1)
    corroboration=np.linalg.norm(normout-old_n,axis=1)
    assert np.count_nonzero(moved)>200 if mesh_name=="teeth_base" else np.count_nonzero(moved)>80
    assert np.max(moved)<=ch["max"]+1.5e-6
    print(mesh_name,len(basis),int(np.count_nonzero(moved)),float(max(moved)),int(np.count_nonzero(corroboration)),float(max(corroboration)))
    put(target["POSITION"],posout)
    put(target["NORMAL"],normout)
    mapped[mesh_name]=[target["POSITION"],target["NORMAL"]]
cursor=0
for lo,hi,_idx in sorted(windows):
    assert lo>=cursor and buf[cursor:lo]==raw[cursor:lo]
    cursor=hi
assert len(windows)==6 and buf[cursor:]==raw[cursor:]
meta=json.dumps(body,ensure_ascii=False,separators=(",",":")).encode()
meta+=b" "*((-len(meta))%4)
with dest.open("xb") as target:
    target.write(struct.pack("<4sIII4s",b"glTF",2,28+len(buf)+len(meta),len(meta),b"JSON")+meta+struct.pack("<I4s",len(buf),b"BIN\0")+buf)
out,outbody=header(dest)
assert out==body and outbody==bytes(buf)
print("AURA_DERIN_MORPH",mapped,hashlib.sha256(Path(dest).read_bytes()).hexdigest())
