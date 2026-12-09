"""Approval and immutable artifact contracts for a joint local Godot studio."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys

import pytest

from test_story_cast_project import CORE, project
from story_cast_project import encode,sha,split,write_review
import story_project_godot as world
from story_project_receipt import (
    RECEIPT_NAME, PROVENANCE_NAME, SUPPORT, inventory, verify_project_receipt, write_project_receipt,
)

SCRIPT=CORE/"scripts/story_project_godot.py"


def baked_inputs(tmp_path, monkeypatch):
    draft=tmp_path/"proje.json"
    draft.write_bytes(encode(project(30)))
    review=split(draft.read_bytes())
    directory=tmp_path/"onayli"
    write_review(review,directory)
    seen={}
    chosen=[]
    for batch in review.batches:
        actors=batch.document["characters"]
        rooms=batch.document["locations"]
        folder=tmp_path/f"paket-{batch.ordinal}"
        folder.mkdir()
        actor_rows=[dict(row,file=f"karakter-{row['id']}.glb") for row in actors]
        room_rows=[dict(row,file=f"mekan-{row['id']}.glb",name=row["label"],
                        cast=[x["id"] for x in actors if x["location"]==row["id"]]) for row in rooms]
        manifest={
            "title":batch.document["title"],"premise":batch.document["premise"],
            "brief_sha256":batch.digest,"characters":actors,
            "locations":[dict(row,cast_ids=[actor["id"] for actor in actors if actor["location"]==row["id"]])
                         for row in rooms],
        }
        stamp=encode(manifest)
        (folder/"manifest.json").write_bytes(stamp)
        proof={"characters":actor_rows,"locations":room_rows,"manifest_sha256":sha(stamp)}
        payload={row["file"]:f"fixture-{batch.ordinal}-{row['id']}".encode() for row in actor_rows+room_rows}
        seen[folder]=(proof,payload)
        chosen.append(world.NativeInput(batch.ordinal,sha(stamp),folder))
    trace=[]
    def checked(folder):
        trace.append(folder)
        return seen[folder]
    monkeypatch.setattr(world,"read_package",checked)
    return draft,review,directory,tuple(chosen),trace,seen


def test_preparation_preserves_two_real_source_room_variants_without_deduplication(tmp_path,monkeypatch):
    draft,review,directory,chosen,trace,_=baked_inputs(tmp_path,monkeypatch)
    product=world.prepare(review,tuple(reversed(chosen)))
    assert trace==[x.folder for x in chosen]
    assert [row["id"] for row in product.model["characters"]]==[x["id"] for x in project(30)["characters"]]
    similar=[row for row in product.model["locations"] if row["id"]=="oda-1"]
    assert {row["scene_id"] for row in similar}=={"p0001-oda-1","p0002-oda-1"}
    first,second=similar
    assert set(first["cast"]).isdisjoint(second["cast"])
    assert product.binary[first["file"]]!=product.binary[second["file"]]
    assert first["project_room_sha256"]==second["project_room_sha256"]
    assert str(tmp_path) not in json.dumps(product.provenance,ensure_ascii=False)
    assert product.model["manifest_sha256"]==sha(encode(product.provenance))


@pytest.mark.parametrize("kind", ["repeat","missing","hash","written-history","old-plan","role","native-change","quest"])
def test_any_unapproved_input_prevents_combined_godot_work(tmp_path,monkeypatch,kind):
    draft,review,directory,chosen,trace,seen=baked_inputs(tmp_path,monkeypatch)
    first,second=chosen
    if kind=="repeat":
        supplied=(first,first)
    elif kind=="missing":
        supplied=(first,)
    elif kind=="hash":
        supplied=(world.NativeInput(first.ordinal,"a"*64,first.folder),second)
    else:
        raw_path=second.folder/"manifest.json"
        raw=json.loads(raw_path.read_bytes())
        stamp=second.manifest_sha
        if kind=="written-history":
            raw_path.write_bytes(raw_path.read_bytes()+b" ")
        elif kind=="old-plan":
            raw["brief_sha256"]=review.batches[0].digest
        elif kind=="role":
            raw["characters"][0]["role"]="İncelenmeyen rol"
        elif kind=="quest":
            raw["local_quest_route"]={}
        elif kind=="native-change":
            seen[second.folder][0]["manifest_sha256"]="1"*64
        if kind in {"old-plan","role","quest"}:
            updated=encode(raw)
            raw_path.write_bytes(updated)
            stamp=sha(updated)
        supplied=(first,world.NativeInput(second.ordinal,stamp,second.folder))
    def not_allowed(*args,**kwargs):
        pytest.fail("No staged output or engine subprocess before all gates")
    monkeypatch.setattr(world,"export_verified",not_allowed)
    output=tmp_path/"birlesik"
    with pytest.raises(ValueError):
        world.export_project(source=draft,approved_source=review.digest,review_folder=directory,
                             packages=supplied,output=output,engine="should-not-run")
    assert not output.exists()


def _output(tmp_path,monkeypatch):
    _,review,_,chosen,_,_=baked_inputs(tmp_path,monkeypatch)
    result=world.prepare(review,chosen)
    root=tmp_path/"teslim"
    root.mkdir()
    for file in SUPPORT:
        (root/file).write_bytes(b"resource fixture")
    (root/"aura-story.json").write_bytes(encode(result.model))
    (root/PROVENANCE_NAME).write_bytes(encode(result.provenance))
    (root/"karakterler").mkdir()
    (root/"mekanlar").mkdir()
    for row in result.model["characters"]:
        (root/"karakterler"/f"{row['id']}.tscn").write_text(row["id"],encoding="ascii")
    for row in result.model["locations"]:
        (root/"mekanlar"/f"{row['scene_id']}.tscn").write_text(row["scene_id"],encoding="ascii")
    return root


def test_local_receipt_is_portable_and_does_not_run_engine(tmp_path,monkeypatch):
    root=_output(tmp_path,monkeypatch)
    approval=write_project_receipt(root)
    verified=verify_project_receipt(root,approval)
    assert verified["karakter_sayisi"]==30 and verified["sahne_sayisi"]==4
    assert len(verified["dosyalar"])==len(SUPPORT)+30+4
    assert all(not Path(name).is_absolute() for name in verified["dosyalar"])
    moved=tmp_path/"kopya"
    shutil.copytree(root,moved)
    (moved/".godot").mkdir()
    (moved/".godot/cache").write_bytes(b"not part of reviewed delivery")
    assert verify_project_receipt(moved,approval)==verified
    result=subprocess.run([sys.executable,"-B",str(SCRIPT),"--dogrula",str(moved),
                           "--teslim-onayi",approval,"--godot","nonexistent-engine"],
                           check=True,capture_output=True,encoding="utf-8",timeout=10)
    assert "Godot açılmadan" in result.stdout


@pytest.mark.parametrize("change", ["wrong-hash","receipt-bytes","asset-bytes","asset-missing","asset-symlink","folder-symlink","scene-traversal"])
def test_receipt_rejects_tamper_missing_files_and_links(tmp_path,monkeypatch,change):
    root=_output(tmp_path,monkeypatch)
    approved=write_project_receipt(root)
    original=root/"karakterler/kisi-1.tscn"
    if change=="wrong-hash":
        approved="0"*64
    elif change=="receipt-bytes":
        receipt=root/RECEIPT_NAME
        receipt.write_bytes(receipt.read_bytes()+b" ")
    elif change=="asset-bytes":
        original.write_bytes(b"actual edits are allowed, but do not match the receipt")
    elif change=="asset-missing":
        original.unlink()
    elif change=="asset-symlink":
        plain=tmp_path/"external-original.tscn"
        original.rename(plain)
        original.symlink_to(plain)
    elif change=="folder-symlink":
        folder=root/"karakterler"
        alternate=tmp_path/"external-folder"
        folder.rename(alternate)
        folder.symlink_to(alternate,target_is_directory=True)
    else:
        meta=root/"aura-story.json"
        rows=json.loads(meta.read_bytes())
        rows["locations"][0]["scene_id"]="../../somewhere"
        meta.write_bytes(encode(rows))
    with pytest.raises((ValueError,FileNotFoundError)):
        verify_project_receipt(root,approved)


@pytest.mark.parametrize("names",[
    ["quest_passages.gd"],
    ["quest_passages.gd","portrait_light_study.gd","portrait_studio_controls.gd"],
])
def test_versioned_runtime_tools_are_bound_and_portable(tmp_path,monkeypatch,names):
    root=_output(tmp_path,monkeypatch)
    meta=root/"aura-story.json"
    original=meta.read_bytes()
    model=json.loads(original)
    model["portable_tools"]=names
    meta.write_bytes(encode(model))
    for name in names:
        (root/name).write_bytes(b"approved local runtime source")
    approval=write_project_receipt(root)
    verified=verify_project_receipt(root,approval)
    assert verified["surum"]==2 and verified["ek_kaynaklar"]==names
    assert all(name in verified["dosyalar"] for name in names)
    meta.write_bytes(original)
    with pytest.raises(ValueError,match="makbuzdan çıkarılamaz"):
        verify_project_receipt(root,approval)
    meta.write_bytes(encode(model))
    (root/names[0]).unlink()
    with pytest.raises(OSError):
        verify_project_receipt(root,approval)
