"""Prove the old route, the exact audit, and a separately authored new route in real Godot."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

from verify_story_project_chain import inventory
from verify_story_project_roundtrip import SCRIPTS, _sha
from verify_story_role_scene_witness import run, vary
from story_cast_project import encode
from story_project_receipt import RECEIPT_NAME


def chosen_route(delivery: str, departure: str) -> dict:
    def at(packet, room, name, x):
        return {"paket":packet,"mekan":room,"ad":name,"x_cm":x,"derinlik_cm":190}
    return {"surum":1,"calisma_sha256":delivery,"oyuncu":{"paket":1,"kimlik":"rol-1","tasima":True},
            "baglantilar":[{"kimlik":"ilk-oda-gecidi","cikis":at(1,departure,"Başlangıç eşiği",165),
                            "varis":at(2,"giris","Gözlem eşiği",-165)}]}


def verify(inputs: Path, old: Path, new: Path, output: Path, godot: str) -> None:
    plan, edited=inputs/"kadro-390.json",inputs/"duzenlenen-kadro-390.json"
    role,premise=inputs/"roller-390.json",inputs/"kaynak-390.txt"
    source_files=(plan,edited,role,premise)
    for path in source_files:
        assert path.read_bytes()==path.with_name(path.name.replace("-390","-1280")).read_bytes()
    source_hashes={path:_sha(path) for path in source_files}
    original,changed=inventory(old),inventory(new)
    old_delivery,new_delivery=(_sha(root/RECEIPT_NAME) for root in (old,new))
    originals=output/"onceki-rota.json"
    originals.write_bytes(encode(chosen_route(old_delivery,"atolye")))
    witness=output/"rota-etki-raporu.json"
    audit=[sys.executable,"-B",str(SCRIPTS/"story_role_route_audit.py"),
        "--oyku",str(premise),"--oyku-onayi",source_hashes[premise],"--rol-plani",str(role),"--rol-onayi",source_hashes[role],
        "--onceki-plan",str(plan),"--onceki-kaynak-onayi",source_hashes[plan],
        "--onceki-studyo",str(old),"--onceki-teslim-onayi",old_delivery,
        "--sonraki-plan",str(edited),"--sonraki-kaynak-onayi",source_hashes[edited],
        "--sonraki-studyo",str(new),"--sonraki-teslim-onayi",new_delivery,
        "--rota",str(originals),"--rota-onayi",_sha(originals)]
    run([*audit,"--cikti",str(witness)],output,"rapor",proof="Eski rota yeni teslim için onaylanmadı.")
    result=json.loads(witness.read_bytes())
    assert result["rota_sha256"]==_sha(originals) and result["rota_surumu"]==1
    assert result["oyuncu"]=={"kimlik":"rol-1","onceki_sahne":"p0001-atolye","sonraki_sahne":"p0001-giris",
                            "ilk_dilimde":False,"varista_yinelenir":False}
    [edge]=result["gecitler"]
    assert edge["cikis"]["sahne"]=="p0001-atolye" and "kadro-degisti" in edge["cikis"]["bulgular"]
    assert edge["varis"]["sahne"]=="p0002-giris" and edge["varis"]["onceki_duzen"]=="entry"
    assert edge["varis"]["sonraki_duzen"]=="roof" and "duzen-degisti" in edge["varis"]["bulgular"]
    assert "rol-1" in edge["cikis"]["onceki_kadro"] and "rol-1" not in edge["cikis"]["sonraki_kadro"]
    assert result["gozlem_kisileri"]==result["karar_dayanaklari"]==[]
    connector=[sys.executable,"-B",str(SCRIPTS/"story_project_connector.py"),"uret"]
    def export(root,digest,route,target):
        return [*connector,"--calisma",str(root),"--teslim-onayi",digest,"--plan",str(route),
                "--onay",_sha(route),"--cikti",str(target),"--godot",godot]
    old_route=output/"onceki-oyun"
    run(export(old,old_delivery,originals,old_route),output,"onceki-uret")
    run([godot,"--headless","--path",str(old_route),"--script","res://verify.gd"],output,"gercek-onceki-gecis",
        proof="AURA_GODOT_OK: 2 farklı özgün paket dilimi, 1 onaylı eşik")
    rejected=output/"otomatik-aktarim-yok"
    run(export(new,new_delivery,originals,rejected),output,"eski-onay-reddi",exit_code=1,proof="orijinal Godot teslim makbuzuna")
    assert not rejected.exists()

    hand_edit=output/"ayri-yeni-rota.json"
    hand_edit.write_bytes(encode(chosen_route(new_delivery,"giris")))
    reapproved=output/"yeni-oyun"
    run(export(new,new_delivery,hand_edit,reapproved),output,"ayri-yeni-uret")
    run([godot,"--headless","--path",str(reapproved),"--script","res://verify.gd"],output,"gercek-yeni-gecis",
        proof="AURA_GODOT_OK: 2 farklı özgün paket dilimi, 1 onaylı eşik")
    assert (old_route/"gecit-onayli.json").read_bytes()==originals.read_bytes()
    assert (reapproved/"gecit-onayli.json").read_bytes()==hand_edit.read_bytes()

    mismatches=[
      ("rota-izi",vary(audit,"--rota-onayi","0"*64),"planı onay izi"),
      ("onceki-studyo",vary(audit,"--onceki-studyo",str(new)),"Teslim makbuzu"),
      ("sonraki-kaynak",vary(audit,"--sonraki-kaynak-onayi",source_hashes[plan]),"Proje kaynak onayı"),
      ("ayri-rol",vary(audit,"--rol-onayi","1"*64),"Ayrı rol planı"),
    ]
    edited_old=output/"onceki-yeni-etiket.json"
    draft=chosen_route(old_delivery,"atolye")
    draft["baglantilar"][0]["cikis"]["ad"]="Ayrı bir eşik"
    edited_old.write_bytes(encode(draft))
    mismatches.append(("rota-degisti",vary(audit,"--rota",str(edited_old)),"planı onay izi"))
    for label,failed,diagnostic in mismatches:
        missing=output/(label+".json")
        run([*failed,"--cikti",str(missing)],output,label,exit_code=1,proof=diagnostic)
        assert not missing.exists()
    digest=_sha(witness)
    run([*audit,"--cikti",str(witness)],output,"rapora-yazma",exit_code=1,proof="raporu yazılmadı")
    assert _sha(witness)==digest
    assert inventory(old)==original and inventory(new)==changed
    assert all(_sha(path)==digest for path,digest in source_hashes.items())
    print("AURA_STORY_ROUTE_AUDIT_OK:",digest,len(original),len(changed),"original native files unchanged.")


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--tarayici",type=Path,required=True)
    cli.add_argument("--onceki",type=Path,required=True)
    cli.add_argument("--sonraki",type=Path,required=True)
    cli.add_argument("--cikti",type=Path,required=True)
    cli.add_argument("--godot",default="godot")
    args=cli.parse_args()
    args.cikti.mkdir(mode=0o700,exist_ok=False)
    verify(args.tarayici.absolute(),args.onceki.absolute(),args.sonraki.absolute(),args.cikti.absolute(),args.godot)


if __name__=="__main__":
    main()
