"""Feed exact approved browser portrait drafts into two real local Blender batches and Godot.

Neither source approvals nor older Godot projects are edited. Playback proof builds
a new project from the authored output; no browser downloads are opened as scripts.
"""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import tempfile

CORE=Path(__file__).resolve().parents[1]
SCRIPT=CORE/"scripts"
sys.path.insert(0,str(SCRIPT))
from story_cast_project import PROJECT_INDEX, validate_files, split
from story_godot_export import read_package
from story_portrait_plan import MAX_BYTES as PLAN_BYTES, parse_portraits
from story_portrait_options import MAX_BYTES as OPTIONS_BYTES, read_portrait_options


def regular(path:Path,limit:int) -> bytes:
    if not stat.S_ISREG(path.lstat().st_mode):
        raise ValueError(f"{path.name}: normal yerel dosya gerekli.")
    with path.open("rb") as record:
        data=record.read(limit+1)
    if not 0<len(data)<=limit:
        raise ValueError(f"{path.name}: boyut inceleme sınırı dışında.")
    return data


def sha(raw:bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def command(argv,log:Path,marker:bytes,*,reject:bool=False):
    with tempfile.TemporaryDirectory(prefix="profil-",dir=log.parent) as profile:
        isolated={**os.environ,"XDG_DATA_HOME":profile+"/data","XDG_CONFIG_HOME":profile+"/config",
                  "XDG_CACHE_HOME":profile+"/cache","PYTHONIOENCODING":"utf-8"}
        for k in ("XDG_DATA_HOME","XDG_CONFIG_HOME","XDG_CACHE_HOME"):
            Path(isolated[k]).mkdir()
        with log.open("xb") as output:
            result=subprocess.run(argv,stdin=subprocess.DEVNULL,stdout=output,stderr=subprocess.STDOUT,
                                  env=isolated,timeout=420)
    data=regular(log,12*1024**2)
    if bool(result.returncode)!=reject or marker not in data:
        raise RuntimeError(f"{log.name}: beklenmeyen yerel sonuç ({result.returncode}).")


def same_browser_bytes(evidence:Path,kind:str,batch:int,limit:int):
    small=regular(evidence/f"{kind}-{batch}-390.json",limit)
    large=regular(evidence/f"{kind}-{batch}-1280.json",limit)
    if small!=large:
        raise ValueError("Dar ve geniş ekranda aynı portre onayı beklenir.")
    return small


def proof(plans:Path,evidence:Path,output:Path,blender:str,godot:str) -> dict:
    if output.exists() or output.is_symlink() or any(output.resolve().is_relative_to(root.resolve()) for root in (plans,evidence)):
        raise ValueError("Üretim kanıtı ayrı, yeni bir klasöre yazılmalı.")
    project_source=plans/"proje-kaynagi-onayli.json"
    project_raw=regular(project_source,1024**2)
    project=split(project_raw)
    validate_files(project,plans)
    catalog_file=plans/PROJECT_INDEX
    index_raw=regular(catalog_file,4*1024**2)
    if [len(batch.document["characters"]) for batch in project.batches]!=[25,5]:
        raise ValueError("Özgün 30 karakterlik 25+5 inceleme kaynağı gerekli.")
    output.mkdir()
    python=[sys.executable,"-B"]
    narrative=str(SCRIPT/"story_narrative_review.py")
    def produce(batch):
        ordinal=batch.ordinal
        original=plans/batch.name
        original_raw=regular(original,32_768)
        if original_raw!=batch.raw:
            raise ValueError("Öykü paketi üretimden önce değişti.")
        chosen=batch.document["characters"]
        plan=same_browser_bytes(evidence,"portre",ordinal,PLAN_BYTES)
        options=same_browser_bytes(evidence,"secenek",ordinal,OPTIONS_BYTES)
        parsed=parse_portraits(plan,chosen)
        expected=[row["id"] for row in chosen]
        if [row["karakter"] for row in parsed["portreler"]]!=expected:
            raise ValueError("Bir tarayıcı portre planı onaylı kadronun tamamını taşımıyor.")
        case=output/f"paket-{ordinal}"
        case.mkdir()
        localplan=case/"portre.json"
        localoptions=case/"secenek.json"
        localplan.write_bytes(plan)
        localoptions.write_bytes(options)
        picked,_=read_portrait_options(localoptions,parsed,story_sha=batch.digest,portrait_sha=sha(plan),approved_sha=sha(options))
        if tuple(picked["yatay_bakis"])!=(expected[-1],):
            raise ValueError("Yalnız son, açıkça seçilen kişi için bakış denetimi beklenir.")
        common=["--plan",str(original),"--portre-plani",str(localplan),"--portre-secenekleri",str(localoptions)]
        command([*python,narrative,"goster",*common],case/"01-incele.log",sha(plan).encode())
        package=case/"blender"
        prefix=[*python,narrative,"uret",*common,"--onay",batch.digest,"--portre-onayi",sha(plan),"--blender",blender]
        if ordinal==1:
            rejected=case/"reddedilen"
            command([*prefix,"--portre-secenek-onayi","0"*64,"--cikti",str(rejected)],
                    case/"02-yanlis-iz.log","onay izi dosyayla eşleşmiyor".encode(),reject=True)
            if rejected.exists():
                raise AssertionError("Yanlış onay Blender çıktı klasörü oluşturmamalı.")
        command([*prefix,"--portre-secenek-onayi",sha(options),"--cikti",str(package)],
                case/"03-blender.log","Onaylı 3B öykü paketi hazır.".encode())
        manifest_bytes=regular(package/"manifest.json",64_000)
        manifest=json.loads(manifest_bytes)
        observed=[row["id"] for row in manifest["characters"]]
        if observed!=expected:
            raise AssertionError("Blender çıktısı bir kişiyi düşürdü veya sırasını değiştirdi.")
        result,_=read_package(package)
        for supplied,baked,native in zip(parsed["portreler"],manifest["characters"],result["characters"],strict=True):
            if (baked["local_portrait_plan"]!={"sha256":sha(plan),"plan":supplied}
                or native["haircraft"]["doku"]!=supplied["sac_dokusu"]
                or bool(native.get("eye_gaze"))!=(native["id"]==expected[-1])):
                raise AssertionError("Portre işçiliği veya tek onaylı seçenek gerçek GLB ile eşleşmedi.")
        if regular(original,32_768)!=original_raw or same_browser_bytes(evidence,"portre",ordinal,PLAN_BYTES)!=plan or (
            same_browser_bytes(evidence,"secenek",ordinal,OPTIONS_BYTES)!=options):
            raise AssertionError("Girdi üretim sırasında değişti.")
        return {"ordinal":ordinal,"count":len(expected),"actors":expected,"manifest":sha(manifest_bytes),"folder":package,
                "portrait":sha(plan),"options":sha(options)}
    with ThreadPoolExecutor(max_workers=2) as pool:
        batches=list(pool.map(produce,project.batches))
    args=[*python,str(SCRIPT/"story_project_godot.py"),"--plan",str(project_source),"--onay",project.digest,
          "--dizin",str(plans),"--godot",godot]
    for batch in batches:
        args.extend(["--paket",f"{batch['ordinal']}:{batch['manifest']}={batch['folder']}"])
    studio=output/"godot"
    command([*args,"--cikti",str(studio)],output/"04-godot-aktar.log","Düzenlenebilir Godot projesi doğrulandı".encode())
    raw=regular(studio/"aura-proje-dosyalari.json",600_000)
    command([*python,str(SCRIPT/"story_project_godot.py"),"--dogrula",str(studio),"--teslim-onayi",sha(raw)],
            output/"05-godot-makbuzu.log","Godot açılmadan".encode())
    command([godot,"--headless","--path",str(studio),"--script",str(CORE/"tests/verify_story_project_godot.gd")],
            output/"06-godot-kadro.log",b"AURA_PROJECT_GODOT_OK:")
    if (studio/"incoming").exists() or len(set(a for batch in batches for a in batch["actors"]))!=30:
        raise AssertionError("Bağımsız 30 karakterlik Godot projesi gerekli.")
    if regular(project_source,1024**2)!=project_raw or regular(catalog_file,4*1024**2)!=index_raw:
        raise AssertionError("Öykü onayı veya dizini değişti.")
    return {"karakter":30,"paketler":[{k:v for k,v in batch.items() if k not in ("folder","actors")} for batch in batches],
            "teslim_onayi":sha(raw),"sahne_dilimleri":json.loads(raw)["sahne_sayisi"]}


def main():
    parser=argparse.ArgumentParser(description="Tarayıcının 25+5 portresini Blender/Godot ile canlı süreçte doğrula.")
    parser.add_argument("--paketler",type=Path,required=True)
    parser.add_argument("--tarayici",type=Path,required=True)
    parser.add_argument("--cikti",type=Path,required=True)
    parser.add_argument("--blender",default="blender")
    parser.add_argument("--godot",default="godot")
    args=parser.parse_args()
    blender,godot=shutil.which(args.blender),shutil.which(args.godot)
    if not blender or not godot:
        parser.exit(2,"Mevcut yerel Blender ve Godot çalıştırıcıları gerekli.\n")
    try:
        result=proof(args.paketler.absolute(),args.tarayici.absolute(),args.cikti.absolute(),blender,godot)
    except (ValueError,TypeError,KeyError,OSError,RuntimeError,AssertionError,subprocess.SubprocessError) as error:
        parser.exit(2,f"{error}\n")
    print("AURA_PORTRAIT_BATCHES_OK:",json.dumps(result,ensure_ascii=False))


if __name__=="__main__":
    main()
