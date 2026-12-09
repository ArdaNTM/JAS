"""Projection raster, prior evidence binding and real-image verifiability fences."""
from __future__ import annotations

from pathlib import Path
import shutil
import sys

import pytest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import story_portrait_review_sheets as single
import story_portrait_review_sheets_pair as pair
import story_portrait_review_sheets_silhouette as silhouette
import story_portrait_review_sheets_silhouette_mask as geometry
from story_portrait_review_sheets_png import HEIGHT, WIDTH, read_rgb, write_rgb
from test_story_portrait_review_sheets_pair import editions, local, sample_calibration


def rect(left,top,right,bottom):
    overlay=bytearray(geometry.PIXELS)
    for y in range(top,bottom):
        overlay[y*WIDTH+left:y*WIDTH+right]=bytes((1,))*(right-left)
    return bytes(overlay)


def p(x,y):
    return int(x*geometry.SUBPIXEL),int(y*geometry.SUBPIXEL)


def test_triangles_form_closed_mask_at_pixel_centres_with_inverted_winding():
    a,b,c,d=p(20,25),p(40,25),p(40,45),p(20,45)
    raster=geometry.Coverage()
    raster.add(a,b,c)
    raster.add(a,d,c)  # reversed winding
    raster.add(a,a,b)  # no area, no effect
    expected=rect(20,25,40,45)
    assert raster.data==expected
    assert sum(raster.data)==400 and raster.triangles==3
    assert raster.candidates==800
    assert geometry.fixed_point((.5,.75,.9))==p(160,80)
    for sample in ((1.2,.7,.5),(float("nan"),.7,.5),(.1,.7,.01),(.5,.4,9.)):
        with pytest.raises(ValueError,match="kamera alanının dışında"):
            geometry.fixed_point(sample)


def test_opposite_diagonal_and_fractional_raster_do_not_introduce_seams():
    for quad in [(p(3,14),p(17,14),p(17,40),p(3,40)),
                 (p(12.125,7.625),p(17.7,7.625),p(17.7,14.875),p(12.125,14.875))]:
        a,b,c,d=quad
        left,right=geometry.Coverage(),geometry.Coverage()
        for u,v,w in ((a,b,c),(a,c,d)):
            left.add(u,v,w)
        for u,v,w in ((a,b,d),(b,c,d)):
            right.add(u,v,w)
        assert left.data==right.data and any(left.data)


def test_strict_triangle_and_raster_work_limits(monkeypatch):
    raster=geometry.Coverage()
    monkeypatch.setattr(geometry,"MAX_TRIANGLES",2)
    raster.add(p(5,5),p(7,8),p(8,5))
    raster.add(p(5,5),p(7,8),p(8,5))
    with pytest.raises(ValueError,match="üçgen sayısı"):
        raster.add(p(5,5),p(7,8),p(8,5))
    monkeypatch.setattr(geometry,"MAX_CANDIDATES",1000)
    with pytest.raises(ValueError,match="hesaplama sınırını"):
        geometry.Coverage().add(p(1,1),p(319,2),p(6,310))


def test_pixel_counts_are_exact_two_masks_not_a_color_heuristic():
    before,after=rect(10,10,30,30),rect(11,10,31,30)
    encoded=geometry.mask_pairs(before,after)
    assert geometry.coverage_record(encoded)=={"ortak":380,"eklenen":20,"cikarilan":20,
                                               "once_kutu":[10,10,29,29],"sonra_kutu":[11,10,30,29]}
    pixels=read_rgb(geometry.overlay_png(encoded),WIDTH,HEIGHT)
    flags=geometry.decode_overlay(pixels)
    assert flags==encoded
    assert pixels[10][10*3:11*3]==bytes(geometry.FIELDS[1])
    assert pixels[10][30*3:31*3]==bytes(geometry.FIELDS[2])
    assert pixels[10][12*3:13*3]==bytes(geometry.FIELDS[3])
    assert pixels[0][:3]==bytes(geometry.FIELDS[0])
    pixels[0]=bytes((1,2,3))+pixels[0][3:]
    with pytest.raises(ValueError,match="işaretler doğrulanamadı"):
        geometry.decode_overlay(pixels)


def test_mask_rejects_empty_or_unknown_range_and_requires_face_in_head_per_edition():
    shape=rect(40,40,90,90)
    face=rect(41,42,80,85)
    assert geometry.union_fits(shape,face)
    assert not geometry.union_fits(shape,rect(39,42,80,85))
    for raw in (bytes(len(shape)),shape[:-1],bytes((8,))+shape[1:]):
        with pytest.raises(ValueError,match="maskesi boş"):
            geometry.binary(raw)
    same=geometry.mask_pairs(shape,shape)
    assert geometry.coverage_record(same)["eklenen"]==geometry.coverage_record(same)["cikarilan"]==0


def fake_proof(tmp_path,editions,monkeypatch):
    source=tmp_path/"approved-view"
    source.mkdir()
    raw=b'{"true":"owned fixture of already verified native pair"}\n'
    (source/pair.PAIR_RECEIPT).write_bytes(raw)
    approved=single.sha(raw)
    chosen={"surum":1,"profil":pair.PAIR_PROFILE,"karakter":editions[0].actor,"oyku_sha256":editions[0].story,
            "kadraj":sample_calibration()}
    for (name,_),item in zip(pair.PAIR_VIEWS,editions,strict=True):
        folder=source/name
        folder.mkdir()
        for filename in (single.RECEIPT,single.INDEX,single.SHEET,*(row[1] for row in single.VIEWS)):
            (folder/filename).write_bytes(f"Owned test input {name}:{filename}".encode())
        chosen[name]={
            "makbuz_sha256":single.sha((folder/single.RECEIPT).read_bytes()),
            "bildirim_sha256":item.manifest,
            "glb_sha256":item.glb,
        }
    def verify_pair(path,digest):
        assert path==source
        if digest!=approved:
            raise ValueError("Portre çiftinin tam onay izi eşleşmiyor.")
        return chosen
    monkeypatch.setattr(pair,"verify_pair",verify_pair)
    return source,approved,chosen


def fixture_renderer(args,engine,profile,timeout,marker):
    flag,a,b,actor,camera,target=args
    assert flag=="--siluet" and actor=="duru" and engine=="not-started"
    assert marker==b"AURA_PORTRE_SILUET_OK" and timeout==150
    assert Path(a).read_bytes()!=Path(b).read_bytes()
    assert Path(a).parent==Path(b).parent==Path(camera).parent==Path(target).parent==profile.parent
    assert single.decode(Path(camera).read_bytes())==sample_calibration()
    for edition,shift in (("once",0),("sonra",1)):
        for i in range(1,7):
            angle=1 if i==6 else i
            shape=rect(14+shift+angle,10,48+angle,44)
            face=rect(18+shift+angle,14,39+angle,41)
            for region,data in zip(geometry.REGIONS,(shape,face),strict=True):
                (Path(target)/f"{edition}-{i:02}-{region}.maske").write_bytes(data)


@pytest.fixture
def artifact(editions,tmp_path,monkeypatch):
    source,approved,value=fake_proof(tmp_path,editions,monkeypatch)
    before,after=editions
    expected=silhouette.proof_inventory(source)
    monkeypatch.setattr(single,"blender_run",fixture_renderer)
    out=tmp_path/"projected"
    digest=silhouette.publish(source,approved,before.paths[0].parent,after.paths[0].parent,
                              before.paths[1],out,"not-started")
    assert silhouette.proof_inventory(source)==expected
    return out,digest,source,approved,value


def test_fixed_report_reconstructs_masks_in_relocated_review_and_uses_same_roles(artifact,tmp_path):
    out,digest,source,approved,selected=artifact
    moved=out.rename(tmp_path/"moved")
    result=silhouette.verify(moved,digest,source,approved)
    assert result["karakter"]==selected["karakter"] and result["profil"]==silhouette.PROFILE
    assert result["once_glb_sha256"]==selected["once"]["glb_sha256"]
    assert result["sonra_glb_sha256"]==selected["sonra"]["glb_sha256"]
    assert len(result["gorunumler"])==6 and len(list(moved.iterdir()))==14
    first,last=result["gorunumler"][0],result["gorunumler"][-1]
    assert first["bas"]["cikarilan"]==34 and first["bas"]["eklenen"]==0
    assert first["bas"]["ortak"]==33*34
    assert first["bas"]["once_kutu"]==[15,10,48,43]
    assert first["bas"]["sonra_kutu"]==[16,10,48,43]
    assert first["bas"]["sha256"]==last["bas"]["sha256"]
    assert "saçın arkasında" in (moved/silhouette.INDEX).read_text()
    with pytest.raises(ValueError,match="tam ize"):
        silhouette.verify(moved,"0"*64,source,approved)
    with pytest.raises(ValueError,match="tam onay izi"):
        silhouette.verify(moved,digest,source,"0"*64)


def repin(folder,mutate):
    file=folder/silhouette.RECEIPT
    contents=single.decode(file.read_bytes())
    mutate(contents)
    file.write_bytes(single.encode(contents))
    return single.sha(file.read_bytes())


@pytest.mark.parametrize(("damage","pattern"),[
    (lambda x: x.update(cift_sha256="b"*64),"aynı onaylı ortak"),
    (lambda x: x.update(sonra_glb_sha256="c"*64),"aynı onaylı ortak"),
    (lambda x: x.update(surum=True),"aynı onaylı ortak"),
    (lambda x: x["gorunumler"].reverse(),"sırası onayla"),
    (lambda x: x["gorunumler"][0]["yuz"].update(cikarilan=200),"Siluet sayıları"),
    (lambda x: x["gorunumler"][0]["bas"].update(once_kutu=[0,0,319,319]),"Siluet sayıları"),
    (lambda x: x["gorunumler"][0]["bas"].update(dosya="../o.png"),"sabit dosya adı"),
    (lambda x: x["gorunumler"][0]["bas"].update(sha256="c"*64),"Siluet sayıları"),
])
def test_edited_json_cannot_be_substituted_even_if_rehashed(artifact,damage,pattern):
    folder,_,source,approved,_=artifact
    with pytest.raises(ValueError,match=pattern):
        silhouette.verify(folder,repin(folder,damage),source,approved)


def test_valid_overlay_with_changed_light_or_noncontained_face_is_rejected(artifact):
    folder,_,source,approved,_=artifact
    for target,ordinal,layer,error in [
        ("03-yuz.png",2,"yuz","baş izdüşümünü aşıyor"),
        ("06-bas.png",5,"bas","aynı geometrik silueti"),
    ]:
        path=folder/target
        prior=path.read_bytes()
        original=(folder/silhouette.RECEIPT).read_bytes()
        if ordinal==5:
            mask=geometry.mask_pairs(rect(14,9,65,58),rect(14,9,65,58))
        else:
            mask=geometry.mask_pairs(rect(5,5,12,16),rect(5,5,12,16))
        raw=geometry.overlay_png(mask)
        path.write_bytes(raw)
        def change(report):
            report["gorunumler"][ordinal][layer].update(geometry.coverage_record(mask),bayt=len(raw),sha256=single.sha(raw))
        moved=repin(folder,change)
        with pytest.raises(ValueError,match=error):
            silhouette.verify(folder,moved,source,approved)
        path.write_bytes(prior)
        (folder/silhouette.RECEIPT).write_bytes(original)


def test_foreign_pigment_disguised_as_rgba_is_refused_even_when_png_is_valid(artifact):
    folder,_,source,approved,_=artifact
    path=folder/"01-bas.png"
    pixels=read_rgb(path.read_bytes(),WIDTH,HEIGHT)
    pixels[0]=bytes((255,17,26))+pixels[0][3:]
    raw=write_rgb(pixels,WIDTH,HEIGHT)
    path.write_bytes(raw)
    def replace(report):
        report["gorunumler"][0]["bas"].update(bayt=len(raw),sha256=single.sha(raw))
    with pytest.raises(ValueError,match="işaretler doğrulanamadı"):
        silhouette.verify(folder,repin(folder,replace),source,approved)


def test_publish_refuses_swapped_sources_edit_during_proof_or_pair_directory(editions,tmp_path,monkeypatch):
    root,approved,_=fake_proof(tmp_path,editions,monkeypatch)
    before,after=editions
    output=tmp_path/"blocked"
    with pytest.raises(ValueError,match="onayı dosyanın"):
        silhouette.publish(root,approved,after.paths[0].parent,before.paths[0].parent,before.paths[1],output,"none")
    with pytest.raises(ValueError,match="çift klasörünün dışında"):
        silhouette.publish(root,approved,before.paths[0].parent,after.paths[0].parent,before.paths[1],root/"extra","none")
    def altered(*args):
        fixture_renderer(*args)
        (root/"once"/single.SHEET).write_bytes(b"edited")
    monkeypatch.setattr(single,"blender_run",altered)
    with pytest.raises(ValueError,match="kaynak dosyaları değişti"):
        silhouette.publish(root,approved,before.paths[0].parent,after.paths[0].parent,before.paths[1],output,"not-started")
    assert not output.exists()
    assert not list(tmp_path.glob(".aura-portre-silueti-*"))
