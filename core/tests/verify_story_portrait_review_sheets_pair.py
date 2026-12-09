"""Repeat the actual local Blender common-camera proof without synthetic images."""
from __future__ import annotations

import argparse
from pathlib import Path
import shutil
import subprocess
import sys

from verify_story_portrait_review_sheets import digest, silhouettes

SCRIPTS=Path(__file__).resolve().parents[1]/"scripts"
sys.path.insert(0,str(SCRIPTS))
import story_portrait_review_sheets as single
import story_portrait_review_sheets_pair as pair
from story_portrait_review_sheets_png import HEIGHT, WIDTH, read_rgb


def command(arguments,marker):
    process=subprocess.run([sys.executable,"-B",str(SCRIPTS/"story_portrait_review_sheets.py"),*arguments],
                           stdin=subprocess.DEVNULL,capture_output=True,encoding="utf-8",timeout=315)
    if process.returncode or marker not in process.stdout:
        raise RuntimeError(f"Ortak kadraj girişinde hata: {process.stderr[-700:]}")
    return process.stdout


def points(data):
    return {(x,y) for y,xs in silhouettes(data).items() for x in xs}


def silhouette_bounds(mask):
    return (min(x for x,_ in mask),max(x for x,_ in mask),min(y for _,y in mask),max(y for _,y in mask))


def measure_images(root,fixture_shape):
    figures=[]
    for edition,_ in pair.PAIR_VIEWS:
        figures.append([read_rgb((root/edition/name).read_bytes(),WIDTH,HEIGHT) for _,name,_,_ in single.VIEWS])
    profiles=[]
    for frames in figures:
        masks=[points(frame) for frame in frames]
        assert all(.15*WIDTH*HEIGHT<len(mask)<.64*WIDTH*HEIGHT for mask in masks)
        front,form=masks[0],masks[-1]
        assert .90<len(front&form)/len(front|form)<=1.0, "Işık değişince kamera veya biçim oynamamalı."
        assert len(masks[3]^masks[4])>2000,"Karşılıklı sağ/sol aynı bakış açısı olmamalı."
        profiles.append(masks)
    variety=[]
    for left,right in zip(*profiles,strict=True):
        a,b=silhouette_bounds(left),silhouette_bounds(right)
        variety.append((a,b,round(len(left&right)/len(left|right),5)))
    if fixture_shape:
        # Original approved Ipek fixture: only the face profile guide and
        # corresponding geometry changed. Crown remains stable but the face
        # widens head-on and contracts in depth in both profile views.
        front_before,front_after,front_overlap=variety[0]
        assert abs(front_before[2]-front_after[2])<=2,"Ortak kadrajda saç tepesi yerinde kalmalı."
        assert front_after[1]-front_after[0]>front_before[1]-front_before[0]+12, "Yeni yüz genişliği gerçekten görünmeli."
        assert .74<front_overlap<.95,"Aynı ölçekli iki farklı yüz konturu bekleniyor."
        for left,right,overlap in (variety[3],variety[4]):
            assert right[1]-right[0]<left[1]-left[0]-12 and .72<overlap<.96, "Profildeki derinlik farkı gerçek olmalı."
    return variety


def verify(once:Path,sonra:Path,story:Path,actor:str,dest:Path,engine:str,known_fixture:bool):
    before_sha=digest(once/"manifest.json")
    after_sha=digest(sonra/"manifest.json")
    before=single.select(once,actor,before_sha,story)
    after=single.select(sonra,actor,after_sha,story)
    baseline={p:digest(p) for selected in (before,after) for p in selected.paths}
    dest.mkdir()
    folder=dest/"ilk"
    output=command(["cift-uret","--once-paket",str(once),"--once-bildirim-onayi",before_sha,
                    "--sonra-paket",str(sonra),"--sonra-bildirim-onayi",after_sha,"--karakter",actor,
                    "--oyku",str(story),"--cikti",str(folder),"--blender",engine],
                   "Ortak portre kadrajı makbuzu (SHA-256)")
    binding=digest(folder/pair.PAIR_RECEIPT)
    assert binding in output,"Aynı makbuz kullanıcının komut çıktısında yazılmalı."
    receipt=pair.verify_pair(folder,binding)
    for picked,(edition,_) in zip((before,after),pair.PAIR_VIEWS,strict=True):
        verified=single.verify_receipt(folder/edition,receipt[edition]["makbuz_sha256"])
        assert verified["kaynak"]==picked.provenance
        assert all(record["genislik"]==WIDTH and record["yukseklik"]==HEIGHT for record in verified["kareler"])
    measures=measure_images(folder,known_fixture)
    # Archived single verification remains available with the nested
    # original contract even after the whole paired package is moved.
    copy=dest/"tasindi"
    folder.rename(copy)
    command(["cift-dogrula","--inceleme",str(copy),"--makbuz-onayi",binding],"Blender açılmadan doğrulandı")
    command(["dogrula","--inceleme",str(copy/"once"),"--makbuz-onayi",receipt["once"]["makbuz_sha256"]],
            "Blender açılmadan doğrulandı")
    assert baseline=={p:digest(p) for p in baseline}
    print("AURA_PORTRE_CIFTI_YEREL_OK",binding,receipt["kadraj"]["olcek_um"],measures,str(copy),flush=True)


def main():
    parser=argparse.ArgumentParser(description="Gerçek Blender portre çiftinin ortak kamera ölçümünü doğrula.")
    parser.add_argument("--once",type=Path,required=True)
    parser.add_argument("--sonra",type=Path,required=True)
    parser.add_argument("--oyku",type=Path,required=True)
    parser.add_argument("--karakter",required=True)
    parser.add_argument("--cikti",type=Path,required=True)
    parser.add_argument("--blender",default="blender")
    parser.add_argument("--ince-koseli-ipek",action="store_true",help="İpek’in ince/köşeli özgün kaynak testi için ölçü farkını denetle.")
    args=parser.parse_args()
    blender=shutil.which(args.blender)
    if not blender:
        parser.exit(2,"Mevcut yerel Blender gerekli; kurulum yapılmadı.\n")
    verify(args.once.absolute(),args.sonra.absolute(),args.oyku.absolute(),args.karakter,
           args.cikti.absolute(),blender,args.ince_koseli_ipek)


if __name__=="__main__":
    main()
