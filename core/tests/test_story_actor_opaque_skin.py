"""Defensive structural and alpha checks for the one pinned graphical repair."""
from __future__ import annotations

import hashlib
from pathlib import Path
import struct
import sys
import zlib

import pytest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import derive_story_actor_opaque_skin as opaque
from story_actor_recipe_review_handoff import bounded_still_rows, pixel_signature


def chunk(kind, raw):
    body = kind + raw
    return struct.pack(">I", len(raw)) + body + struct.pack(">I", zlib.crc32(body))


def png(raw_rows, *, width=2, height=2, flags=6, before=(), after=()):
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR",struct.pack(">IIBBBBB",width,height,8,flags,0,0,0))
            + b"".join(chunk(k,v) for k,v in before)
            + chunk(b"IDAT", zlib.compress(raw_rows, 1))
            + b"".join(chunk(k,v) for k,v in after) + chunk(b"IEND", b""))


def pixel(depth):
    return bytes([30, 42, 18, depth])


def full_atlas(*, as_rgb=False, alpha=255, tail=b"", mode=0, add=None):
    item = pixel(alpha)
    if as_rgb:
        item = item[:3]
    row = bytes([mode]) + item * 2048
    return png(row * 2048 + tail,width=2048,height=2048,flags=2 if as_rgb else 6,
               before=() if add is None else add)


def test_alpha_audit_checks_all_visible_channels_and_fills_implicit_rgb_alpha():
    assert opaque.opaque_pixel_count(full_atlas()) == 4_194_304
    assert opaque.opaque_pixel_count(full_atlas(as_rgb=True,add=[(b"bKGD",b"\x00"*6),(b"tIME",b"\x00"*7)])) == 4_194_304


@pytest.mark.parametrize("alpha",[0,1,128,254])
def test_one_transparent_or_translucent_pixel_is_not_a_candidate(alpha):
    row = b"\x00" + pixel(255) * 2048
    affected = b"\x00" + pixel(255) * 2047 + pixel(alpha)
    sample = png(row * 2047 + affected,width=2048,height=2048)
    with pytest.raises(ValueError,match="saydam"):
        opaque.opaque_pixel_count(sample)


@pytest.mark.parametrize("metadata",[
    [(b"tRNS",b"\x00"*6)],[(b"acTL",b"\x00"*8)],[(b"tIME",b"\x00"*6)],
    [(b"bKGD",b"\x00"*6),(b"bKGD",b"\x00"*6)],[(b"cHRM",b"\x00"*7)],
])
def test_an_alpha_witness_never_sanitizes_transparency_extensions(metadata):
    with pytest.raises(ValueError):
        opaque.opaque_pixel_count(full_atlas(as_rgb=True,add=metadata))


def test_alpha_checks_png_bytes_and_actual_rows():
    with pytest.raises(ValueError,match="sonla"):
        opaque.opaque_pixel_count(full_atlas(tail=b"extra"))
    with pytest.raises(ValueError,match="filtresi"):
        opaque.opaque_pixel_count(full_atlas(mode=7))
    with pytest.raises(ValueError,match="2048"):
        opaque.opaque_pixel_count(png((b"\0"+pixel(255)*2)*2))


@pytest.mark.parametrize("filter_number",[0,1,2,3,4])
def test_shared_rgba_scanline_decoder_preserves_still_signatures(filter_number):
    previous=[30,42,18,255,41,52,29,255]
    expected=[45,15,28,138,52,32,39,239]
    encoded=[]
    for i,x in enumerate(expected):
        left = expected[i-4] if i>=4 else 0
        up = previous[i]
        corner = previous[i-4] if i>=4 else 0
        center=left+up-corner
        predict=sorted([(abs(center-a), n,a) for n,a in enumerate((left,up,corner))])[0][2]
        base=[0,left,up,(left+up)//2,predict][filter_number]
        encoded.append((x-base)%256)
    original=png(b"\x00"+bytes(previous)+b"\x00"+bytes(expected))
    filtered=png(b"\x00"+bytes(previous)+bytes([filter_number])+bytes(encoded))
    assert [(list(row),n) for row,n in bounded_still_rows(filtered)]==[(previous,4),(expected,4)]
    assert pixel_signature(filtered) == pixel_signature(original)


class Fixture:
    def __init__(self):
        self.payload=png((b"\0"+pixel(255)*2)*2)
        self.binary=self.payload+b"\x00"*(-len(self.payload)%4)
        self.model={"asset":{"version":"2.0"},"nodes":[{"name":opaque.ROLE,"mesh":0}],"meshes":[{
                "primitives":[{"attributes":{"POSITION":0},"material":1}]}],
            "materials":[{"name":"Saç","alphaMode":"BLEND"},
                         {"name":opaque.ROLE+".body","doubleSided":True,"alphaMode":"BLEND",
                          "pbrMetallicRoughness":{"baseColorTexture":{"index":0},"baseColorFactor":[1,1,1,1]}}],
            "textures":[{"source":0}],"images":[{"mimeType":"image/png","bufferView":0}],
            "bufferViews":[{"buffer":0,"byteLength":len(self.payload),"byteOffset":0}],
            "buffers":[{"byteLength":len(self.binary)}]}

    def pair(self,new=False,transform=None):
        import copy
        edited=copy.deepcopy(self.model)
        binary=bytearray(self.binary)
        if new:
            edited["materials"][1]["alphaMode"]="OPAQUE"
        if transform:
            transform(edited,binary)
        return opaque._compile(edited,binary)


@pytest.fixture
def case(monkeypatch):
    fx=Fixture()
    monkeypatch.setattr(opaque,"linked_scene",lambda d,b:{"outline":len(d["nodes"]),"bytes":len(b)})
    monkeypatch.setattr(opaque,"opaque_pixel_count",lambda a:4)
    sha=lambda a:hashlib.sha256(a).hexdigest()
    monkeypatch.setattr(opaque,"BEFORE",sha(fx.pair()))
    monkeypatch.setattr(opaque,"AFTER",sha(fx.pair(True)))
    monkeypatch.setattr(opaque,"ATLAS",sha(fx.payload))
    monkeypatch.setattr(opaque,"LENGTH",len(fx.pair()))
    return fx


def test_only_the_face_material_readable_in_output(case):
    after,row=opaque.derive(case.pair())
    assert after==case.pair(True)
    assert row["opak_atlas_pikselleri"]==4 and row["degismeyen_ikili_bayt"]==len(case.binary)
    assert row["donanim_hizi_olculmedi"] and row["uretim_yetkisi"] is False
    assert row["atlas_sha256"]==opaque.ATLAS


@pytest.mark.parametrize("transform",[
    lambda doc,b:doc["materials"][0].update(alphaMode="OPAQUE"),
    lambda doc,b:doc["materials"][1].update(alphaCutoff=.49),
    lambda doc,b:doc["materials"][1].update(doubleSided=False),
    lambda doc,b:doc["materials"][1]["pbrMetallicRoughness"].update(baseColorFactor=[1,1,1,.9]),
    lambda doc,b:doc["meshes"][0]["primitives"][0]["attributes"].update(COLOR_0=1),
    lambda doc,b:doc["meshes"][0]["primitives"].append({"attributes":{"POSITION":0},"material":1}),
    lambda doc,b:doc["nodes"].append(dict(doc["nodes"][0])),
    lambda doc,b:doc["images"][0].update(uri="some-other-image.png"),
    lambda doc,b:doc["textures"][0].update(extensions={}),
    lambda doc,b:doc["bufferViews"][0].update(byteOffset=-1),
    lambda doc,b:doc["bufferViews"][0].update(byteLength=len(b)+1),
    lambda doc,b:doc["materials"][1].update(alphaMode="MASK"),
    lambda doc,b:b.__setitem__(len(b)-1, b[-1]^1),
    lambda doc,b:doc["materials"][1]["pbrMetallicRoughness"].update(baseColorFactor=[1,1,1,True]),
])
def test_never_widen_scope_to_other_properties_or_layers(case,transform):
    with pytest.raises(ValueError):
        opaque.compare_skin_change(case.pair(),case.pair(True,transform))


def test_read_write_requires_a_fixed_original_and_independent_empty_folder(case,tmp_path):
    a=tmp_path/"a";b=tmp_path/"b"
    a.mkdir();b.mkdir();p=a/opaque.FILE
    p.write_bytes(case.pair())
    proof=opaque.save_new(p,b)
    assert proof["sonraki_sha256"]==opaque.AFTER
    assert p.read_bytes()==case.pair() and (b/opaque.FILE).read_bytes()==case.pair(True)
    with pytest.raises(ValueError,match="boş"):
        opaque.save_new(p,b)
    with pytest.raises(ValueError,match="ayrı"):
        opaque.save_new(p,a)
    c=tmp_path/"c";c.mkdir()
    with pytest.raises(ValueError,match="güvenilen|izinli boyutta"):
        opaque.save_new(b/opaque.FILE,c)
    assert not list(c.iterdir())


def test_pinned_input_and_output_cannot_be_substituted(case,monkeypatch):
    with pytest.raises(ValueError,match="güvenilen|izinli boyutta"):
        opaque.derive(case.pair(True))
    monkeypatch.setattr(opaque,"AFTER","a"*64)
    with pytest.raises(ValueError,match="Çıktı denetlenen"):
        opaque.derive(case.pair())
