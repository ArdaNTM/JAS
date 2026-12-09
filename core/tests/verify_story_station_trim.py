"""Native acceptance of exact Chromium receipts, editable Blender and playable Godot."""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from verify_story_project_diamond import story_diamond
from verify_story_project_chain import inventory
from verify_story_project_roundtrip import CORE, SCRIPTS, _sha
from story_cast_project import encode
from story_godot_export import read_package
from story_narrative_review import parse_story
from story_station_trim_plan import SOURCE, read_trim


def checked(cmd,output,label,token,*,code=0,timeout=240,env=None):
    process=subprocess.run(cmd,capture_output=True,encoding="utf-8",timeout=timeout,env=env)
    merged=process.stdout+process.stderr
    (output/(label+".log")).write_text(merged,encoding="utf-8")
    assert process.returncode==code and token in merged and "SCRIPT ERROR:" not in merged,merged[-3900:]


def native(args):
    asset=Path(args.fixture).resolve(strict=True)
    evidence=Path(args.browser).resolve(strict=True)
    output=Path(args.cikti).absolute()
    output.mkdir(exist_ok=False)
    initial=inventory(asset/"studio")
    indexes=asset/"plans"
    packet=indexes/"kadro-0001.json"
    old_story_sha=_sha(packet)
    records={"temel":None,**{mode:evidence/f"{mode}-390.json" for mode in ("oymali","yivli")}}
    wanted={"temel":0,"oymali":38,"yivli":59}
    room_checks=parse_story(packet.read_bytes())["locations"]
    old_route=output/"eski-rota.json"
    old_route.write_bytes(encode(story_diamond(asset/"studio")))
    python=[sys.executable,"-B"]
    narrative=[*python,str(SCRIPTS/"story_narrative_review.py")]
    connector=[*python,str(SCRIPTS/"story_project_connector.py")]
    def one(name):
        trim=records[name]
        output_pack=output/name
        flags=["--plan",str(packet)]
        trim_digest="-"
        if trim:
            assert trim.read_bytes()==(evidence/f"{name}-1280.json").read_bytes()
            plan,raw,trim_digest=read_trim(trim,room_checks,old_story_sha)
            assert plan["mekan"]=="oda-1"
            suffix=["--peron-kaplama-plani",str(trim)]
            checked([*narrative,"goster",*flags,*suffix],output,name+"-goster",trim_digest)
            checked([*narrative,"uret",*flags,"--onay",old_story_sha,"--ayrintili-mekan",*suffix,
                     "--peron-kaplama-onayi","0"*64,"--cikti",str(output/(name+"-onay-red"))],
                     output,name+"-onay-red","Kaplama onay izi dosyayla eşleşmiyor.",code=1)
            assert not (output/(name+"-onay-red")).exists()
            checked([*narrative,"uret",*flags,"--onay",old_story_sha,*suffix,"--peron-kaplama-onayi",trim_digest,
                     "--cikti",str(output/(name+"-ayrinti-red"))],
                     output,name+"-ayrinti-red","Kaplama için ayrıntılı mekân",code=1)
            assert not (output/(name+"-ayrinti-red")).exists()
            flags.extend([*suffix,"--peron-kaplama-onayi",trim_digest])
        checked([*narrative,"uret",*flags,"--onay",old_story_sha,"--ayrintili-mekan",
                 "--blender",args.blender,"--cikti",str(output_pack)],output,name+"-blender","Onaylı 3B öykü paketi hazır.")
        if trim: assert (output_pack/SOURCE).read_bytes()==trim.read_bytes()
        else: assert not (output_pack/SOURCE).exists()
        project=output/(name+"-godot")
        packages=[]
        for i in range(1,4):
            path=output_pack if i==1 else asset/f"meshes-{i}"
            packages.extend(["--paket",f"{i}:{_sha(path/'manifest.json')}={path}"])
        checked([*python,str(SCRIPTS/"story_project_godot.py"),"--plan",str(asset/"story.json"),"--onay",_sha(asset/"story.json"),
                 "--dizin",str(indexes),"--cikti",str(project),"--godot",args.godot,*packages],
                 output,name+"-aktarim","Düzenlenebilir Godot projesi doğrulandı")
        blender_report=output/(name+"-blender.json")
        checked([args.blender,"-b","-t","2","--factory-startup","--disable-autoexec",str(output_pack/"mekan-oda-1.blend"),
                 "--python-exit-code","1","--python",str(CORE/"tests/verify_story_station_trim_blender.py"),
                 "--",str(blender_report),str(wanted[name]),trim_digest,
                 str(output/(name+".png")) if args.render else "-"],
                output,name+"-kaynak","AURA_EDITABLE_STATION_TRIM_OK",timeout=270)
        godot_report=output/(name+"-godot.json")
        checked([args.godot,"--headless","--path",str(project),"--script",str(CORE/"tests/verify_story_station_trim_godot.gd"),
                 "--",str(godot_report),str(wanted[name]),trim_digest],output,name+"-sahne",f"AURA_NATIVE_STATION_TRIM_OK: {wanted[name]}")
        new_plan=output/(name+"-rota.json")
        new_plan.write_bytes(encode(story_diamond(project)))
        new_route=json.loads(new_plan.read_bytes())
        old=json.loads(old_route.read_bytes())
        assert {k:v for k,v in old.items() if k!="calisma_sha256"}=={k:v for k,v in new_route.items() if k!="calisma_sha256"}
        game=output/(name+"-oyun")
        approval=["--calisma",str(project),"--teslim-onayi",new_route["calisma_sha256"],"--godot",args.godot]
        checked([*connector,"uret",*approval,"--plan",str(new_plan),"--onay",_sha(new_plan),"--cikti",str(game)],
                output,name+"-rota","Ayrı geçit incelemesi doğrulandı")
        checked([*connector,"uret",*approval,"--plan",str(old_route),"--onay",_sha(old_route),"--cikti",str(output/(name+"-rota-red"))],
                output,name+"-rota-red","teslim",code=1)
        with tempfile.TemporaryDirectory() as isolated:
            env={**os.environ,"HOME":isolated,"XDG_DATA_HOME":isolated+"/data","XDG_CONFIG_HOME":isolated+"/config"}
            for i,branch in enumerate(([],["--","branch-two"])):
                checked([args.godot,"--headless","--path",str(game),"--script","res://verify.gd",*branch],
                        output,name+f"-dal-{i}",f"AURA_STORY_DIAMOND_OK: {i}",env=env)
        return json.loads(blender_report.read_bytes()),json.loads(godot_report.read_bytes())

    with ThreadPoolExecutor(max_workers=3) as pool:
        results=dict(zip(records,pool.map(one,records)))
    baseline,godot=results["temel"]
    for mode in ("oymali","yivli"):
        edited,packed=results[mode]
        assert edited["base"]==baseline["base"] and packed["unchanged"]==godot["unchanged"] and packed["collision"]==godot["collision"]
        assert all((output/mode/f"mekan-oda-{i}.glb").read_bytes()==(output/"temel"/f"mekan-oda-{i}.glb").read_bytes() for i in (2,3))
    # Exchange actual independently baked GLB bytes and their file record only.
    test=output/"uyusmayan-kaplama"
    live=output/"oymali"; other=output/"yivli"
    shutil.copytree(live,test,copy_function=os.link)
    for name in ("mekan-oda-1.glb","manifest.json"):(test/name).unlink()
    (test/"mekan-oda-1.glb").write_bytes((other/"mekan-oda-1.glb").read_bytes())
    original=json.loads((live/"manifest.json").read_bytes())
    original["locations"][0]["files"]["glb"]=json.loads((other/"manifest.json").read_bytes())["locations"][0]["files"]["glb"]
    (test/"manifest.json").write_bytes(encode(original))
    try: read_package(test)
    except ValueError as denial: assert "Kaplama doğrulanamadı" in str(denial)
    else: raise AssertionError("Farklı onaylı başka geometri aynı plan altında açıldı.")
    assert initial==inventory(asset/"studio")
    print("AURA_STATION_TRIM_ACCEPTANCE_OK:",wanted,"same walk volume / actor placement, both V7 branches, two exact Browser sources")


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fixture",required=True)
    parser.add_argument("--browser",required=True)
    parser.add_argument("--cikti",required=True)
    parser.add_argument("--blender",default="blender")
    parser.add_argument("--godot",default="godot")
    parser.add_argument("--render",action="store_true")
    native(parser.parse_args())
