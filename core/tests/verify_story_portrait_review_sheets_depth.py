"""Exact native local-depth verification including an unchanged contour relief."""
from __future__ import annotations

import argparse
from pathlib import Path
import shutil
import subprocess
import sys

from verify_story_portrait_review_sheets import digest

SCRIPTS=Path(__file__).resolve().parents[1]/"scripts"
sys.path.insert(0,str(SCRIPTS))
import story_portrait_review_sheets as single
import story_portrait_review_sheets_depth as review
import story_portrait_review_sheets_pair as pair
import story_portrait_review_sheets_silhouette as silhouette


def invoke(flags,phrase,code=0):
    result=subprocess.run([sys.executable,"-B",str(SCRIPTS/"story_portrait_review_sheets.py"),*flags],
                          capture_output=True,text=True,encoding="utf-8",stdin=subprocess.DEVNULL,timeout=185)
    if result.returncode!=code or phrase not in (result.stdout if code==0 else result.stderr):
        raise AssertionError(f"Yerel derinlik komutu beklenen sonucu vermedi: {result.stderr[-900:]}")
    return result.stdout


def observe(report,expected,raw_contour=None):
    views={entry["kimlik"]:entry for entry in report["gorunumler"]}
    assert len(views)==6
    front,form=views["on"],views["on-bicim"]
    assert front["veri"]["sha256"]==form["veri"]["sha256"] and front["goruntu"]["sha256"]==form["goruntu"]["sha256"]
    assert all(v["ortak"]==v["sabit"]+v["yaklasan"]+v["uzaklasan"] for v in views.values())
    if expected=="yanak-konturu-sabit":
        assert raw_contour is not None
        outline={entry["kimlik"]:entry for entry in raw_contour["gorunumler"]}
        assert all(outline["on"][part][key]==0 for part in ("bas","yuz") for key in ("eklenen","cikarilan"))
        assert 1600<=front["yaklasan"]<=1900 and front["uzaklasan"]==0 and 50<=front["en_yakin_q"]<=65
        assert front["yalniz_once"]==front["yalniz_sonra"]==0
        assert views["sol-uc-ceyrek"]["yaklasan"]>2000
        assert views["sag-profil"]["yaklasan"]==views["sag-profil"]["uzaklasan"]==0
    if expected=="sadece-sac-rengi":
        assert all(view["ortak"]>2000 and view["sabit"]==view["ortak"] and view["ortanca_q"]==0 and
                   view["yalniz_once"]==view["yalniz_sonra"]==view["yaklasan"]==view["uzaklasan"]==
                   view["en_yakin_q"]==view["en_uzak_q"]==0 for view in views.values())
    return [(kind,*([views[kind][key] for key in ("ortak","yaklasan","uzaklasan","en_yakin_q","en_uzak_q")]))
            for kind in views]


def proof(previous:Path,following:Path,story:Path,shared_path:Path,dest:Path,blender:str,expected:str,contour:Path|None):
    approval=digest(shared_path/pair.PAIR_RECEIPT)
    shared=pair.verify_pair(shared_path,approval)
    originals=review.pairs_inputs(shared,previous,following,story)
    original_hashes={entry:digest(entry) for selected in originals for entry in selected.paths}
    store=review.proof_inventory(shared_path)
    dest.mkdir()
    new=dest/"ilk"
    base=["--cift",str(shared_path),"--cift-onayi",approval]
    normal=["--once-paket",str(previous),"--sonra-paket",str(following)]
    checked=["derinlik-uret",*base,"--oyku",str(story),"--blender",blender]
    invoke([*checked,*normal,"--cikti",str(new)],"Yerel portre derinlik raporu (SHA-256)")
    checksum=digest(new/review.RECEIPT)
    recorded=review.verify(new,checksum,shared_path,approval)
    raw_contour=(silhouette.verify(contour,digest(contour/silhouette.RECEIPT),shared_path,approval)
                 if contour else None)
    if raw_contour:
        # The depth basis and preceding contour tool must cover the exact
        # same face ray set; only the classification of their depth differs.
        for prior,posterior in zip(raw_contour["gorunumler"],recorded["gorunumler"],strict=True):
            assert posterior["kimlik"]==prior["kimlik"]
            assert posterior["ortak"]==prior["yuz"]["ortak"]
            assert posterior["yalniz_once"]==prior["yuz"]["cikarilan"]
            assert posterior["yalniz_sonra"]==prior["yuz"]["eklenen"]
    native=observe(recorded,expected,raw_contour)
    target=dest/"tasindi"
    new.rename(target)
    offline=["derinlik-dogrula",*base,"--inceleme",str(target),"--rapor-onayi",checksum]
    invoke(offline,"Blender açılmadan doğrulandı.")
    assert original_hashes=={entry:digest(entry) for entry in original_hashes}
    assert review.proof_inventory(shared_path)==store
    shortcut=["--once-paket",str(following),"--sonra-paket",str(previous)]
    refused=dest/"sira-ters"
    invoke([*checked,*shortcut,"--cikti",str(refused)],"bildirimi onayı",2)
    assert not refused.exists()
    print("AURA_PORTRE_DERINLIK_YEREL_OK",expected,checksum,native,str(target),flush=True)


def main():
    parser=argparse.ArgumentParser(description="Gerçek Blender portre derinliğini değişmeyen siluetle doğrula.")
    parser.add_argument("--once",type=Path,required=True)
    parser.add_argument("--sonra",type=Path,required=True)
    parser.add_argument("--oyku",type=Path,required=True)
    parser.add_argument("--cift",type=Path,required=True)
    parser.add_argument("--siluet",type=Path)
    parser.add_argument("--cikti",type=Path,required=True)
    parser.add_argument("--beklenen",choices=("yanak-konturu-sabit","sadece-sac-rengi"),required=True)
    parser.add_argument("--blender",default="blender")
    args=parser.parse_args()
    blender=shutil.which(args.blender)
    if not blender:
        parser.exit(2,"Mevcut yerel Blender gerekli; kurulum yapılmadı.\n")
    proof(args.once.absolute(),args.sonra.absolute(),args.oyku.absolute(),args.cift.absolute(),args.cikti.absolute(),
          blender,args.beklenen,args.siluet.absolute() if args.siluet else None)


if __name__=="__main__":
    main()
