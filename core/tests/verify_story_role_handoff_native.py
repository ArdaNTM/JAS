"""Consume actual authored-browser evidence in Blender and independent Godot."""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import subprocess
import sys

from verify_story_project_roundtrip import SCRIPTS, _sha
from story_cast_project import split
from story_project_receipt import RECEIPT_NAME
from story_role_handoff import resolve_handoff


def load(path):
    return json.loads(path.read_bytes())


def execute(cmd,folder,label,event,timeout):
    result=subprocess.run(cmd,capture_output=True,encoding="utf-8",timeout=timeout)
    merged=result.stdout+result.stderr
    (folder/(label+".log")).write_text(merged,encoding="utf-8")
    assert result.returncode==0 and event in merged and "SCRIPT ERROR:" not in merged,merged[-2500:]


def one_character(evidence:Path,output:Path,blender:str,godot:str):
    # Current owner workflow: one original stable identity, no generated siblings.
    req,source,roles,story=(evidence/f"tek-{stem}-390.{suffix}" for stem,suffix in
                           (("islem","json"),("kaynak","txt"),("rol","json"),("karakter","json")))
    inputs=(req,source,roles,story)
    for path in inputs:
        assert path.read_bytes()==path.with_name(path.name.replace("-390.","-1280.")).read_bytes()
    request,_,exact_roles=resolve_handoff(req,_sha(req),source,roles,8192)
    assert request.count==1 and request.operation=="kadro-taslagi" and exact_roles==roles.read_bytes()
    [actor]=load(story)["characters"]
    [role]=load(roles)["roller"]
    assert (actor["id"],actor["role"],actor["goal"])==(role["kimlik"],role["rol"],role["amac"])
    assert actor["role"]=="Gölge saate kulak veren çırak" and "ikinci yankı" in actor["goal"]
    saved={file.name:_sha(file) for file in inputs}
    output.mkdir(exist_ok=False)
    package=output/"tek-sanat-paketi"
    godot_project=output/"sahne"
    py=[sys.executable,"-B"]
    execute([*py,str(SCRIPTS/"story_narrative_review.py"),"goster","--plan",str(story)],
            output,"01-rolu-incele",_sha(story),20)
    execute([*py,str(SCRIPTS/"story_narrative_review.py"),"uret","--plan",str(story),"--onay",_sha(story),
             "--blender",blender,"--cikti",str(package)],output,"02-blender","Onaylı 3B öykü paketi hazır.",180)
    manifest=load(package/"manifest.json")
    assert manifest["brief_sha256"]==_sha(story) and len(manifest["characters"])==1
    [authored]=manifest["characters"]
    for field in ("id","role","goal","location"):
        assert authored[field]==actor[field]
    assert (package/f"karakter-{actor['id']}.blend").stat().st_size>10000
    with (package/f"karakter-{actor['id']}.glb").open("rb") as stream:
        assert stream.read(4)==b"glTF"
    execute([*py,str(SCRIPTS/"story_godot_export.py"),"--paket",str(package),"--cikti",str(godot_project),
             "--godot",godot],output,"03-godot","Düzenlenebilir Godot projesi doğrulandı",160)
    assert sorted(p.stem for p in (godot_project/"karakterler").glob("*.tscn"))==[actor["id"]]
    report=load(godot_project/"godot-aktarim.json")
    [result]=report["characters"]
    assert result["id"]==actor["id"] and result["bones"]>0 and result["skinned_accessories"]>0
    assert len(report["locations"])==1 and report["locations"][0]["cast_count"]==1
    assert saved=={file.name:_sha(file) for file in inputs}
    print("AURA_ONE_REVIEWED_STORY_ACTOR_OK:",actor["id"],result["bones"],"bones",_sha(story),_sha(package/"manifest.json"))


def native(evidence:Path,output:Path,blender:str,godot:str):
    # The exact staged project is not bundled as example input; the caller
    # supplies the actual paired Chromium output used for approval.
    roles_handoff=evidence/"duzenlenen-rollerin-istegi-390.json"
    original_handoff=evidence/"kadro-istegi-390.json"
    source=evidence/"kaynak-390.txt"
    roles=evidence/"duzenlenen-roller-390.json"
    story=evidence/"duzenlenen-rollerin-kadrosu-390.json"
    for needle in (roles_handoff,original_handoff,source,roles,story):
        other=needle.with_name(needle.name.replace("-390.","-1280."))
        assert needle.read_bytes()==other.read_bytes(),needle.name
    assert _sha(roles_handoff)!=_sha(original_handoff)
    contract,brief,approved=resolve_handoff(roles_handoff,_sha(roles_handoff),source,roles,8192)
    assert contract.operation=="kadro-taslagi" and contract.count==37 and brief==source.read_bytes()
    assert approved==roles.read_bytes()
    cast=load(story)["characters"]
    suggested=load(roles)["roller"]
    expected=[(actor["kimlik"],actor["rol"],actor["amac"]) for actor in suggested]
    assert len(cast)==37 and len({row[0] for row in expected})==37
    assert [(actor["id"],actor["role"],actor["goal"]) for actor in cast]==expected
    assert expected[0][1]=="Yeraltı saat nöbetçisi" and "mühür" in expected[-1][2]
    output.mkdir(exist_ok=False)
    initial={p.name:_sha(p) for p in (roles_handoff,original_handoff,source,roles,story)}
    cmd=[sys.executable,"-B"]
    plans=output/"planlar"
    execute([*cmd,str(SCRIPTS/"story_cast_project.py"),"paketle","--plan",str(story),
             "--onay",_sha(story),"--cikti",str(plans)],output,"01-paketle","37 karakter",30)
    execute([*cmd,str(SCRIPTS/"story_cast_project.py"),"dogrula","--plan",str(story),
             "--onay",_sha(story),"--paketler",str(plans)],output,"02-paket-dogrula","37 karakter",30)
    index=split(story.read_bytes()).index
    assert index["karakter_sayisi"]==37 and len(index["paketler"])>1
    assert sum(chunk["karakter_sayisi"] for chunk in index["paketler"])==37

    def bake(packet):
        part=packet["sira"]
        folder=output/f"paket-{part:04d}"
        story_file=plans/packet["dosya"]
        assert _sha(story_file)==packet["sha256"]
        execute([*cmd,str(SCRIPTS/"story_narrative_review.py"),"uret","--plan",str(story_file),
                 "--onay",_sha(story_file),"--blender",blender,"--cikti",str(folder)],output,
                f"blender-{part}","Onaylı 3B öykü paketi hazır.",340)
        manifest=load(folder/"manifest.json")
        raw=load(story_file)["characters"]
        assert [x["id"] for x in manifest["characters"]]==[x["id"] for x in raw]
        for actor in raw:
            id=actor["id"]
            assert (folder/f"karakter-{id}.blend").stat().st_size>10000
            with (folder/f"karakter-{id}.glb").open("rb") as stream:
                assert stream.read(4)==b"glTF"
        return f"{part}:{_sha(folder/'manifest.json')}={folder}"

    with ThreadPoolExecutor(max_workers=2) as pool:
        packages=list(pool.map(bake,index["paketler"]))
    godot_project=output/"oyun"
    flags=[token for package in packages for token in ("--paket",package)]
    execute([*cmd,str(SCRIPTS/"story_project_godot.py"),"--plan",str(story),"--onay",_sha(story),
             "--dizin",str(plans),"--cikti",str(godot_project),"--godot",godot,*flags],output,
            "03-godot","Düzenlenebilir Godot projesi doğrulandı",240)
    production=load(godot_project/"aura-story.json")
    assert [row["id"] for row in production["characters"]]==[role[0] for role in expected]
    assert len(production["locations"])>=2
    for actor in expected:
        assert (godot_project/"karakterler"/f"{actor[0]}.tscn").is_file()
    receipt=godot_project/RECEIPT_NAME
    execute([*cmd,str(SCRIPTS/"story_project_godot.py"),"--dogrula",str(godot_project),"--teslim-onayi",_sha(receipt)],
            output,"04-godot-teslim","orijinal kaynak dosyası doğrulandı",120)
    assert initial=={p.name:_sha(p) for p in (roles_handoff,original_handoff,source,roles,story)}
    print("AURA_ROLE_HANDOFF_NATIVE_OK: 37 ordered authored roles, two modified roles,",
          len(index["paketler"]),"Blender packets,",len(production["locations"]),"Godot room slices",_sha(receipt))


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tek",action="store_true",help="Tek karakter kanıtı; eski proje senaryosunu çalıştırmaz.")
    parser.add_argument("--browser",required=True,type=Path)
    parser.add_argument("--cikti",required=True,type=Path)
    parser.add_argument("--blender",default="blender")
    parser.add_argument("--godot",default="godot")
    args=parser.parse_args()
    (one_character if args.tek else native)(args.browser,args.cikti,args.blender,args.godot)
