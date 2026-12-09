"""Exercise the actual production witness CLI, then both real Godot cast picker paths.

Uses the exact browser original/revision pair and independently produced Blender-origin studios.
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

from verify_story_project_chain import inventory
from verify_story_project_roundtrip import SCRIPTS, _sha
from story_cast_project import encode
from story_project_receipt import RECEIPT_NAME


def run(
    command: list[str], output: Path, label: str, *, exit_code: int = 0, proof: str = "", timeout: int = 100
) -> str:
    with tempfile.TemporaryDirectory(prefix="yalniz-tanik-denemesi-",dir=output) as temp:
        env = {**os.environ,"HOME":temp,"XDG_DATA_HOME":temp+"/data","XDG_CONFIG_HOME":temp+"/config",
               "XDG_CACHE_HOME":temp+"/cache","APPDATA":temp+"/appdata","LOCALAPPDATA":temp+"/localappdata"}
        completed = subprocess.run(command, env=env, capture_output=True, encoding="utf-8", timeout=timeout)
    report = completed.stdout + completed.stderr
    (output/(label+".log")).write_text(report,encoding="utf-8")
    assert completed.returncode==exit_code and proof in report and "SCRIPT ERROR:" not in report, report
    return report


def vary(arguments: list[str], flag: str, replacement: str) -> list[str]:
    cloned=arguments.copy()
    cloned[cloned.index(flag)+1]=replacement
    return cloned


def verify(inputs: Path, old: Path, new: Path, output: Path, godot: str) -> None:
    plan, edited = inputs/"kadro-390.json", inputs/"duzenlenen-kadro-390.json"
    role, premise = inputs/"roller-390.json", inputs/"kaynak-390.txt"
    sources = (plan, edited, role, premise)
    snapshot = {_path:_sha(_path) for _path in sources}
    for path in sources:
        assert path.read_bytes()==path.with_name(path.name.replace("-390","-1280")).read_bytes()
    old_state, new_state = inventory(old), inventory(new)
    final_actor = json.loads(edited.read_bytes())["characters"][-1]["id"]
    native = [sys.executable,"-B",str(SCRIPTS/"story_role_scene_witness.py"),
              "--oyku",str(premise),"--oyku-onayi",snapshot[premise],"--rol-plani",str(role),"--rol-onayi",snapshot[role],
              "--onceki-plan",str(plan),"--onceki-kaynak-onayi",snapshot[plan],"--onceki-studyo",str(old),
              "--onceki-teslim-onayi",_sha(old/RECEIPT_NAME),
              "--sonraki-plan",str(edited),"--sonraki-kaynak-onayi",snapshot[edited],"--sonraki-studyo",str(new),
              "--sonraki-teslim-onayi",_sha(new/RECEIPT_NAME),
              "--karakter","rol-1","--karakter",final_actor]
    witness = output/"aura-sahne-tanigi.json"
    run([*native,"--cikti",str(witness)],output,"tanik",proof="iki gerçek Godot teslimi eşleşti.")
    digest = _sha(witness)
    raw = json.loads(witness.read_bytes())
    first,last = raw["karakterler"]
    assert (first["kimlik"],last["kimlik"])==("rol-1",final_actor)
    assert (first["onceki"]["mekan"],first["sonraki"]["mekan"])==("atolye","giris")
    assert first["onceki"]["sahne"]=="p0001-atolye" and first["sonraki"]["sahne"]=="p0001-giris"
    assert last["onceki"]["ad"] != last["sonraki"]["ad"]
    assert last["sonraki"]["ad"]=="Bora Işıkçizgisi" and last["sonraki"]["duzen"]=="roof"
    assert raw["onceki"]["kadro_sha256"]==snapshot[plan] and raw["sonraki"]["kadro_sha256"]==snapshot[edited]
    for side,folder in (("onceki",old),("sonraki",new)):
        for actor in raw["karakterler"]:
            saved=actor[side]
            assert _sha(folder/"mekanlar"/(saved["sahne"]+".tscn"))==saved["sahne_sha256"]
            assert _sha(folder/"karakterler"/(actor["kimlik"]+".tscn"))==saved["karakter_sha256"]
        result = run([godot,"--headless","--path",str(folder),"--script",
            str(Path(__file__).with_name("verify_story_role_scene_witness_godot.gd")),"--",str(witness),side],
            output,"godot-"+side,proof=f"AURA_ROLE_WITNESS_NATIVE_OK: {side}")
        assert all(f"{actor['kimlik']}@{actor[side]['sahne']}" in result for actor in raw["karakterler"])

    second=output/"aura-ek-sahne-tanigi.json"
    run([*native[:-4],"--karakter","rol-2","--cikti",str(second)],output,"ek-tanik",
        proof="1 karakter için iki gerçek Godot teslimi eşleşti.")
    supplement=json.loads(second.read_bytes())
    assert supplement["onceki"]==raw["onceki"] and supplement["sonraki"]==raw["sonraki"]
    assert [row["kimlik"] for row in supplement["karakterler"]]==["rol-2"]
    for side,folder in (("onceki",old),("sonraki",new)):
        tested=run([godot,"--headless","--path",str(folder),"--script",
            str(Path(__file__).with_name("verify_story_role_scene_witness_godot.gd")),"--",str(second),side],
            output,"godot-ek-"+side,proof=f"AURA_ROLE_WITNESS_NATIVE_OK: {side}")
        assert "rol-2@p0001-atolye" in tested
    crossed=vary(vary(vary(vary(native,"--onceki-studyo",str(new)),"--onceki-teslim-onayi",_sha(new/RECEIPT_NAME)),
                              "--sonraki-studyo",str(old)),"--sonraki-teslim-onayi",_sha(old/RECEIPT_NAME))
    for label,failed,diagnostic in (
        ("eski-kaynak-izi",vary(native,"--sonraki-kaynak-onayi",snapshot[plan]),"Proje kaynak onayı"),
        ("eski-teslim-izi",vary(native,"--sonraki-teslim-onayi","0"*64),"Teslim makbuzu"),
        ("teslimler-capraz",crossed,"bu kadro kaynağı"),
        ("yabanci-rol",vary(native,"--karakter","rol-999"),"açık rollere ait geçerli"),
        ("yabanci-rol-izi",vary(native,"--rol-onayi","2"*64),"Ayrı rol planı onayı"),
        ("yinelenen-rol",[ *native,"--karakter","rol-1"],"birbirinden farklı"),
    ):
        rejected=output/(label+".json")
        run([*failed,"--cikti",str(rejected)],output,label,exit_code=1,proof=diagnostic)
        assert not rejected.exists()
    # Claiming a preserved role while changing its exact protected intent fails
    # before any studio is opened, even if the caller approves the altered bytes.
    forged = json.loads(edited.read_bytes())
    forged["characters"][0]["goal"] += " Yeni amaç."
    altered=output/"degisen-amac.json"
    altered.write_bytes(encode(forged))
    rejected=output/"amac-tanigi.json"
    changed=vary(vary(native,"--sonraki-plan",str(altered)),"--sonraki-kaynak-onayi",_sha(altered))
    run([*changed,"--cikti",str(rejected)],output,"amac-degisti",exit_code=1,proof="rolü veya amacı")
    assert not rejected.exists()
    run([*native,"--cikti",str(witness)],output,"mevcudu-ezme",exit_code=1,proof="Sahne tanığı yazılmadı")
    assert _sha(witness)==digest
    assert inventory(old)==old_state and inventory(new)==new_state
    assert all(_sha(path)==reference for path,reference in snapshot.items())
    print("AURA_ROLE_SCENE_WITNESS_OK:",digest,len(old_state),len(new_state),"original Godot files unchanged.")


def main() -> None:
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
