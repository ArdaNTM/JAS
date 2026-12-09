"""Exact selected-source, closed portable image and stable delivery tests."""
from __future__ import annotations

from pathlib import Path
import shutil
import struct
import sys
import zlib

import pytest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import story_portrait_review_sheets as review
from story_portrait_review_sheets_png import (
    HEIGHT, WIDTH, MAX_PNG, SHEET_HEIGHT, SHEET_WIDTH, SIGNATURE, assemble, chunk, read_rgb, write_rgb,
)

FIXTURES=Path(__file__).with_name("fixtures")


def naked_glb(actor,room,change=lambda _:None):
    model={
        "asset":{"version":"2.0"},"buffers":[{"byteLength":12}],
        "accessors":[{"count":1,"bufferView":0}],"bufferViews":[{"buffer":0,"byteLength":12}],
        "animations":[{}],"materials":[{}],"meshes":[{}],"skins":[{}],"scenes":[{"nodes":[0]}],
        "nodes":[{"children":[1],"extras":{"aura_role":"character-rig","aura_story_id":actor,
                                       "aura_location_id":room}},
                 {"skin":0,"mesh":0,"extras":{"aura_portrait_part":"face"}}],
    }
    change(model)
    raw=review.encode(model)
    raw+=b" "*((-len(raw))%4)
    return (struct.pack("<4sII",b"glTF",2,28+len(raw)+12)+struct.pack("<I4s",len(raw),b"JSON")+raw+
            struct.pack("<I4s",12,b"BIN\0")+bytes(12))


@pytest.fixture
def local(tmp_path):
    package=tmp_path/"package"
    package.mkdir()
    original=(FIXTURES/"son-seferin-isigi.json").read_bytes()
    source=tmp_path/"approved.json"
    source.write_bytes(original)
    data=review.parse_story(original)
    actor=data["characters"][0]
    for location in data["locations"]:
        location["cast_ids"]=[row["id"] for row in data["characters"] if row["location"]==location["id"]]
    actor["files"]={}
    for extension,raw in (("blend",b"BLENDER fake test file, never parsed"),
                          ("glb",naked_glb(actor["id"],actor["location"]))):
        name=f"karakter-{actor['id']}.{extension}"
        (package/name).write_bytes(raw)
        actor["files"][extension]={"file":name,"bytes":len(raw),"sha256":review.sha(raw)}
    manifest=package/"manifest.json"
    document={**data,"brief_sha256":review.sha(original),"mode":"parametric-game-blockout","external_upload":False}
    manifest.write_bytes(review.encode(document))
    return package,source,actor,document


def digest(path:Path):
    return review.sha(path.read_bytes())


def fixture_select(local):
    package,source,actor,_=local
    return review.select(package,actor["id"],digest(package/"manifest.json"),source)


def test_checks_whole_story_source_and_both_chosen_actor_signatures(local):
    package,source,actor,_=local
    selected=fixture_select(local)
    assert selected.actor==actor["id"]
    assert selected.provenance=={
        "bildirim_sha256":digest(package/"manifest.json"),"oyku_sha256":digest(source),"karakter":actor["id"],
        "blend_sha256":actor["files"]["blend"]["sha256"],"glb_sha256":actor["files"]["glb"]["sha256"]}
    source.write_bytes(source.read_bytes()+b" ")
    with pytest.raises(ValueError,match="özgün kaynak izi"):
        fixture_select(local)


def test_refuses_unapproved_manifest_and_actor_before_render(local):
    package,source,actor,_=local
    with pytest.raises(ValueError,match="bildirimi onayı"):
        review.select(package,actor["id"],"0"*64,source)
    with pytest.raises(ValueError,match="karakter kimliğini"):
        review.select(package,"../elsewhere",digest(package/"manifest.json"),source)
    with pytest.raises(ValueError,match="karakter bulunamadı"):
        review.select(package,"olmayan",digest(package/"manifest.json"),source)


@pytest.mark.parametrize("kind",["blend","glb"])
def test_any_of_selected_blobs_must_remain_exact(local,kind):
    package,_,actor,_=local
    file=package/actor["files"][kind]["file"]
    raw=file.read_bytes()
    file.write_bytes(raw[:-1]+bytes([raw[-1]^127]))
    with pytest.raises(ValueError,match="Blender veya GLB içeriği"):
        fixture_select(local)


def test_file_name_never_controls_which_path_is_opened(local):
    package,source,actor,document=local
    actor["files"]["blend"]["file"]="../approved.json"
    (package/"manifest.json").write_bytes(review.encode(document))
    with pytest.raises(ValueError,match="dosya kaydı"):
        review.select(package,actor["id"],digest(package/"manifest.json"),source)


def test_nonregular_selected_source_rejected(local,tmp_path):
    package,_,actor,_=local
    selected_file=package/actor["files"]["blend"]["file"]
    other=tmp_path/"other.blend"
    selected_file.rename(other)
    selected_file.symlink_to(other)
    with pytest.raises(ValueError,match="normal"):
        fixture_select(local)


@pytest.mark.parametrize(("alter","message"),[
    (lambda x:x["buffers"][0].update(uri="outside.bin"),"ikili veriyi"),
    (lambda x:x["nodes"][1]["extras"].update(script="x.py"),"harici kaynak"),
    (lambda x:x["nodes"][0]["extras"].update(aura_story_id="baska"),"seçilen oyuncu"),
    (lambda x:x["nodes"][0]["extras"].update(aura_location_id="yanlis"),"onaylı mekân"),
    (lambda x:x["nodes"][1].update(skin=4),"iskelete bağlı yüz"),
    (lambda x:x["nodes"][1].update(children=[0]),"döngü"),
    (lambda x:x["nodes"][0].update(children=[1,1]),"üst nesneye"),
    (lambda x:x["accessors"][0].update(count=120_001),"hareket bütçesi"),
    (lambda x:x["bufferViews"][0].update(byteOffset=1,byteLength=12),"ikili kaynağını aşıyor"),
    (lambda x:x["bufferViews"][0].update(buffer=1),"tek yerel ikili kayna"),
    (lambda x:x["accessors"][0].update(bufferView=7),"geçersiz bir yerel bölüm"),
    (lambda x:x["accessors"][0].update(byteOffset=-1),"geçersiz bir yerel bölüm"),
    (lambda x:x["accessors"][0].update(sparse={"count":2,"indices":{},"values":{}}),"ana ağdan büyük"),
    (lambda x:x["accessors"][0].update(sparse={"count":1,"indices":{"bufferView":6},"values":{}}),"kendi GLB"),
])
def test_preflight_has_no_external_or_unbounded_portable_inputs(alter,message):
    with pytest.raises(ValueError,match=message):
        review.inspect_portable(naked_glb("duru","avlu",alter),"duru","avlu")


def rows(color,width=WIDTH,height=HEIGHT):
    return [bytes(color)*width for _ in range(height)]


def fake_renderer(portable,actor,output,_executable,profile):
    assert portable.parent==output.parent==profile.parent
    assert actor.isascii() and portable.read_bytes().startswith(b"glTF")
    for number,(_,name,_,_) in enumerate(review.VIEWS):
        (output/name).write_bytes(write_rgb(rows((number*24,47,52)),WIDTH,HEIGHT))


def test_publish_preserves_inputs_and_reopens_portable_delivery(local,tmp_path,monkeypatch):
    picked=fixture_select(local)
    fingerprint=[digest(path) for path in picked.paths]
    monkeypatch.setattr(review,"render_review",fake_renderer)
    out=tmp_path/"review"
    approved=review.publish(picked,out,"not-used")
    assert [digest(path) for path in picked.paths]==fingerprint
    assert len(list(out.iterdir()))==9
    first=review.verify_receipt(out,approved)
    assert first["kaynak"]==picked.provenance
    assert first["kareler"][0]["kimlik"]=="on"
    assert first["kareler"][-1]["kimlik"]=="on-bicim"
    assert first["levha"]["genislik"]==SHEET_WIDTH and first["levha"]["yukseklik"]==SHEET_HEIGHT
    actual=out.rename(tmp_path/"moved")
    assert review.verify_receipt(actual,approved)==first
    with pytest.raises(ValueError,match="kaydedilen tam iz"):
        review.verify_receipt(actual,"0"*64)
    with pytest.raises(ValueError,match="mevcut dosyanın"):
        review.publish(picked,actual,"not-used")


def test_silent_artifact_or_input_changes_do_not_publish(local,tmp_path,monkeypatch):
    picked=fixture_select(local)
    def interrupted(*args):
        fake_renderer(*args)
        picked.paths[1].write_bytes(b"changed")
    monkeypatch.setattr(review,"render_review",interrupted)
    out=tmp_path/"never"
    with pytest.raises(ValueError,match="çalışma sırasında değişti"):
        review.publish(picked,out,"not-used")
    assert not out.exists()
    assert not list(tmp_path.glob(".aura-portre-inceleme-*"))


def test_output_aborts_inside_source_and_during_failed_render(local,tmp_path,monkeypatch):
    picked=fixture_select(local)
    monkeypatch.setattr(review,"render_review",lambda *a: None)
    with pytest.raises(ValueError,match="dışında"):
        review.publish(picked,picked.paths[0].parent/"sub","not-used")
    out=tmp_path/"never"
    with pytest.raises(ValueError,match="sabit portre karesinden"):
        review.publish(picked,out,"not-used")
    assert not out.exists()


def test_verification_fails_renamed_extra_symlink_and_same_size_change(local,tmp_path,monkeypatch):
    monkeypatch.setattr(review,"render_review",fake_renderer)
    approved=review.publish(fixture_select(local),tmp_path/"reference","not-used")
    for case in range(4):
        out=tmp_path/f"alternative-{case}"
        shutil.copytree(tmp_path/"reference",out)
        index=out/review.INDEX
        if case==0:
            (out/"unrelated.json").write_bytes(b"{}")
        if case==1:
            (out/"01-on.png").rename(out/"other.png")
        if case==2:
            index.unlink()
            index.symlink_to(tmp_path/"reference"/review.INDEX)
        if case==3:
            raw=index.read_bytes()
            index.write_bytes(raw.replace(b"yerel",b"uzaga",1))
        with pytest.raises(ValueError):
            review.verify_receipt(out,approved)


def test_closed_png_and_exact_tile_coordinate():
    color_tiles=[rows((i*37,62,81)) for i in range(6)]
    sheet=read_rgb(assemble(color_tiles),SHEET_WIDTH,SHEET_HEIGHT)
    for i,photo in enumerate(color_tiles):
        x,y=12+i%3*(WIDTH+12),12+i//3*(HEIGHT+12)
        assert sheet[y][3*x:3*(x+WIDTH)]==photo[0]
        assert sheet[y+HEIGHT-1][3*x:3*(x+WIDTH)]==photo[-1]
    frame=write_rgb(rows((42,33,24),5,7),5,7)
    assert read_rgb(frame,5,7)==rows((42,33,24),5,7)
    for malformed in (b"",frame[:-1],frame[:-1]+b"0",frame+b"junk",bytes(MAX_PNG+1)):
        with pytest.raises(ValueError):
            read_rgb(malformed,5,7)
    with pytest.raises(ValueError):
        read_rgb(frame,5,8)


def test_png_metadata_not_allowed_to_over_expand():
    buf=bytes(1_000_000)
    head=struct.pack(">IIBBBBB",2,2,8,2,0,0,0)
    data=SIGNATURE+chunk(b"IHDR",head)+chunk(b"IDAT",zlib.compress(buf))+chunk(b"IEND",b"")
    with pytest.raises(ValueError,match="çözülmüş boyutu"):
        read_rgb(data,2,2)
    header=struct.pack(">IIBBBBB",1,1,8,6,0,0,0)
    rgba=SIGNATURE+chunk(b"IHDR",header)+chunk(b"IDAT",zlib.compress(b"\x00\x33\x22\x11\x00"))+chunk(b"IEND",b"")
    with pytest.raises(ValueError,match="saydamlık"):
        read_rgb(rgba,1,1)


def test_html_escapes_selected_label_and_uses_only_known_relative_images():
    html=review.render_index('<script>alert("e")</script>').decode()
    assert "<script>" not in html and "&lt;script&gt;" in html and "https://" not in html
    assert 'Content-Security-Policy' in html and 'lang="tr"' in html
    assert all(f'src="{name}"' in html for _,name,_,_ in review.VIEWS)
