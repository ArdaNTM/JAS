"""Prove the two real browser stages and replay only the separately authored route in Godot."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

from verify_story_project_chain import inventory
from verify_story_project_roundtrip import SCRIPTS, _sha
from verify_story_role_scene_witness import run
from story_project_receipt import RECEIPT_NAME


def equal_browser_pair(root: Path, stem: str) -> Path:
    narrow=root/f"{stem}-390.json"
    assert narrow.read_bytes()==(root/f"{stem}-1280.json").read_bytes()
    return narrow


def verify(notes: Path, choices: Path, audit: Path, old: Path, new: Path, output: Path, godot: str) -> None:
    note_path=equal_browser_pair(notes,"duzeltme-notu")
    plan_path=equal_browser_pair(choices,"duzeltilmis-gecit")
    scratch_path=equal_browser_pair(choices,"yarim-gecit")
    note, plan, scratch=(json.loads(path.read_bytes()) for path in (note_path,plan_path,scratch_path))
    actual_report=audit/"rota-etki-raporu.json"
    actual_previous=audit/"onceki-rota.json"
    covered=json.loads(actual_report.read_bytes())
    original=json.loads(actual_previous.read_bytes())
    old_delivery,new_delivery=(_sha(root/RECEIPT_NAME) for root in (old,new))
    snapshots={old:inventory(old),new:inventory(new)}
    raw_inputs={file:_sha(file) for file in (note_path,plan_path,scratch_path,actual_report,actual_previous)}
    assert note["profil"]=="yerel-rota-duzeltme-notu-1"
    assert note["onceki_rota_sha256"]==raw_inputs[actual_previous] and note["rapor_sha256"]==raw_inputs[actual_report]
    assert note["onceki_teslim_sha256"]==old_delivery and note["sonraki_teslim_sha256"]==new_delivery
    assert covered["onceki"]["teslim_sha256"]==old_delivery and covered["sonraki"]["teslim_sha256"]==new_delivery
    assert note["yeni_oyuncu_dilimi"]==covered["oyuncu"]["sonraki_sahne"]=="p0001-giris"
    assert note["onceki_gecit"]["cikis"]["sahne"]==covered["oyuncu"]["onceki_sahne"]=="p0001-atolye"
    assert scratch["profil"]=="yerel-onaysiz-gecit-taslagi-1"
    assert scratch["not_sha256"]==raw_inputs[note_path] and scratch["teslim_sha256"]==new_delivery
    assert scratch["cikis"]["x"]=="168" and scratch["cikis"]["derinlik"]=="" and scratch["varis"]["ad"]==""
    assert "tasima" not in scratch and "baglantilar" not in scratch and "oyuncu" not in note
    assert plan["surum"]==1 and plan["calisma_sha256"]==new_delivery
    assert plan["oyuncu"]=={"paket":1,"kimlik":"rol-1","tasima":True}
    [corrected]=plan["baglantilar"]
    old_edge=original["baglantilar"][0]
    assert corrected["cikis"]=={"paket":1,"mekan":"giris","ad":"Düzeltilmiş çıkış","x_cm":168,"derinlik_cm":189}
    assert corrected["varis"]=={"paket":2,"mekan":"giris","ad":"Düzeltilmiş varış","x_cm":-172,"derinlik_cm":191}
    for ending in ("cikis","varis"):
        assert corrected[ending]["x_cm"]!=old_edge[ending]["x_cm"]
        assert corrected[ending]["derinlik_cm"]!=old_edge[ending]["derinlik_cm"]
    assert len({digest for digest in raw_inputs.values()})==len(raw_inputs)

    runner=[sys.executable,"-B",str(SCRIPTS/"story_project_connector.py"),"uret"]
    def command(root,digest,file,approved,target):
        return [*runner,"--calisma",str(root),"--teslim-onayi",digest,"--plan",str(file),
                "--onay",approved,"--cikti",str(target),"--godot",godot]
    for label,source,approved,studio,delivery in (
        ("not-uretemez",note_path,raw_inputs[note_path],new,new_delivery),
        ("yarim-taslak-uretemez",scratch_path,raw_inputs[scratch_path],new,new_delivery),
        ("eski-rota-yeni-teslimde-yok",actual_previous,raw_inputs[actual_previous],new,new_delivery),
        ("eski-onayla-yeni-gecit-yok",plan_path,raw_inputs[actual_previous],new,new_delivery),
        ("yeni-rota-eski-teslimde-yok",plan_path,raw_inputs[plan_path],old,old_delivery),
    ):
        rejected=output/label
        run(command(studio,delivery,source,approved,rejected),output,label,exit_code=1,proof="Paket geçidi hazırlanamadı")
        assert not rejected.exists()

    accepted=output/"onayli-ayri-gecit"
    run(command(new,new_delivery,plan_path,raw_inputs[plan_path],accepted),output,"duzeltilmis-uret")
    assert (accepted/"gecit-onayli.json").read_bytes()==plan_path.read_bytes()
    mapping=json.loads((accepted/"gecit-inceleme.json").read_bytes())["baglanti"]
    assert mapping["cikis"]["scene"]=="p0001-giris" and mapping["varis"]["scene"]=="p0002-giris"
    assert mapping["cikis"]["origin"]==[1.68,.16,1.89] and mapping["varis"]["origin"]==[-1.72,.16,1.91]
    assets=inventory(accepted)
    run([godot,"--headless","--path",str(accepted),"--script","res://verify.gd"],output,"gercek-gecis",
        proof="AURA_GODOT_OK: 2 farklı özgün paket dilimi, 1 onaylı eşik")
    assert inventory(accepted)==assets
    for folder,before in snapshots.items():
        assert inventory(folder)==before
    assert all(_sha(path)==digest for path,digest in raw_inputs.items())
    print("AURA_EXPLICIT_ROUTE_CORRECTION_OK:",raw_inputs[note_path],raw_inputs[scratch_path],raw_inputs[plan_path],
          len(snapshots[old]),len(snapshots[new]),len(assets),"immutable original and review files.")


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--notlar",type=Path,required=True)
    cli.add_argument("--secimler",type=Path,required=True)
    cli.add_argument("--etki",type=Path,required=True)
    cli.add_argument("--onceki",type=Path,required=True)
    cli.add_argument("--sonraki",type=Path,required=True)
    cli.add_argument("--cikti",type=Path,required=True)
    cli.add_argument("--godot",default="godot")
    args=cli.parse_args()
    args.cikti.mkdir(mode=0o700,exist_ok=False)
    verify(args.notlar,args.secimler,args.etki,args.onceki,args.sonraki,args.cikti,args.godot)


if __name__=="__main__":
    main()
