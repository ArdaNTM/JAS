"""Reproduce the two approvals and native delivery of an exact larger fictional cast."""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import shutil
import subprocess
import sys

from story_cast_project import PROJECT_INDEX, encode, split
from story_project_receipt import RECEIPT_NAME
from verify_story_project_roundtrip import CORE, SCRIPTS, _local, _sha


def check_branches(studio: Path, output: Path, godot: str, receipt: str) -> str:
    """Same room names in two batches must not share choice identity."""
    from verify_story_project_chain import inventory

    source_inventory=inventory(studio)
    rooms=((1,"atolye"),(2,"atolye"),(1,"giris"))

    def gate(room, name, x, z):
        return {"paket":room[0],"mekan":room[1],"ad":name,"x_cm":x,"derinlik_cm":z}

    edges=[{"kimlik":f"vardiya-gecidi-{i}",
            "cikis":gate(start,f"{i}. vardiyadan çıkış",165,190),
            "varis":gate(end,f"{i}. vardiyanın kaydına giriş",-165,188)}
           for i,(start,end) in enumerate(zip(rooms,rooms[1:]),start=1)]
    clues=[]
    for i,(batch,scene) in enumerate(rooms):
        findings=[
            {"ad":f"{i+1}. ekibin {j+1}. kaydı","metin":f"{i+1}. ekip {j+1}. gözlemini deftere ekledi.",
             "x_cm":x,"derinlik_cm":145,"karakter":None,"tur":["defter","mercek"][j]}
            for j,x in enumerate(((-75,75),(-75,75),(0,))[i])
        ]
        clues.append({"paket":batch,"mekan":scene,"gozlemler":findings,
                      "karar":{"soru":f"{i+1}. ekibin kaydı hangi sırayla iletilsin?",
                      "secenekler":["Önce defter","Önce mercek"],
                      "sonuclar":[f"{i+1}. ekip defter özetini öne aldı.",f"{i+1}. ekip mercek sonucunu öne aldı."],
                      "hatirla":None if i==0 else {"paket":1,"mekan":"atolye","yanitlar":[
                          "İlk vardiya defter özetini öne almıştı.", "İlk vardiya mercek sonucunu öne almıştı."]}}})
    candidate={"surum":6,"calisma_sha256":receipt,"oyuncu":{"paket":1,"kimlik":"rol-1","tasima":True},
               "baglantilar":edges,"ipuclari":clues}
    source=output/"vardiya-dallari.json"
    source.write_bytes(encode(candidate))
    # Referencing the second atelier while in it must be refused, despite
    # sharing a room ID with the approved first workshop.
    clues[1]["karar"]["hatirla"]["paket"]=2
    spoof=output/"yanlis-mekan-dilimi.json"
    spoof.write_bytes(encode(candidate))
    command=[sys.executable,"-B",str(SCRIPTS/"story_project_connector.py")]
    common=["--calisma",str(studio),"--teslim-onayi",receipt]
    rejected=subprocess.run([*command,"goster",*common,"--plan",str(spoof)],
                            capture_output=True,encoding="utf-8",timeout=30,check=False)
    assert rejected.returncode==1 and "daha önceki tam onaylı" in rejected.stderr, rejected.stdout+rejected.stderr
    exported=output/"oynanabilir"
    _local([*command,"uret",*common,"--godot",godot,"--plan",str(source),"--onay",_sha(source),
            "--cikti",str(exported)],output,100)
    assert (exported/"gecit-onayli.json").read_bytes()==source.read_bytes()
    reviewed=json.loads((exported/"gecit-inceleme.json").read_bytes())
    recall=reviewed["ipuclari"][1]["karar"]["hatirla"]
    assert (recall["mekan"],recall["paket"],recall["onceki"])==("atolye",1,0)
    assert reviewed["ipuclari"][1]["paket"]==2
    held=inventory(exported)
    for branch in ([],["--","branch-two"]):
        _local([godot,"--headless","--path",str(exported),"--script","res://verify.gd",*branch],output,60)
    assert inventory(studio)==source_inventory and inventory(exported)==held
    return _sha(source)



def verify(selected: Path, output: Path, *, blender: str, godot: str) -> dict:
    """Only self-authored files from the exact-role browser fixture are accepted."""
    expected = 37
    small = selected/"kadro-390.json"
    wide = selected/"kadro-1280.json"
    roles = selected/"roller-390.json"
    brief = selected/"kaynak-390.txt"
    assert small.read_bytes() == wide.read_bytes()
    assert roles.read_bytes() == (selected/"roller-1280.json").read_bytes()
    assert brief.read_bytes() == (selected/"kaynak-1280.txt").read_bytes()
    approved = json.loads(roles.read_bytes())
    adopted = json.loads(small.read_bytes())
    assert approved["kaynak_sha256"] == _sha(brief)
    assert brief.read_text(encoding="utf-8").strip() == adopted["premise"]
    exact = [f"rol-{i+1}" for i in range(expected)]
    assert approved["onerilen_sayi"] == expected
    assert [row["kimlik"] for row in approved["roller"]] == exact
    assert [(row["id"],row["role"],row["goal"]) for row in adopted["characters"]] == [
        (row["kimlik"], row["rol"], row["amac"]) for row in approved["roller"]
    ]

    output.mkdir(mode=0o700, exist_ok=False)
    python = [sys.executable,"-B"]
    plans = output/"plans"
    original_sha = _sha(small)
    cast_cli = [*python,str(SCRIPTS/"story_cast_project.py")]
    source_args = ["--plan",str(small),"--onay",original_sha]
    _local([*cast_cli,"paketle",*source_args,"--cikti",str(plans)],output,30)
    _local([*cast_cli,"dogrula",*source_args,"--paketler",str(plans)],output,30)
    planned = split(small.read_bytes())
    assert (plans/PROJECT_INDEX).read_bytes() == planned.index_raw
    assert [len(row.document["characters"]) for row in planned.batches] == [25,12]
    assert [row["kimlik"] for row in planned.index["karakterler"]] == exact

    def bake(batch):
        location = output/f"meshes-{batch.ordinal}"
        plan = plans/batch.name
        assert plan.read_bytes() == batch.raw
        _local([*python,str(SCRIPTS/"story_narrative_review.py"),"uret","--plan",str(plan),
                "--onay",batch.digest,"--blender",blender,"--cikti",str(location)],output,250)
        for actor in batch.document["characters"]:
            identifier = actor["id"]
            edit = location/f"karakter-{identifier}.blend"
            mesh = location/f"karakter-{identifier}.glb"
            assert edit.stat().st_size>10_000 and mesh.stat().st_size>1_000
            with mesh.open("rb") as f:
                assert f.read(4) == b"glTF"
        return f"{batch.ordinal}:{_sha(location/'manifest.json')}={location}"

    with ThreadPoolExecutor(max_workers=2) as pool:
        native = list(pool.map(bake, planned.batches))

    studio = output/"studio"
    export = [*python,str(SCRIPTS/"story_project_godot.py")]
    switches = [*source_args,"--dizin",str(plans),"--godot",godot]
    for argument in native:
        switches += ["--paket",argument]
    _local([*export,*switches,"--cikti",str(studio)],output,180)
    authentic = json.loads((studio/"aura-story.json").read_bytes())
    assert [row["id"] for row in authentic["characters"]] == exact
    assert authentic["reviewed_project"]["original_rooms"] == len(adopted["locations"])
    assert len(authentic["locations"]) == 4  # both rooms intentionally span both packages
    manifest = studio/RECEIPT_NAME
    receipt = _sha(manifest)
    _local([*export,"--dogrula",str(studio),"--teslim-onayi",receipt],output,60)
    _local([godot,"--headless","--path",str(studio),"--script",
            str(CORE/"tests"/"verify_story_project_godot.gd")],output,75)
    _local([*export,"--dogrula",str(studio),"--teslim-onayi",receipt],output,60)
    branches = check_branches(studio, output, godot, receipt)
    assert _sha(small) == original_sha == _sha(wide)
    return {
        "expected": expected,
        "actors": len(authentic["characters"]),
        "native_batches": [25,12],
        "native_scene_slices": len(authentic["locations"]),
        "source_sha256": _sha(brief),
        "roles_sha256": _sha(roles),
        "browser_draft_sha256": original_sha,
        "native_delivery_sha256": receipt,
        "native_branches_sha256": branches,
        "real_model": False,
        "physical_hardware": False,
    }


def main() -> None:
    cli = argparse.ArgumentParser(description="Tarayıcıdaki özgün 37 kişilik denemeyi gerçek yerel Blender ve Godot ile doğrula.")
    cli.add_argument("--tarayici-kaniti",type=Path,required=True)
    cli.add_argument("--cikti",type=Path,required=True)
    cli.add_argument("--blender",default="blender")
    cli.add_argument("--godot",default="godot")
    args = cli.parse_args()
    blender = shutil.which(args.blender)
    godot = shutil.which(args.godot)
    if not blender or not godot:
        cli.exit(2,"Mevcut yerel Blender ve Godot gerekli; kurulum yapılmadı.\n")
    proof = verify(args.tarayici_kaniti.absolute(), args.cikti.absolute(), blender=blender, godot=godot)
    print("AURA_STORY_REQUESTED_CAST_OK",json.dumps(proof,ensure_ascii=False))


if __name__ == "__main__":
    main()
