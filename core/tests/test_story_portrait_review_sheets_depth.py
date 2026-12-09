"""Face-ray precision, independent report verification and approval fences."""
from pathlib import Path
import math

import struct
import sys

import pytest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import story_portrait_review_sheets as single
import story_portrait_review_sheets_depth as review
import story_portrait_review_sheets_depth_map as depth
import story_portrait_review_sheets_silhouette_mask as silhouette
from story_portrait_review_sheets_png import HEIGHT, WIDTH, read_rgb, write_rgb
from test_story_portrait_review_sheets_silhouette import editions, fake_proof, local, p


def point(x,y,z):
    return (*p(x,y),z)


def rectangle(raster,a,b,c,d):
    for x,y,z in ((a,b,c),(a,d,c)):  # second triangle has opposite winding
        raster.add(x,y,z)


def test_depth_is_nearest_real_intersection_independent_of_draw_order():
    depths=(8000,4000,6532)
    from_front=depth.NearestFace()
    from_back=depth.NearestFace()
    footprint=((9,11),(61,11),(61,40),(9,40))
    for value in depths:
        rectangle(from_front,*(point(x,y,value) for x,y in footprint))
    for value in reversed(depths):
        rectangle(from_back,*(point(x,y,value) for x,y in footprint))
    assert from_front.depth==from_back.depth
    assert from_front.depth[11*WIDTH+9]==4000
    assert from_front.depth[11*WIDTH+8]==0
    assert from_front.depth[40*WIDTH+9]==0
    assert sum(value>0 for value in from_front.depth)==52*29
    assert from_front.triangles==from_back.triangles==6


def test_tilted_orthographic_triangle_interpolates_real_linear_depth_to_pixel_centres():
    raster=depth.NearestFace()
    # Analytic plane z(x,y) = 3000 + 2*x + 7*y, zeroed at 20,30.
    plane=lambda x,y: 3000+2*(x-20)+7*(y-30)
    coords=((20,30),(45,30),(45,55),(20,55))
    rectangle(raster,*(point(x,y,plane(x,y)) for x,y in coords))
    for x,y in ((20,30),(30,40),(41,47),(44,54),(35,52)):
        expected=math.floor(plane(x+.5,y+.5)+.5)
        assert raster.depth[y*WIDTH+x]==expected
    assert raster.depth[55*WIDTH+21]==raster.depth[33*WIDTH+46]==0
    assert depth.sample((.5,.75,.90001))==point(160,80,9000)


def test_geometric_coverage_parity_with_prior_silhouette_raster_and_budget(monkeypatch):
    geometry=silhouette.Coverage()
    measured=depth.NearestFace()
    triangles=[((1.,1.),(314.5,2.),(7.,276.)),((37.25,8.),(284.,275.),(16.,259.))]
    for triangle in triangles:
        geometry.add(*(p(*xy) for xy in triangle))
        measured.add(*(point(*xy,1100) for xy in triangle))
    assert bytearray(bool(v) for v in measured.depth)==geometry.data
    monkeypatch.setattr(depth,"MAX_TRIANGLES",2)
    with pytest.raises(ValueError,match="üçgeni sayısı"):
        measured.add(point(1,1,1),point(5,2,1),point(3,6,1))
    monkeypatch.setattr(depth,"MAX_CANDIDATES",500)
    with pytest.raises(ValueError,match="hesaplama sınırını"):
        depth.NearestFace().add(point(1,1,1),point(319,2,1),point(6,310,1))
    with pytest.raises(ValueError,match="yerel kamera sınırının"):
        depth.NearestFace().add(point(1,1,500),point(12,3,90000),point(4,8,-2))
    for value in ((1.2,.7,.5),(float("nan"),.7,.5),(.1,.7,.01),(.5,.4,9.)):
        with pytest.raises(ValueError,match="kamera alanının dışında"):
            depth.sample(value)


def test_signed_quantization_categories_peak_median_and_overlay_exactness():
    values=[depth.NEITHER]*depth.PIXELS
    cohort=[-51]*150+[-2]*120+[0]*70+[2]*40+[8]*200+[31]*80
    content=[depth.ONLY_BEFORE]*3+[depth.ONLY_AFTER]*7+cohort
    values[:len(content)]=content
    stats=depth.statistics(values)
    assert stats=={"ortak":660,"sabit":230,"yaklasan":280,"uzaklasan":150,
                   "yalniz_once":3,"yalniz_sonra":7,"ortanca_q":0,"en_yakin_q":31,"en_uzak_q":51}
    assert depth.decode_map(depth.encode_map(values))==tuple(values)
    assert len(depth.encode_map(values))==204800
    assert depth.encode_map(values)[:2]==struct.pack("<h",depth.ONLY_BEFORE)
    rows=read_rgb(depth.overlay(values),WIDTH,HEIGHT)
    assert rows==depth.overlay_rows(values)
    for i,expected in [(0,"yalniz_once"),(3,"yalniz_sonra"),(10,"uzaklasan3"),(170,"sabit"),(410,"yaklasan1"),
                       (620,"yaklasan3"),(1100,"bos")]:
        y,x=divmod(i,WIDTH)
        assert rows[y][x*3:x*3+3]==bytes(depth.PALETTE[expected])


def test_depth_sign_voxel_markers_immutable_and_invalid_range():
    before=[0]*depth.PIXELS
    after=before.copy()
    before[:605]=[500]*605
    after[3:610]=[490]*607
    before[604]=427
    measure=depth.delta(depth.decode_rays(depth.ray_bytes(before)),depth.decode_rays(depth.ray_bytes(after)))
    assert measure[:3]==[depth.ONLY_BEFORE]*3
    assert measure[3:604]==[10]*601 and measure[604]==-63
    assert measure[605:610]==[depth.ONLY_AFTER]*5 and measure[611]==depth.NEITHER
    with pytest.raises(ValueError,match="bayt sayısı"):
        depth.decode_rays(b"x")
    with pytest.raises(ValueError,match="320"):
        depth.decode_map(b"x")
    with pytest.raises(ValueError,match="yeterli ortak"):
        depth.statistics([depth.NEITHER]*depth.PIXELS)
    for value in (3201,-3201,True,False,-32766):
        measure[4]=value
        with pytest.raises(ValueError,match="özel değer"):
            depth.statistics(measure)
    with pytest.raises(ValueError,match="farkı sınırını"):
        depth.delta([1]*depth.PIXELS,[4000]*depth.PIXELS)


def fake_native(args,executable,profile,timeout,marker):
    flag,a,b,actor,camera,target=args
    assert flag=="--derinlik" and actor=="duru" and executable=="not-started"
    assert marker==b"AURA_PORTRE_DERINLIK_OK" and timeout==150
    assert Path(a).read_bytes()!=Path(b).read_bytes()
    assert Path(a).parent==Path(b).parent==Path(camera).parent==Path(target).parent==profile.parent
    for side in ("once","sonra"):
        for i in range(1,7):
            angle=1 if i==6 else i
            samples=[0]*depth.PIXELS
            for y in range(10,42):
                base=y*WIDTH
                for x in range(15,57):
                    samples[base+x]=2500+angle+((x//9) if side=="once" else 0)
            (Path(target)/f"{side}-{i:02}.ray").write_bytes(depth.ray_bytes(samples))


@pytest.fixture
def artifact(editions,tmp_path,monkeypatch):
    package,approved,calibration=fake_proof(tmp_path,editions,monkeypatch)
    left,right=editions
    expected=review.proof_inventory(package)
    monkeypatch.setattr(single,"blender_run",fake_native)
    out=tmp_path/"approved-depth"
    result=review.publish(package,approved,left.paths[0].parent,right.paths[0].parent,left.paths[1],out,"not-started")
    assert review.proof_inventory(package)==expected
    return out,result,package,approved,calibration


def repin(folder,update):
    file=folder/review.RECEIPT
    value=single.decode(file.read_bytes())
    update(value)
    content=single.encode(value)
    file.write_bytes(content)
    return single.sha(content)


def test_verified_report_survives_relocation_and_rereads_every_png(artifact,tmp_path):
    out,digest,source,approved,calibration=artifact
    moved=out.rename(tmp_path/"moved")
    result=review.verify(moved,digest,source,approved)
    assert result["karakter"]==calibration["karakter"] and result["profil"]==review.PROFILE
    assert result["once_glb_sha256"]==calibration["once"]["glb_sha256"]
    assert result["sonra_glb_sha256"]==calibration["sonra"]["glb_sha256"]
    assert len(result["gorunumler"])==6 and len(list(moved.iterdir()))==14
    front,form=result["gorunumler"][0],result["gorunumler"][-1]
    assert front["veri"]["sha256"]==form["veri"]["sha256"] and front["goruntu"]["sha256"]==form["goruntu"]["sha256"]
    assert (front["ortak"],front["sabit"],front["yaklasan"],front["uzaklasan"],
            front["ortanca_q"],front["en_yakin_q"],front["en_uzak_q"])==(42*32,12*32,30*32,0,3,6,0)
    assert "0,3 mm" in (moved/review.INDEX).read_text()
    with pytest.raises(ValueError,match="tam ize"):
        review.verify(moved,"0"*64,source,approved)
    with pytest.raises(ValueError,match="tam onay izi"):
        review.verify(moved,digest,source,"0"*64)


@pytest.mark.parametrize(("damage","pattern"),[
    (lambda value: value.update(cift_sha256="b"*64),"aynı onaylı ortak"),
    (lambda value: value.update(once_glb_sha256="c"*64),"aynı onaylı ortak"),
    (lambda value: value.update(esik_q=True),"aynı onaylı ortak"),
    (lambda value: value.update(birim="1m"),"aynı onaylı ortak"),
    (lambda value: value["gorunumler"].reverse(),"açıları onaylı sırada değil"),
    (lambda value: value["gorunumler"][0].update(yaklasan=222),"sayılardaki|sayıları"),
    (lambda value: value["gorunumler"][0].update(ortanca_q=-30),"sayıları"),
    (lambda value: value["gorunumler"][0]["veri"].update(dosya="../o.i16"),"adı onaylı"),
    (lambda value: value["gorunumler"][0]["goruntu"].update(sha256="c"*64),"tam izi değişmiş"),
])
def test_report_and_maps_cannot_shallow_forge(artifact,damage,pattern):
    folder,_,source,approved,_=artifact
    with pytest.raises(ValueError,match=pattern):
        review.verify(folder,repin(folder,damage),source,approved)


def test_valid_png_detects_recolored_surface_even_with_new_digest(artifact):
    folder,_,source,approved,_=artifact
    frame=folder/"01-derinlik.png"
    pixels=read_rgb(frame.read_bytes(),WIDTH,HEIGHT)
    pixels[0]=bytes(depth.PALETTE["yaklasan3"])+pixels[0][3:]
    raw=write_rgb(pixels,WIDTH,HEIGHT)
    frame.write_bytes(raw)
    updated=repin(folder,lambda x: x["gorunumler"][0]["goruntu"].update(bayt=len(raw),sha256=single.sha(raw)))
    with pytest.raises(ValueError,match="görüntüsü aynı ölçü tablosundan"):
        review.verify(folder,updated,source,approved)


def test_binary_map_hash_exact_and_first_repeat_must_remain_identical(artifact):
    folder,_,source,approved,_=artifact
    mapped=folder/"06-derinlik.i16"
    picture=folder/"06-derinlik.png"
    values=list(depth.decode_map(mapped.read_bytes()))
    values[11*WIDTH+26]=-24
    data=depth.encode_map(values)
    image=depth.overlay(values)
    mapped.write_bytes(data)
    picture.write_bytes(image)
    def replace(report):
        target=report["gorunumler"][-1]
        target.update(depth.statistics(values))
        target["veri"]=review.record(mapped.name,data)
        target["goruntu"]=review.record(picture.name,image)
    checksum=repin(folder,replace)
    with pytest.raises(ValueError,match="farklı ışık derinlik"):
        review.verify(folder,checksum,source,approved)


def test_stage_refuses_crossed_source_mutation_or_untrusted_parent_artifact(editions,tmp_path,monkeypatch):
    root,approved,_=fake_proof(tmp_path,editions,monkeypatch)
    before,after=editions
    attempted=tmp_path/"blocked"
    with pytest.raises(ValueError,match="onayı dosyanın"):
        review.publish(root,approved,after.paths[0].parent,before.paths[0].parent,before.paths[1],attempted,"none")
    with pytest.raises(ValueError,match="ortak kadraj klasörünün dışında"):
        review.publish(root,approved,before.paths[0].parent,after.paths[0].parent,before.paths[1],root/"extra","none")
    def altered(*args):
        fake_native(*args)
        (root/"sonra"/single.SHEET).write_bytes(b"edited")
    monkeypatch.setattr(single,"blender_run",altered)
    with pytest.raises(ValueError,match="kaynak dosyaları değişti"):
        review.publish(root,approved,before.paths[0].parent,after.paths[0].parent,before.paths[1],attempted,"not-started")
    assert not attempted.exists()
    assert not list(tmp_path.glob(".aura-portre-derinlik-*"))
