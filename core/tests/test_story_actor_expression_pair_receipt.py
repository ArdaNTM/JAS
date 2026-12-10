"""One fictional actor and reviewed stills, no native program or network."""
from __future__ import annotations

import hashlib
from pathlib import Path
import struct
import sys
import zlib

import pytest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import story_actor_expression_pair_receipt as art
from story_actor_hair_revision_evidence import Delivery
from story_actor_oral_revision_evidence import EXPRESSION_RECEIPT, PROFILE
from story_actor_recipe_preflight import encode, digest, still_dimensions
from test_story_actor_recipe_review_handoff import png_bytes

OLD="1"*64
NEW="2"*64
STORY="3"*64
NONE="0"*64
P="aura-derin-ifade-karsilastirma.json"
NAME="ifade.png"
REST="karakter.png"


def still(n=15,level=6):
    return png_bytes(bytes([n,44,58,n,66,21]), level=level)


def stamp(raw,filename):
    w,h=still_dimensions(raw)
    return {"dosya":filename,"bayt":len(raw),"sha256":digest(raw),"genislik":w,"yukseklik":h}


class Sample:
    def __init__(self,tmp_path):
        self.a=tmp_path/"a";self.b=tmp_path/"b"
        self.a.mkdir();self.b.mkdir()
        self.c=tmp_path/"c";self.c.mkdir()
        self.reference=still()
        self.root_data={self.a:[OLD,self.reference,still(24)],self.b:[NEW,self.reference,still(52)]}
        for root,entry in self.root_data.items():
            (root/NAME).write_bytes(entry[2])
            (root/REST).write_bytes(entry[1])
        self.oa=self.write_expression(self.a)
        self.nb=self.write_expression(self.b)

    def verify_delivery(self,root,pin,story):
        exact,neutral,_=self.root_data[root]
        assert story==STORY and pin==exact
        return Delivery(pin, neutral, b"fixture", {"goruntu":stamp(neutral,REST)}, {"genislik":2,"yukseklik":1})

    def write_expression(self,root,tweak=None):
        data=self.root_data[root]
        manifest={"surum":1,"profil":PROFILE,"karakter":"derin-kurgu","oyku_sha256":STORY,"teslim_sha256":data[0],
                  "ifade":stamp(data[2],NAME)}
        if tweak:tweak(manifest)
        raw=encode(manifest);(root/EXPRESSION_RECEIPT).write_bytes(raw)
        return digest(raw)

    def pair(self):
        return art.expression_pair(self.a,self.b,OLD,NEW,self.oa,self.nb,STORY)

    def alter(self,root,index,value,*,reseal=True):
        self.root_data[root][index]=value
        file=REST if index==1 else NAME
        (root/file).write_bytes(value)
        if reseal:
            updated=self.write_expression(root)
            if root==self.a:self.oa=updated
            else:self.nb=updated


@pytest.fixture
def sample(tmp_path,monkeypatch):
    fx=Sample(tmp_path)
    monkeypatch.setattr(art,"read_delivery",fx.verify_delivery)
    return fx


def test_exact_stills_and_prior_next_scoping_without_privilege(sample):
    doc=sample.pair()
    assert set(doc)=={"surum","profil","karakter","oyku_sha256","onceki","sonraki"}
    assert doc["profil"]==art.PAIR_PROFILE and doc["karakter"]=="derin-kurgu"
    assert doc["onceki"]["teslim_sha256"]==OLD and doc["sonraki"]["teslim_sha256"]==NEW
    assert doc["onceki"]["notr"]==doc["sonraki"]["notr"]
    assert doc["onceki"]["ifade"]!=doc["sonraki"]["ifade"]
    assert all(x["ifade"]["dosya"]==NAME and x["notr"]["dosya"]==REST
               for x in [doc["onceki"],doc["sonraki"]])


def test_reencode_identical_neutral_is_still_the_same_pixels(sample):
    sample.alter(sample.a,1,still(level=1))
    value=sample.pair()
    assert value["onceki"]["notr"]["sha256"]!=value["sonraki"]["notr"]["sha256"]


def test_same_expression_pixels_even_with_new_encoded_hash_are_rejected(sample):
    sample.alter(sample.b,2,still(24,level=1))
    assert digest(sample.root_data[sample.a][2])!=digest(sample.root_data[sample.b][2])
    with pytest.raises(ValueError,match="ayrı pikseller"):
        sample.pair()


@pytest.mark.parametrize("role",["previous","next"])
def test_any_expression_equal_to_neutral_is_rejected(sample,role):
    sample.alter(sample.a if role=="previous" else sample.b,2,still(level=1))
    with pytest.raises(ValueError,match="ayrı pikseller"):
        sample.pair()


def test_neutral_changed_even_with_same_story_hash_is_not_comparable(sample):
    sample.alter(sample.b,1,still(87))
    with pytest.raises(ValueError,match="Nötr pikseller aynı değil"):
        sample.pair()


def test_archived_expression_metadata_cannot_switch_role(sample):
    sample.nb=sample.write_expression(sample.b,lambda row:row["ifade"].update(dosya=REST))
    with pytest.raises(ValueError,match="kayıtlı izleriyle"):
        sample.pair()


def test_both_pinned_context_receipts_required(sample):
    for old_pin,new_pin,old_pose,new_pose in [
        (OLD,OLD,sample.oa,sample.nb),(OLD,NEW,sample.oa,sample.oa),
        (OLD,NEW,NONE,sample.nb),(OLD,NEW,sample.oa,NONE),
    ]:
        with pytest.raises(ValueError):
            art.expression_pair(sample.a,sample.b,old_pin,new_pin,old_pose,new_pose,STORY)


def test_separate_deliveries_must_not_alias_or_contain_each_other(sample):
    nested=sample.a/"nested";nested.mkdir()
    with pytest.raises(ValueError,match="iki ayrı|İki ayrı"):
        art.expression_pair(sample.a,nested,OLD,NEW,sample.oa,sample.nb,STORY)
    with pytest.raises(ValueError,match="iki ayrı|İki ayrı"):
        art.expression_pair(sample.a,sample.a,OLD,NEW,sample.oa,sample.nb,STORY)


def test_expression_does_not_assert_camera_or_lineage(sample):
    old=sample.a
    proposed=art.expression_receipt(old,OLD,digest(sample.root_data[old][2]),STORY)
    assert proposed["profil"]==PROFILE
    assert set(proposed)=={"surum","profil","karakter","oyku_sha256","teslim_sha256","ifade"}
    with pytest.raises(ValueError,match="ayrı kayıtlı izi"):
        art.expression_receipt(old,OLD,NONE,STORY)


def test_expression_detector_has_fixed_dimensions(sample):
    previous=sample.root_data[sample.a][2]
    special=png_bytes(pixels=b"\x00\x12\x34",width=1)
    sample.alter(sample.a,2,special)
    with pytest.raises(ValueError,match="aynı piksel"):
        sample.pair()
    with pytest.raises(ValueError,match="ölçüsü aynı"):
        art.expression_receipt(sample.a,OLD,digest(special),STORY)
    sample.alter(sample.a,2,previous)


def test_writer_never_overwrites_or_writes_inside_the_input(sample):
    saved=art.safe_output(sample.c,P,sample.pair())
    assert digest((sample.c/P).read_bytes())==saved
    assert (sample.c/P.replace(".json",".sha256")).read_text().strip()==saved
    with pytest.raises(ValueError,match="boş"):
        art.safe_output(sample.c,P,sample.pair())
    with pytest.raises(ValueError,match="boş"):
        art.safe_output(sample.a,P,sample.pair())


@pytest.mark.parametrize("operation",["karsilastir","denetle"])
def test_cli_operation_refuses_the_output_subdirectory_of_a_delivery(sample,operation):
    from types import SimpleNamespace
    target=sample.a/"target";target.mkdir()
    args=SimpleNamespace(islem=operation,onceki=sample.a,sonraki=sample.b,cikti=target,
                         onceki_iz=OLD,sonraki_iz=NEW,onceki_ifade_iz=sample.oa,
                         sonraki_ifade_iz=sample.nb,oyku_iz=STORY,cift_iz=NONE)
    with pytest.raises(ValueError,match="ayrı bir çıktı"):
        art.operate(args)
    assert not list(target.iterdir())


def test_packet_is_only_three_pinned_pngs_and_a_separate_instruction(sample):
    import zipfile
    row=sample.pair()
    pin=art.prepare_local_packet(sample.a,sample.b,sample.c,row)
    with zipfile.ZipFile(sample.c/art.PACK_FILE) as z:
        assert set(z.namelist()) == {"onceki/karakter.png","onceki/ifade.png","sonraki/ifade.png",
                                   P,P.replace(".json",".sha256"),"OKU.txt"}
        assert z.testzip() is None
        assert digest(z.read(P))==pin
        assert z.read("onceki/karakter.png")==sample.reference
        assert z.read("onceki/ifade.png")==sample.root_data[sample.a][2]
        assert z.read("sonraki/ifade.png")==sample.root_data[sample.b][2]
    with pytest.raises(ValueError,match="boş"):
        art.prepare_local_packet(sample.a,sample.b,sample.c,row)


def test_packet_does_not_inherit_changed_source_or_export_partial_output(sample):
    row=sample.pair()
    (sample.b/NAME).write_bytes(still(92))
    with pytest.raises(ValueError,match="yazılmadan önce değişti"):
        art.prepare_local_packet(sample.a,sample.b,sample.c,row)
    assert not list(sample.c.iterdir())


def test_reverification_recomputes_both_images_and_never_treats_pin_as_permission(sample):
    from types import SimpleNamespace
    args=SimpleNamespace(islem="karsilastir",onceki=sample.a,sonraki=sample.b,cikti=sample.c,
                         onceki_iz=OLD,sonraki_iz=NEW,onceki_ifade_iz=sample.oa,
                         sonraki_ifade_iz=sample.nb,oyku_iz=STORY,cift_iz=NONE)
    accepted=art.operate(args)
    packet=(sample.c/P).read_bytes()
    args.islem="denetle"
    with pytest.raises(ValueError,match="izi eşleşmiyor"):
        art.operate(args)
    args.cift_iz=accepted
    assert art.operate(args)==accepted
    changed=still(71)
    sample.alter(sample.a,2,changed)
    args.onceki_ifade_iz=sample.oa
    with pytest.raises(ValueError,match="seçilen ifade ve teslimlerle eşleşmiyor"):
        art.operate(args)
    assert (sample.c/P).read_bytes()==packet
    assert digest((sample.c/P).read_bytes())==accepted


def test_reencoded_pose_can_never_claim_both_roles_in_static_receipt(sample):
    sample.alter(sample.a,2,still(level=1))
    with pytest.raises(ValueError,match="nötr görüntünün kopyası"):
        art.expression_receipt(sample.a,OLD,digest(sample.root_data[sample.a][2]),STORY)
    assert art.expression_receipt(sample.b,NEW,digest(sample.root_data[sample.b][2]),STORY)["teslim_sha256"]==NEW
