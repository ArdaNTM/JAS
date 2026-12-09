"""Prove the shipped contact-sheet command with Blender and original local assets."""
from __future__ import annotations

import argparse
import hashlib
from pathlib import Path
import shutil
import subprocess
import sys

SCRIPTS=Path(__file__).resolve().parents[1]/"scripts"
sys.path.insert(0,str(SCRIPTS))
from story_portrait_review_sheets import RECEIPT, SHEET, VIEWS, select, verify_receipt
from story_portrait_review_sheets_png import HEIGHT, WIDTH, SHEET_WIDTH, SHEET_HEIGHT, read_rgb


def digest(path: Path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def command(arguments,marker):
    result=subprocess.run([sys.executable,"-B",str(SCRIPTS/"story_portrait_review_sheets.py"),*arguments],
                          stdin=subprocess.DEVNULL, capture_output=True, encoding="utf-8",timeout=170)
    if result.returncode or marker not in result.stdout:
        raise RuntimeError(f"Portre inceleme girişi başarısız: {result.stderr[-500:]}")
    return result.stdout


def silhouettes(rows):
    background=rows[0][:3]
    front={}
    for y,row in enumerate(rows):
        visible=[x for x in range(WIDTH) if max(abs(a-b) for a,b in
                 zip(background,row[x*3:x*3+3],strict=True))>49]
        if visible:
            front[y]=set(visible)
    return front


def angles(maps):
    front,near_left,near_right,left,right,form=maps
    # Require visibly different left and right contours and preserve similar
    # silhouette area when changing only first photograph's lighting rig.
    dense=lambda mask: {(y,x) for y,xs in mask.items() for x in xs}
    base,diff=dense(front),dense(form)
    if not base or len(base&diff)/len(base|diff)<.90:
        raise AssertionError("Aynı ön kadraj ışık değişince biçim veya merkez kaybetti.")
    ratio=lambda mask: len(dense(mask))/(WIDTH*HEIGHT)
    if not all(.20<ratio(mask)<.70 for mask in maps):
        raise AssertionError("Beklenmedik boş, fazla küçük veya tam kare kaplayan portre.")
    if (len(dense(left)^dense(right))<WIDTH*9 or
        len(dense(near_left)^dense(near_right))<WIDTH*6):
        raise AssertionError("Karşılıklı açılar aynı gerçek portre konturunu kopyaladı.")


def verify_native(package:Path,story:Path,actor:str,dest:Path,engine:str):
    approval=digest(package/"manifest.json")
    picked=select(package,actor,approval,story)
    before={path:digest(path) for path in picked.paths}
    dest.mkdir()
    folder=dest/"ilk"
    output=command(["uret","--paket",str(package),"--karakter",actor,
                    "--bildirim-onayi",approval,"--oyku",str(story),
                    "--cikti",str(folder),"--blender",engine],
                   "Yerel portre inceleme makbuzu (SHA-256)")
    exact=digest(folder/RECEIPT)
    if exact not in output:
        raise AssertionError("Komutun onay izi teslim edilen makbuzu göstermiyor.")
    hashes=verify_receipt(folder,exact)
    frames=[read_rgb((folder/name).read_bytes(),WIDTH,HEIGHT) for _,name,_,_ in VIEWS]
    angles([silhouettes(rows) for rows in frames])
    page=read_rgb((folder/SHEET).read_bytes(),SHEET_WIDTH,SHEET_HEIGHT)
    for i,photo in enumerate(frames):
        x,y=12+i%3*332,12+i//3*332
        if [row[3*x:3*(x+WIDTH)] for row in page[y:y+HEIGHT]]!=photo:
            raise AssertionError("Levhadaki kare, ayrı kaydedilen kamera çıktısından farklı.")
    moved=dest/"yeniden-acilan"
    folder.rename(moved)
    command(["dogrula","--inceleme",str(moved),"--makbuz-onayi",exact],"Blender açılmadan doğrulandı")
    if any(digest(path)!=old for path,old in before.items()) or hashes["kaynak"]!=picked.provenance:
        raise AssertionError("Asıl kaynak verisi değişti veya onay izi teslimde korunmadı.")
    print("AURA_PORTRE_LEVHASI_YEREL_OK",exact,str(moved),len(hashes["kareler"]),"özgün sabit açılı kare")


def main():
    parser=argparse.ArgumentParser(description="Gerçek yerel Blender portre incelemesini doğrula.")
    parser.add_argument("--paket",type=Path,required=True)
    parser.add_argument("--oyku",type=Path,required=True)
    parser.add_argument("--karakter",required=True)
    parser.add_argument("--cikti",type=Path,required=True)
    parser.add_argument("--blender",default="blender")
    args=parser.parse_args()
    blender=shutil.which(args.blender)
    if not blender:
        parser.exit(2,"Mevcut yerel Blender gerekli; kurulum yapılmadı.\n")
    verify_native(args.paket.absolute(),args.oyku.absolute(),args.karakter,args.cikti.absolute(),blender)


if __name__=="__main__":
    main()
