"""One fictional actor, exact-neutral morph-scope checks and real pair framing."""
import copy
import hashlib
import json
import math
from pathlib import Path
import struct
import sys
from unittest.mock import patch

import pytest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import story_actor_oral_revision_evidence as art
from story_actor_hair_revision_evidence import Delivery
from test_story_actor_recipe_review_handoff import png_bytes

PIN1="1"*64
PIN2="2"*64
POSE1="3"*64
POSE2="4"*64
STORY="5"*64


def mock_glb(doc, binary):
    body=json.dumps(doc,separators=(",",":"),ensure_ascii=False).encode()
    body+=b" "*(-len(body)%4)
    binary+=b"\x00"*(-len(binary)%4)
    return (struct.pack("<4sIIII",b"glTF",2,28+len(body)+len(binary),len(body),0x4e4f534a)
            +body+struct.pack("<II",len(binary),0x004e4942)+binary)


class Sample:
    def __init__(self):
        self.binary=bytearray(b"s"*16)
        self.doc={"asset":{"version":"2.0"},"nodes":[],"meshes":[],"accessors":[],"bufferViews":[],
                  "images":[],"skins":[],"buffers":[{"byteLength":0}]}
        self.rows={}
        for i,(name,count) in enumerate(zip(art.OWNED,(9,8,7),strict=True)):
            self.doc["nodes"].append({"name":name,"mesh":i})
            neutral=self.dense([(0.,0.,0.)]*count)
            meta={}
            for kind in ("POSITION","NORMAL"):
                if i==0:
                    idx=self.sparse(count)
                else:
                    idx=self.dense([(0.,0.,0.)]*count)
                row=self.doc["accessors"][idx]
                if kind=="POSITION":row.update(min=[0.,0.,0.],max=[0.,0.,0.])
                self.rows[i,kind]=idx
                meta[kind]=idx
            targets=[{},meta] if i==1 else [meta]
            names=["mouthSmileLeft","jawOpen"] if i==1 else ["jawOpen"]
            self.doc["meshes"].append({"extras":{"targetNames":names},"weights":[0]*len(names),
                "primitives":[{"attributes":{"POSITION":neutral},"targets":targets}]})
        self.doc["buffers"][0]["byteLength"]=len(self.binary)

    def store(self,values):
        self.binary.extend(b"\x00"*(-len(self.binary)%4))
        start=len(self.binary)
        self.binary.extend(values)
        i=len(self.doc["bufferViews"])
        self.doc["bufferViews"].append({"buffer":0,"byteOffset":start,"byteLength":len(values)})
        return i

    def append(self,row):
        i=len(self.doc["accessors"])
        self.doc["accessors"].append(row)
        return i

    def dense(self,points):
        v=self.store(b"".join(struct.pack("<fff",*row) for row in points))
        return self.append({"type":"VEC3","count":len(points),"componentType":5126,"bufferView":v})

    def sparse(self,count):
        ids=[0,2,4,6]
        i=self.store(struct.pack("<HHHH",*ids))
        v=self.store(struct.pack("<12f",*[0.]*12))
        return self.append({"type":"VEC3","count":count,"componentType":5126,"sparse":{
            "count":len(ids),"indices":{"bufferView":i,"componentType":5123},"values":{"bufferView":v}}})

    def window(self, a, binary, i, kind):
        count=9-i
        return art._window(a,binary,self.rows[i,kind],count,kind)

    def make(self, yes=False, mutate=None, *, extra=()):
        d=copy.deepcopy(self.doc); b=bytearray(self.binary)
        for i,n in self.rows:
            if not yes:continue
            w=self.window(d,b,i,n)
            value=.00125 if n=="POSITION" else .13
            struct.pack_into("<f",b,w.start,value)
            struct.pack_into("<f",b,w.start+12,-value)
            if n=="POSITION":
                low,high=art._axes(list(struct.iter_unpack("<fff",b[w.start:w.stop])))
                d["accessors"][w.index].update(min=low,max=high)
        if mutate:mutate(d,b,self)
        for index in extra:b[index]^=1
        return mock_glb(d,bytes(b))


@pytest.fixture
def sample(monkeypatch):
    s=Sample()
    monkeypatch.setattr(art,"OWNED",{
        name:(count,1,6,.0061) for name,count in zip(art.OWNED,(9,8,7),strict=True)})
    monkeypatch.setattr(art,"linked_scene",lambda d,b:{"shape":len(d["nodes"]),"bytes":len(b)})
    return s


def test_dense_sparse_and_neutral_exact(sample):
    x=art.compare_oral_glb(sample.make(),sample.make(True))
    assert len(x["yuzeyler"])==3 and x["korunan_ikili_bayt"]>200
    assert all(v["POSITION"]["etkilenen"]==2 and v["NORMAL"]["etkilenen"]==2
               for v in x["yuzeyler"].values())
    assert all(v["POSITION"]["azami_fark"]==.00125 for v in x["yuzeyler"].values())


@pytest.mark.parametrize("offset",[0,2,9,15,16,30])
def test_unrelated_data_is_protected(sample,offset):
    with pytest.raises(ValueError,match="dışında ikili veri"):
        art.compare_oral_glb(sample.make(),sample.make(True,extra=(offset,)))


@pytest.mark.parametrize("operation",[
    lambda doc,m:doc["nodes"][m].update(weights=[1]*len(doc["meshes"][m]["weights"])),
    lambda doc,m:doc["meshes"][m].update(weights=[1]*len(doc["meshes"][m]["weights"])),
    lambda doc,m:doc["meshes"][m]["extras"].update(targetNames=[]),
    lambda doc,m:doc["meshes"][m]["extras"].update(targetNames=["jawOpen"]*2),
    lambda doc,m:doc["meshes"][m]["primitives"].append(doc["meshes"][m]["primitives"][0]),
    lambda doc,m:doc["nodes"].append({"name":"Başka","mesh":m}),
    lambda doc,m:doc["nodes"].append(dict(doc["nodes"][m])),
    lambda doc,m:doc["nodes"][m].update(mesh=-1),
    lambda doc,m:doc["meshes"][m]["primitives"][0]["targets"][0].update(FOO=6),
])
def test_reject_structural_scope_changes(sample,operation):
    def edit(d,b,s):
        operation(d,0)
    with pytest.raises(ValueError):
        art.compare_oral_glb(sample.make(),sample.make(True,edit))


def att(d,s,m=0,k="POSITION"):
    return d["accessors"][s.rows[m,k]]


def test_sparse_ids_are_frozen(sample):
    def edit(d,b,s):
        view=att(d,s)["sparse"]["indices"]["bufferView"]
        index_start=d["bufferViews"][view]["byteOffset"]
        struct.pack_into("<H",b,index_start+2,1)
    with pytest.raises(ValueError,match="seyrek indisleri"):
        art.compare_oral_glb(sample.make(),sample.make(True,edit))


@pytest.mark.parametrize("bad_idx",[0,4,9,65535])
def test_invalid_sparse_index_rejected(sample,bad_idx):
    def edit(d,b,s):
        v=att(d,s)["sparse"]["indices"]["bufferView"]
        struct.pack_into("<H",b,d["bufferViews"][v]["byteOffset"]+2,bad_idx)
    with pytest.raises(ValueError,match="benzersiz ve sıralı"):
        art.compare_oral_glb(sample.make(),sample.make(True,edit))


@pytest.mark.parametrize("edit",[
    lambda d,s,w:d["images"].append({"bufferView":w.values}),
    lambda d,s,w:d["skins"].append({"inverseBindMatrices":w.index}),
    lambda d,s,w:d["nodes"][2].update(mesh=0),
    lambda d,s,w:d["meshes"][2]["primitives"][0]["attributes"].update(NORMAL=w.index),
    lambda d,s,w:d["meshes"][2]["primitives"][0].update(indices=w.index),
    lambda d,s,w:d["meshes"][1]["primitives"][0]["targets"][0].update(POSITION=w.index),
    lambda d,s,w:d["bufferViews"].append({"buffer":0,"byteOffset":w.start+4,"byteLength":4}),
    lambda d,s,w:d["accessors"].append({"bufferView":w.values}),
    lambda d,s,w:d["accessors"].append({"sparse":{"values":{"bufferView":w.values}}}),
    lambda d,s,w:d.update(animations=[{"samplers":[{"input":0,"output":w.index}]}]),
])
def test_and_keep_other_consumers_separate(sample,edit):
    def mutate(d,b,s):
        edit(d,s,s.window(d,b,0,"POSITION"))
    with pytest.raises(ValueError):
        art.compare_oral_glb(sample.make(),sample.make(True,mutate))


@pytest.mark.parametrize(("channel","value","message"),[
    ("POSITION",.00615,"noktaları"),
    ("POSITION",.14,"aşırı değer"),
    ("POSITION",float("inf"),"sonlu olmayan"),
    ("POSITION",float("nan"),"sonlu olmayan"),
    ("NORMAL",.6,"normal"),
    ("NORMAL",2.5,"aşırı değer"),
])
def test_scope_caps_actual_float_channels(sample,channel,value,message):
    def change(d,b,s):
        w=s.window(d,b,0,channel)
        struct.pack_into("<f",b,w.start,value)
        if channel=="POSITION" and math.isfinite(value):
            lo,hi=art._axes(list(struct.iter_unpack("<fff",b[w.start:w.stop])))
            d["accessors"][w.index].update(min=lo,max=hi)
    with pytest.raises(ValueError,match=message):
        art.compare_oral_glb(sample.make(),sample.make(True,change))


def test_unchanged_channel_is_not_art_progress(sample):
    with pytest.raises(ValueError,match="noktaları"):
        art.compare_oral_glb(sample.make(),sample.make())


def test_position_extent_must_be_truthful(sample):
    def tweak(d,b,s):
        att(d,s)["max"]=[8.,8.,8.]
    with pytest.raises(ValueError,match="gerçek noktalardan"):
        art.compare_oral_glb(sample.make(),sample.make(True,tweak))


def _delivery(root,pin,still,expr):
    metadata={"genislik":2,"yukseklik":1}
    payload=Delivery(pin,still,b"scoped",{},metadata)
    (root/art.EXPRESSION).write_bytes(expr)
    stamp={"bayt":len(expr),"sha256":hashlib.sha256(expr).hexdigest()}
    record={"surum":1,"profil":art.PROFILE,"karakter":art.ACTOR,"oyku_sha256":STORY,
            "teslim_sha256":pin,"ifade":{"dosya":art.EXPRESSION,**stamp,**metadata}}
    text=art.encode(record)
    (root/art.EXPRESSION_RECEIPT).write_bytes(text)
    return payload,hashlib.sha256(text).hexdigest()


def test_neutral_same_native_expression_changes_and_pins(tmp_path):
    a=tmp_path/"a";b=tmp_path/"b"
    a.mkdir();b.mkdir()
    neutral=png_bytes()
    receipt,x=_delivery(a,PIN1,neutral,png_bytes(bytes([120])*6))
    candidate,y=_delivery(b,PIN2,neutral,png_bytes(bytes([30])*6))
    with patch.object(art,"read_delivery",side_effect=[receipt,candidate]),patch.object(art,"compare_oral_glb",return_value={"verified":True}):
        report=art.compare_pairs(a,b,PIN1,PIN2,x,y,STORY)
    assert report["nötr_pikseller_korundu"] and report["uretim_yetkisi"] is False
    assert report["onceki"]["ifade"]["sha256"]!=report["sonraki"]["ifade"]["sha256"]


def test_bad_delivery_pin_fails_before_interpreting_expression(tmp_path):
    a=tmp_path/"a";a.mkdir()
    delivery,expected=_delivery(a,PIN1,png_bytes(),png_bytes(bytes([35])*6))
    assert art.read_expression(a,expected,delivery,STORY)[2]==(2,1)
    with pytest.raises(ValueError):
        art.read_expression(a,"f"*64,delivery,STORY)


def test_same_expression_pixels_are_not_counted_as_a_change(tmp_path):
    a,b=(tmp_path/"a",tmp_path/"b")
    a.mkdir();b.mkdir()
    old,x=_delivery(a,PIN1,png_bytes(),png_bytes(bytes([38])*6))
    new,y=_delivery(b,PIN2,png_bytes(),png_bytes(bytes([38])*6))
    with patch.object(art,"read_delivery",side_effect=[old,new]),pytest.raises(ValueError,match="İki farklı"):
        art.compare_pairs(a,b,PIN1,PIN2,x,y,STORY)


def test_neutral_change_rejected_even_with_resealed_candidate(tmp_path):
    a,b=(tmp_path/"a",tmp_path/"b")
    a.mkdir();b.mkdir()
    old,x=_delivery(a,PIN1,png_bytes(bytes([9])*6),png_bytes(bytes([38])*6))
    new,y=_delivery(b,PIN2,png_bytes(bytes([38])*6),png_bytes(bytes([30])*6))
    with patch.object(art,"read_delivery",side_effect=[old,new]),pytest.raises(ValueError,match="nötr"):
        art.compare_pairs(a,b,PIN1,PIN2,x,y,STORY)
