"""Exact native proof: geometric difference and material-only negative fixture."""
from __future__ import annotations

import argparse
from pathlib import Path
import shutil
import subprocess
import sys

from verify_story_portrait_review_sheets import digest

SCRIPTS=Path(__file__).resolve().parents[1]/"scripts"
sys.path.insert(0,str(SCRIPTS))
import story_portrait_review_sheets_pair as pair
import story_portrait_review_sheets_silhouette as silhouette


def invoke(flags,phrase,code=0):
    result=subprocess.run([sys.executable,"-B",str(SCRIPTS/"story_portrait_review_sheets.py"),*flags],
                          capture_output=True,text=True,encoding="utf-8",stdin=subprocess.DEVNULL,timeout=185)
    if result.returncode!=code or phrase not in (result.stdout if code==0 else result.stderr):
        raise AssertionError(f"Yerel siluet komutu beklenen sonucu vermedi: {result.stderr[-900:]}")
    return result.stdout


def observe(report,expected):
    views={entry["kimlik"]:entry for entry in report["gorunumler"]}
    assert len(views)==6
    for layer in ("bas","yuz"):
        shape=views["on"][layer]
        shaded=views["on-bicim"][layer]
        assert shape["sha256"]==shaded["sha256"] and shape["bayt"]==shaded["bayt"],"Işık değişince geometrik piksel değişti."
        assert all(views[name][layer]["sha256"]!=shape["sha256"] for name in ("sol-profil","sag-profil"))
    if expected=="ipek-ince-koseli":
        front=views["on"]["bas"]
        assert front["eklenen"]>3000 and front["cikarilan"]<100
        assert front["sonra_kutu"][2]-front["sonra_kutu"][0]>front["once_kutu"][2]-front["once_kutu"][0]+12
        for key in ("sol-profil","sag-profil"):
            item=views[key]["bas"]
            assert item["cikarilan"]>3500 and item["eklenen"]<100
        front_face=views["on"]["yuz"]
        assert front_face["eklenen"]>3500 and front_face["cikarilan"]==0
    if expected=="sadece-sac-rengi":
        for view in views.values():
            for layer in ("bas","yuz"):
                info=view[layer]
                assert info["ortak"]>2000 and info["eklenen"]==info["cikarilan"]==0
                assert info["once_kutu"]==info["sonra_kutu"]
    return [(kind,*([views[kind]["bas"][key] for key in ("ortak","eklenen","cikarilan")]))
            for kind in views]


def proof(previous:Path,following:Path,story:Path,shared_path:Path,dest:Path,blender:str,expected:str):
    approval=digest(shared_path/pair.PAIR_RECEIPT)
    shared=pair.verify_pair(shared_path,approval)
    originals=silhouette.pairs_inputs(shared,previous,following,story)
    original_hashes={entry:digest(entry) for selected in originals for entry in selected.paths}
    store=silhouette.proof_inventory(shared_path)
    dest.mkdir()
    new=dest/"ilk"
    base=["--cift",str(shared_path),"--cift-onayi",approval]
    normal=["--once-paket",str(previous),"--sonra-paket",str(following)]
    checked=["siluet-uret",*base,"--oyku",str(story),"--blender",blender]
    invoke([*checked,*normal,"--cikti",str(new)],"Yerel portre siluet raporu (SHA-256)")
    checksum=digest(new/silhouette.RECEIPT)
    recorded=silhouette.verify(new,checksum,shared_path,approval)
    native=observe(recorded,expected)
    target=dest/"tasindi"
    new.rename(target)
    offline=["siluet-dogrula",*base,"--inceleme",str(target),"--rapor-onayi",checksum]
    invoke(offline,"Blender açılmadan doğrulandı.")
    assert original_hashes=={entry:digest(entry) for entry in original_hashes}
    assert silhouette.proof_inventory(shared_path)==store
    shortcut=["--once-paket",str(following),"--sonra-paket",str(previous)]
    refused=dest/"sira-ters"
    invoke([*checked,*shortcut,"--cikti",str(refused)],"bildirimi onayı",2)
    assert not refused.exists()
    # Existing archived pair each standalone component remains valid after
    # deriving the new report; no native authority has been changed.
    for edition,_ in pair.PAIR_VIEWS:
        invoke(["dogrula","--inceleme",str(shared_path/edition),"--makbuz-onayi",
                shared[edition]["makbuz_sha256"]],"Blender açılmadan doğrulandı.")
    print("AURA_PORTRE_SILUET_YEREL_OK",expected,checksum,native,str(target),flush=True)


def main():
    parser=argparse.ArgumentParser(description="Gerçek Blender portre siluetini ve rapor taşınmasını denetle.")
    parser.add_argument("--once",type=Path,required=True)
    parser.add_argument("--sonra",type=Path,required=True)
    parser.add_argument("--oyku",type=Path,required=True)
    parser.add_argument("--cift",type=Path,required=True)
    parser.add_argument("--cikti",type=Path,required=True)
    parser.add_argument("--beklenen",choices=("ipek-ince-koseli","sadece-sac-rengi"),required=True)
    parser.add_argument("--blender",default="blender")
    args=parser.parse_args()
    blender=shutil.which(args.blender)
    if not blender:
        parser.exit(2,"Mevcut yerel Blender gerekli; kurulum yapılmadı.\n")
    proof(args.once.absolute(),args.sonra.absolute(),args.oyku.absolute(),args.cift.absolute(),args.cikti.absolute(),
          blender,args.beklenen)


if __name__=="__main__":
    main()
