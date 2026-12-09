"""Checked-in original 3-room V4 native observation and save/load acceptance."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from verify_story_project_chain import build_workspace, inventory, make_chain
from verify_story_project_roundtrip import CORE, SCRIPTS, _local, _sha
from story_cast_project import encode
from story_project_receipt import RECEIPT_NAME


def observations_plan(workspace: Path) -> dict:
    route=make_chain(workspace)
    route["surum"]=4
    scenes=[
        ("oda-1",((-75,"Kenar notu","Defterin kenarındaki iki çizgiyi not et.","kisi-4","defter"),
                  (75,"Okuma merceği","İnce çizginin dıştaki ölçü olduğunu gözle.",None,"mercek"))),
        ("oda-4",((-75,"Renk izleri","Üç numunenin rengi aynı yönde.","kisi-13","numune"),
                  (0,"Yedek defter","İkinci sayfada avluya ait iki ölçü var.",None,"defter"),
                  (75,"Tezgâh merceği","Son işaret merceğin altında belirgin.",None,"mercek"))),
        ("oda-7",((0,"Son örnek","Gözlem güvenli yerde sona eriyor.",None,"numune"),)),
    ]
    route["ipuclari"]=[{"paket":i,"mekan":room,"gozlemler":[{"ad":label,"metin":clue,"x_cm":x,
         "derinlik_cm":145,"karakter":resident,"tur":shape} for x,label,clue,resident,shape in observations]}
        for i,(room,observations) in enumerate(scenes,1)]
    return route


def decision_plan(workspace: Path) -> dict:
    route=observations_plan(workspace)
    route["surum"]=5
    decisions=(
        ("İlk çizgi hangi kaynaktan okunur?",("Yerel defter","Rastgele kutu"),0,
         "Kutuda çizginin dayanağı yok. Defterdeki gözlemini düşün.",
         "Defterin kenar notu çizgiyi doğruluyor; sonraki eşik açık."),
        ("Numunelerin yönünü ne doğrular?",("Pencerenin ışığı","Tezgâh merceği"),1,
         "Işık tek başına yeterli değil. Mercekteki çizgiyi hatırla.",
         "Tezgâh merceği son çizgiyi doğruluyor; eşik açık."),
        ("Son kayıt nerede saklanmalı?",("Uzak geçit","Onaylı çalışma defteri"),1,
         "Uzak geçide ait bir dayanak yok. Son örneği hatırla.",
         "Son örnek kaydı çalışma defterinde doğrulandı."),
    )
    for group,(question,choices,right,retry,accept) in zip(route["ipuclari"],decisions,strict=True):
        group["karar"]={"soru":question,"secenekler":list(choices),"dogru":right,
                        "yanlis_yanit":retry,"dogru_yanit":accept}
    return route


def branch_plan(workspace: Path) -> dict:
    route=decision_plan(workspace)
    route["surum"]=6
    for i,group in enumerate(route["ipuclari"]):
        earlier=route["ipuclari"][0]
        basic=group.pop("karar")
        group["karar"]={"soru":basic["soru"],"secenekler":basic["secenekler"],
            "sonuclar":[f"{i+1}. mekânın kaydı ilk gözlem yoluyla devam eder.",
                        f"{i+1}. mekânın kaydı ikinci gözlem yoluyla devam eder."],
            "hatirla":None if i==0 else {"paket":earlier["paket"],"mekan":earlier["mekan"],
                "yanitlar":[f"{i+1}. mekânda ilk defter tercihinin etkisi anılıyor.",
                            f"{i+1}. mekânda ikinci numune tercihinin etkisi anılıyor."]}}
    return route


def verify(workspace: Path, output: Path, godot: str, selected: Path|None=None,decisions=False,branches=False) -> None:
    initial=inventory(workspace)
    source_sha=_sha(workspace/RECEIPT_NAME)
    command=[sys.executable,"-B",str(SCRIPTS/"story_project_connector.py"),"uret",
             "--calisma",str(workspace),"--teslim-onayi",source_sha,"--godot",godot]
    plan=branch_plan(workspace) if branches else decision_plan(workspace) if decisions else observations_plan(workspace)
    source=output/"gözlemler.json"
    if selected is not None:
        source=selected
        approved=json.loads(source.read_bytes())
        assert approved["surum"]==(6 if branches else 5 if decisions else 4) and approved["calisma_sha256"]==source_sha
        assert [len(g["gozlemler"]) for g in approved["ipuclari"]]==[2,3,1]
    else:
        source.write_bytes(encode(plan))
    exported=output/"oyun"
    _local([*command,"--plan",str(source),"--onay",_sha(source),"--cikti",str(exported)],output,100)
    assert (exported/"gecit-onayli.json").read_bytes()==source.read_bytes()
    staged=inventory(exported)
    for key,digest in staged.items():
        if key.startswith(("karakterler/","mekanlar/")):assert initial[key]==digest
    with tempfile.TemporaryDirectory(prefix="yalniz-deneme-profili-",dir=output) as temp:
        env={**os.environ,"HOME":temp,"XDG_DATA_HOME":temp+"/data","XDG_CONFIG_HOME":temp+"/config",
             "XDG_CACHE_HOME":temp+"/cache","APPDATA":temp+"/appdata","LOCALAPPDATA":temp+"/localappdata"}

        def run(folder,script,args,tag,code,proof):
            result=subprocess.run([godot,"--headless","--path",str(folder),"--script",script,*args],
                                  env=env,capture_output=True,encoding="utf-8",timeout=75)
            prose=result.stdout+result.stderr
            (output/(tag+".log")).write_text(prose,encoding="utf-8")
            assert result.returncode==code and proof in prose and "SCRIPT ERROR:" not in prose,prose

        run(exported,"res://verify.gd",[],"rota",0,"AURA_PROJECT_STORY_CLUES_OK: 6")
        if decisions or branches:
            assert "AURA_PROJECT_STORY_CHOICES_OK: 3" in (output/"rota.log").read_text(encoding="utf-8")
        if branches:
            assert "AURA_PROJECT_STORY_BRANCH_OK: birinci dal" in (output/"rota.log").read_text(encoding="utf-8")
            run(exported,"res://verify.gd",["--","branch-two"],"rota-ikinci-dal",0,
                "AURA_PROJECT_STORY_BRANCH_OK: ikinci dal")
        recovery=str(CORE/"tests/verify_story_project_clue_checkpoint_godot.gd")
        for mode in ("save","resume"):
            run(exported,recovery,["--",mode],mode,0,f"AURA_PROJECT_STORY_RESUME_OK: {mode}")
        assert not any(file.suffix in (".save",".part") for file in Path(temp).rglob("*") if file.is_file())
        edits=[
            ("şekil",lambda data:data["ipuclari"][1]["gozlemler"][2].update(tur="numune")),
            ("sıra",lambda data:data["ipuclari"][1]["gozlemler"].reverse()),
            ("metin",lambda data:data["ipuclari"][1]["gozlemler"][2].update(metin="Onaylanmamış değişiklik")),
        ]
        if decisions:
            edits.extend([
                ("seçenek",lambda data:data["ipuclari"][1]["karar"]["secenekler"].reverse()),
                ("doğru",lambda data:data["ipuclari"][1]["karar"].update(
                    dogru=1-data["ipuclari"][1]["karar"]["dogru"])),
                ("yanıt",lambda data:data["ipuclari"][1]["karar"].update(dogru_yanit="Onaylanmamış yanıt")),
            ])
        if branches:
            edits.extend([
                ("sonuç",lambda data:data["ipuclari"][1]["karar"]["sonuclar"].reverse()),
                ("anı",lambda data:data["ipuclari"][1]["karar"]["hatirla"].update(onceki=2)),
                ("dayanak",lambda data:data["ipuclari"][1]["karar"]["hatirla"].update(paket=3)),
            ])
        for name,edit in edits:
            altered=output/("ret-"+name)
            shutil.copytree(exported,altered,ignore=shutil.ignore_patterns(".godot"))
            item=altered/"gecit-inceleme.json"
            dataset=json.loads(item.read_bytes())
            assert isinstance(dataset,dict)
            edit(dataset)
            item.write_bytes(encode(dataset))
            run(altered,"res://verify.gd",[],"ret-"+name,3,"Somut onaylı oda")
    assert inventory(workspace)==initial and inventory(exported)==staged
    print("AURA_PROJECT_OBSERVATIONS_OK:",_sha(source),source_sha,
          len(initial),"unchanged workspace files,",len(staged),"unchanged portable files.")


def main() -> None:
    cli=argparse.ArgumentParser()
    cli.add_argument("--cikti",type=Path,required=True)
    cli.add_argument("--calisma",type=Path)
    cli.add_argument("--plan",type=Path,help="Aynı örneğin tarayıcıdan seçilen kesin baytları.")
    cli.add_argument("--kararlar",action="store_true",help="Sürüm 5 kararlarını doğrula.")
    cli.add_argument("--dallar",action="store_true",help="Sürüm 6 öykü dallarını doğrula.")
    cli.add_argument("--godot",default="godot")
    args=cli.parse_args()
    args.cikti.mkdir(mode=0o700,exist_ok=False)
    if args.calisma is None:
        fresh=args.cikti/"test-oykusu"
        fresh.mkdir(mode=0o700)
        build_workspace(fresh)
        args.calisma=fresh/"studio"
    verify(args.calisma.absolute(),args.cikti.absolute(),args.godot,args.plan,args.kararlar,args.dallar)


if __name__=="__main__":
    main()
