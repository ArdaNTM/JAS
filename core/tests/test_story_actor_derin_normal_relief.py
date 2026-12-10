"""One reviewed normal-map change remains data-only and has active UV coverage."""
from __future__ import annotations

from copy import deepcopy
from pathlib import Path
import struct
import sys
import zlib

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import story_actor_derin_normal_relief as relief
from derive_story_actor_opaque_skin import _compile
from story_actor_recipe_preflight import digest


def chunk(kind, raw):
    body = kind + raw
    return struct.pack(">I", len(raw)) + body + struct.pack(">I", zlib.crc32(body))


def png(*, size=8, pixels=None, metadata=(), rgba=False):
    channels = 4 if rgba else 3
    rows = bytearray()
    for y in range(size):
        rows.append(0)
        for x in range(size):
            base = bytes([128, 127, 254, 255][:channels])
            value = (pixels or {}).get((x,y), base)
            rows.extend(value)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB",size,size,8,6 if rgba else 2,0,0,0))
            + b"".join(chunk(k,v) for k,v in metadata)
            + chunk(b"IDAT",zlib.compress(rows,1)) + chunk(b"IEND",b""))


def aligned(blob):
    return blob + b"\0" * (-len(blob)%4)


class Case:
    def __init__(self):
        # Triangle in the upper left chart. Reflective sampling or a false
        # lower-chart texture would leave all changed centres uncovered.
        uv = struct.pack("<6f",0,0,.65,0,0,.65)
        indices = struct.pack("<3H",0,1,2)
        points = struct.pack("<9f",0,0,0,.6,0,0,.2,.6,0)
        old = png(metadata=[(b"eXIf",b"\0"*54),(b"oFFs",b"\0"*9)])
        blobs = [old, uv, indices, points]
        offsets = [sum(len(aligned(b)) for b in blobs[:i]) for i in range(len(blobs))]
        self.raw = b"".join(map(aligned, blobs))
        self.base = {
            "asset":{"version":"2.0"},"scene":0,"scenes":[{"nodes":[0]}],
            "nodes":[{"name":relief.ROLE,"mesh":0}],
            "meshes":[{"primitives":[{"material":0,"attributes":{"POSITION":2,"TEXCOORD_0":0},"indices":1}]}],
            "materials":[{"name":relief.MATERIAL,"alphaMode":"OPAQUE",
                          "normalTexture":{"index":0,"scale":relief.NORMAL_SCALE}},
                         {"name":"Başka malzeme","roughness":.5}],
            "images":[{"bufferView":0,"mimeType":"image/png","name":"Onceki"}],
            "textures":[{"source":0,"sampler":0}],"samplers":[{"magFilter":9729},{"magFilter":9728}],
            "bufferViews":[{"buffer":0,"byteOffset":i,"byteLength":len(data)} for i,data in zip(offsets,blobs,strict=True)],
            "buffers":[{"byteLength":len(self.raw)}],
            "accessors":[{"bufferView":1,"componentType":5126,"type":"VEC2","count":3},
                         {"bufferView":2,"componentType":5123,"type":"SCALAR","count":3},
                         {"bufferView":3,"componentType":5126,"type":"VEC3","count":3}],
        }

    def source(self):
        return _compile(self.base,self.raw)

    def candidate(self, mutation=None, image=None, binary_mutation=None, base=None):
        d = deepcopy(base or self.base)
        start = len(self.raw)
        image = image or png(pixels={(1,1):b"\x88\x80\xff",(2,1):b"\x84\x81\xfd",(7,7):b"\x87\x7f\xfe"})
        d["materials"][0]["normalTexture"]["index"] = 1
        d["textures"].append({"source":1,"sampler":0,"name":"Derin yüz kabartısı"})
        d["images"].append({"bufferView":4,"mimeType":"image/png","name":"Derin yüz kabartısı"})
        d["bufferViews"].append({"buffer":0,"byteOffset":start,"byteLength":len(image)})
        d["buffers"][0]["byteLength"] = start + len(image)
        raw = bytearray(self.raw+aligned(image))
        if mutation:
            mutation(d)
        if binary_mutation:
            binary_mutation(raw)
        return _compile(d,raw)


@pytest.fixture
def case(monkeypatch):
    fx = Case()
    monkeypatch.setattr(relief,"REFERENCE",digest(fx.source()))
    monkeypatch.setattr(relief,"REFERENCE_SIZE",len(fx.source()))
    monkeypatch.setattr(relief,"NORMAL_SIZE",8)
    monkeypatch.setattr(relief,"linked_scene",lambda d,b:{
        "ag_sayisi":9,"kemik_sayisi":53,"mimikler":["jawOpen"],"gomulu_doku":len(d["images"]),
        "nokta_kayitlari":25293,
    })
    return fx


def verify(case, candidate):
    return relief.compare(case.source(),candidate,digest(candidate))


def test_exact_append_and_uv_counts(case):
    model = case.candidate()
    result = verify(case,model)
    assert result["motor_calistirildi"] is False
    assert result["uretim_yetkisi"] is False and result["gorsel_kabul"] is False
    assert result["iskelet"]["kemik_sayisi"] == 53
    assert result["korunan_ikili_bayt"] == len(case.raw)
    assert result["aday_glb_sha256"] == digest(model)
    stats = result["normal_olcumu"]
    assert stats == {"genislik":8,"yukseklik":8,"degisen_piksel":3,"dort_ve_ustu":3,
                     "yuzeyde_dort_ve_ustu":2,"yuzey_disinda_dort_ve_ustu":1,
                     "en_buyuk_kanal_farki":8,"uv_piksel_siniri":[1,1,7,7]}


@pytest.mark.parametrize("mutate",[
    lambda doc:doc["materials"][0]["normalTexture"].update(scale=.5),
    lambda doc:doc["materials"][0]["normalTexture"].update(texCoord=1),
    lambda doc:doc["materials"][0].update(alphaMode="BLEND"),
    lambda doc:doc["materials"][0].update(name="Başka"),
    lambda doc:doc["materials"][1].update(roughness=.9),
    lambda doc:doc["textures"][1].update(sampler=1),
    lambda doc:doc["textures"][1].update(source=0),
    lambda doc:doc["textures"][1].update(name="../başka.png/"),
    lambda doc:doc["images"][1].update(bufferView=0),
    lambda doc:doc["images"][1].update(uri="outside.png"),
    lambda doc:doc["images"][1].update(mimeType="image/jpeg"),
    lambda doc:doc["bufferViews"][4].update(byteOffset=0),
    lambda doc:doc["nodes"][0].update(translation=[0.1,0,0]),
    lambda doc:doc["textures"].append(dict(doc["textures"][1])),
    lambda doc:doc["accessors"][0].update(count=2),
])
def test_no_extra_material_scene_uv_or_sampling_changes(case,mutate):
    with pytest.raises(ValueError):
        verify(case,case.candidate(mutation=mutate))


def test_bytes_in_the_previous_model_cannot_be_resealed_as_a_relief(case):
    mutated = case.candidate(binary_mutation=lambda b:b.__setitem__(len(case.raw)-1,7))
    with pytest.raises(ValueError,match="ikili model verisi"):
        verify(case,mutated)


@pytest.mark.parametrize("new_image",[
    lambda:png(),                                       # identical normalized RGB
    lambda:png(size=4,pixels={(1,1):b"\xff\x7f\xfe"}),  # different dimensions
    lambda:png(pixels={(1,1):b"\xff\x7f\xfe\x80"},rgba=True), # transparent alpha
    lambda:png(pixels={(1,1):b"\xff\x7f\xfe"},metadata=[(b"eXIf",b"\0"*54)]),
    lambda:png(pixels={(7,7):b"\xff\x7f\xfe"}),        # all change is outside face UV chart
    lambda:png(pixels={(1,1):b"\x81\x7f\xfe"}),      # change below observation threshold
])
def test_pixels_cannot_hide_behind_metadata_noop_alpha_or_unused_uv(case,new_image):
    with pytest.raises(ValueError):
        verify(case,case.candidate(image=new_image()))


def test_surface_witness_uses_centres_and_both_triangle_windings():
    points=[(0,0),(.5,0),(0,.5),(1,1)]
    forward=relief.SurfaceCoverage(points,[0,1,2,3,3,3],size=8)
    reverse=relief.SurfaceCoverage(points,[2,1,0],size=8)
    for x,y,expected in [(0,0,True),(1,1,True),(3,3,False),(7,7,False)]:
        assert forward.covers(x,y) is expected
        assert reverse.covers(x,y) is expected
    with pytest.raises(ValueError,match="gerçek yüzey"):
        relief.SurfaceCoverage(points,[3,3,3],size=8)


def test_wrong_candidate_pin_source_or_file_never_produces_a_report(case,tmp_path):
    a=tmp_path/"eski"
    b=tmp_path/"aday"
    a.mkdir();b.mkdir()
    original=a/relief.MODEL
    candidate=b/relief.MODEL
    original.write_bytes(case.source())
    candidate.write_bytes(case.candidate())
    with pytest.raises(ValueError,match="tam izi"):
        relief.verify(original,candidate,"0"*64)
    with pytest.raises(ValueError,match="ayrı"):
        relief.verify(candidate,candidate,digest(candidate.read_bytes()))
    with pytest.raises(ValueError,match="ayrı"):
        relief.verify(original,b/"başka.glb",digest(candidate.read_bytes()))
    before=original.read_bytes()
    after=candidate.read_bytes()
    assert relief.verify(original,candidate,digest(after))["normal_olcumu"]["yuzeyde_dort_ve_ustu"] == 2
    assert original.read_bytes()==before and candidate.read_bytes()==after
    assert {p.name for p in b.iterdir()} == {relief.MODEL}
