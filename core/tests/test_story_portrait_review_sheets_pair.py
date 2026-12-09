"""Paired approval, actual-ready calibration contract, and portable proof fences."""
from __future__ import annotations

from dataclasses import replace
from pathlib import Path
import math
import shutil
import sys

import pytest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import story_portrait_review_sheets as single
import story_portrait_review_sheets_pair as pair
from story_portrait_review_sheets_png import HEIGHT, WIDTH, write_rgb
from test_story_portrait_review_sheets import digest, fixture_select, local, rows


def sample_calibration(target=(-.0002,-.019,1.467),scale=.449):
    records=[]
    for identity,_,_,angle in single.VIEWS:
        camera=pair.camera_origin(target,scale,angle)
        _,right=pair.direction(angle)
        depth0=[camera[i]-target[i] for i in range(3)]
        depth=[d/pair.length(depth0) for d in depth0]
        u,v,w=depth
        a,b,c=right
        up=(v*c-w*b,w*a-u*c,u*b-v*a)
        transform=[channel for ix in range(3) for channel in (right[ix],up[ix],depth[ix],camera[ix])]
        lights=[{"konum_um":pair.quantize(pos),"guc_q":round(power*pair.Q),"boyut_um":round(size*pair.Q)}
                for pos,power,size,_ in pair.lights_spec(target,scale,angle,identity=="on-bicim")]
        records.append({"kimlik":identity,"matris_q":pair.quantize([*transform,0.,0.,0.,1.]),"isiklar":lights})
    return {"hedef_um":pair.quantize(target),"olcek_um":round(scale*pair.Q),"kameralar":records}


@pytest.fixture
def editions(local,tmp_path):
    package,source,actor,_=local
    before=fixture_select(local)
    new=tmp_path/"edition-b"
    shutil.copytree(package,new)
    manifest=single.decode((new/"manifest.json").read_bytes())
    original=next(row for row in manifest["characters"] if row["id"]==actor["id"])
    both=original["files"]
    glb=new/both["glb"]["file"]
    # Preserve the selected scene and actor IDs while changing the embedded
    # primitive bytes for the same-sized synthetic placeholder shape.
    glb.write_bytes(glb.read_bytes()[:-1]+b"b")
    both["glb"]["sha256"]=digest(glb)
    (new/"manifest.json").write_bytes(single.encode(manifest))
    after=single.select(new,actor["id"],digest(new/"manifest.json"),source)
    return before,after


def fixture_renderer(arguments,_engine,_profile,_time,_status):
    flag,before,after,actor,first,last,evidence=arguments
    assert flag=="--cift" and Path(before).read_bytes()!=Path(after).read_bytes() and actor=="duru"
    assert Path(evidence).parent==Path(before).parent==Path(after).parent
    for i,folder in enumerate([first,last]):
        for j,(_,name,_,_) in enumerate(single.VIEWS):
            (Path(folder)/name).write_bytes(write_rgb(rows((j*24,47+i*12,52)),WIDTH,HEIGHT))
    alignment=sample_calibration()
    Path(evidence).write_bytes(single.encode({"once":alignment,"sonra":alignment}))


def verify_copy(root:Path, approval:str):
    safe=pair.verify_pair(root,approval)
    assert safe["profil"]==pair.PAIR_PROFILE and safe["karakter"]=="duru"
    assert safe["kadraj"]==sample_calibration()
    for edition,_ in pair.PAIR_VIEWS:
        matching=single.verify_receipt(root/edition,safe[edition]["makbuz_sha256"])
        assert matching["profil"]==single.PROFILE
        assert matching["kaynak"]["bildirim_sha256"]==safe[edition]["bildirim_sha256"]
    return safe


def test_same_story_character_and_different_portable_editions_only(editions):
    first,second=editions
    pair.source_pair(first,second)
    for wrong,text in [(first,"farklı iki"),(replace(second,glb=first.glb),"farklı iki"),
                       (replace(second,actor="baska"),"aynı karakterin"),(replace(second,story="a"*64),"aynı karakterin")]:
        with pytest.raises(ValueError,match=text):
            pair.source_pair(first,wrong)


def test_center_from_full_union_is_symmetric_and_scale_never_shrinks():
    a=((-0.12,-.14,1.31),(.16,.085,1.67))
    b=((-0.17,-.16,1.33),(.19,.12,1.66))
    target,scale=pair.shared_crop([a,b])
    assert (target,scale)==pair.shared_crop([b,a])
    assert target==[10_000,-20_000,1_490_000]
    assert scale>pair.shared_crop([a,a])[1]
    assert all(abs(n)<3_000_000 for n in target)
    with pytest.raises(ValueError,match="sonlu|yerel alan"):
        pair.shared_crop([a,((math.nan,0,1.3),b[1])])
    with pytest.raises(ValueError,match="sınırlı baş"):
        pair.shared_crop([a,((-.8,-.4,1.3),(.8,.4,1.5))])


@pytest.mark.parametrize(("damage","pattern"),[
    (lambda x: x.update(olcek_um=True),"ölçeği"),
    (lambda x: x.update(hedef_um=[0,0,100]),"ölçeği"),
    (lambda x: x["kameralar"].pop(),"açı listesi"),
    (lambda x: x["kameralar"][0].update(kimlik="sag-profil"),"açı ve kamera matrisi"),
    (lambda x: x["kameralar"][0]["matris_q"].__setitem__(3,2100),"Kamera konumu"),
    (lambda x: x["kameralar"][1]["matris_q"].__setitem__(0,400000),"kamera yönü"),
    (lambda x: x["kameralar"][2]["matris_q"].__setitem__(15,12),"açı ve kamera matrisi"),
    (lambda x: x["kameralar"][3]["isiklar"][0].update(guc_q=150),"Ortak inceleme ışıkları"),
    (lambda x: x["kameralar"][4]["isiklar"][1]["konum_um"].__setitem__(0,0),"Ortak inceleme ışıkları"),
    (lambda x: x["kameralar"][5]["isiklar"].pop(),"açı ve kamera matrisi"),
])
def test_bad_measured_frames_fail_before_comparison(damage,pattern):
    alignment=sample_calibration()
    assert pair.inspect_alignment(alignment)==alignment
    damage(alignment)
    with pytest.raises(ValueError,match=pattern):
        pair.inspect_alignment(alignment)


def test_paired_works_and_preserves_old_single_pack_with_exact_pins(editions,tmp_path,monkeypatch):
    first,second=editions
    before={entry:digest(entry) for item in editions for entry in item.paths}
    monkeypatch.setattr(single,"blender_run",fixture_renderer)
    chosen=tmp_path/"joint"
    approval=pair.publish_pair(first,second,chosen,"not-started")
    summary=verify_copy(chosen,approval)
    assert summary["once"]["glb_sha256"]!=summary["sonra"]["glb_sha256"]
    assert summary["once"]["makbuz_sha256"]!=summary["sonra"]["makbuz_sha256"]
    relocated=chosen.rename(tmp_path/"portable")
    assert verify_copy(relocated,approval)==summary
    assert {file:digest(file) for file in before}==before
    with pytest.raises(ValueError,match="tam onay izi"):
        pair.verify_pair(relocated,"b"*64)
    with pytest.raises(ValueError,match="mevcut dosyanın"):
        pair.publish_pair(first,second,relocated,"not-started")


@pytest.mark.parametrize("kind",["different-calibration","source-replaced","no-visible-difference","preflight-fails"])
def test_failed_renders_and_cross_frame_drift_publish_nothing(editions,kind,tmp_path,monkeypatch):
    def altered(arguments,executable,profile,timeout,marker):
        if kind=="preflight-fails":
            raise ValueError("Blender reddetti.")
        fixture_renderer(arguments,executable,profile,timeout,marker)
        if kind=="different-calibration":
            evidence=Path(arguments[-1])
            stable=sample_calibration()
            other=sample_calibration(scale=.453)
            evidence.write_bytes(single.encode({"once":stable,"sonra":other}))
        if kind=="source-replaced":
            file=editions[1].paths[-1]
            file.write_bytes(file.read_bytes()+b" ")
        if kind=="no-visible-difference":
            source,target=map(Path,arguments[4:6])
            for i,(_,filename,_,_) in enumerate(single.VIEWS):
                original=source/filename
                # Output bytes may have different PNG ancillary chunks, but
                # identical decoded RGB is not a visible geometry/material change.
                if i%2:
                    (target/filename).write_bytes(original.read_bytes())
                else:
                    from story_portrait_review_sheets_png import chunk
                    raw=original.read_bytes()
                    (target/filename).write_bytes(raw[:33]+chunk(b"tEXt",b"deger\0ayni")+raw[33:])

    monkeypatch.setattr(single,"blender_run",altered)
    output=tmp_path/"blocked"
    with pytest.raises(ValueError):
        pair.publish_pair(*editions,output,"not-started")
    assert not output.exists()
    assert not list(tmp_path.glob(".aura-portre-cifti-*"))


def test_changed_pixels_not_metadata_or_quantization_noise_are_required():
    base=[bytes((44,66,33))*100,bytes((44,66,33))*100]
    assert not pair.substantial_rgb_change(base,[bytes((44,66,38))*100 for _ in base])
    few=bytearray(base[0])
    few[3:3*72:3]=bytes((100,))*71
    assert not pair.substantial_rgb_change(base,[bytes(few),base[1]])
    few[3*72]=100
    assert pair.substantial_rgb_change(base,[bytes(few),base[1]])


def test_pair_requires_each_exact_member_and_paths(editions,tmp_path,monkeypatch):
    monkeypatch.setattr(single,"blender_run",fixture_renderer)
    original=tmp_path/"original"
    approval=pair.publish_pair(*editions,original,"not-started")
    for mode in ("missing","changed","extra","swap"):
        folder=tmp_path/mode
        shutil.copytree(original,folder)
        if mode=="missing":
            (folder/"once"/"01-on.png").unlink()
        if mode=="changed":
            value=single.decode((folder/pair.PAIR_RECEIPT).read_bytes())
            value["once"]["glb_sha256"]="f"*64
            updated=single.encode(value)
            (folder/pair.PAIR_RECEIPT).write_bytes(updated)
            with pytest.raises(ValueError,match="oyuncu, öykü ve sürümle"):
                pair.verify_pair(folder,single.sha(updated))
            continue
        if mode=="extra":
            (folder/"ek.html").write_bytes(b"unexpected")
        if mode=="swap":
            (folder/"sonra").rename(folder/"wrong")
            (folder/"once").rename(folder/"sonra")
            (folder/"wrong").rename(folder/"once")
        with pytest.raises(ValueError):
            pair.verify_pair(folder,approval)
