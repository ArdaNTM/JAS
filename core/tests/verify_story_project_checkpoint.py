"""Reproduce packet checkpoint behavior through the actual local production CLI.

With no --calisma, builds the checked-in original 30-actor example from scratch.
An existing synthetic source studio can be selected to run the engine-only leg.
Each separate daily game process shares one private scratch profile only.
"""
from __future__ import annotations

import argparse
from pathlib import Path
import os
import subprocess
import sys
import tempfile

from verify_story_project_chain import build_workspace, inventory, make_chain
from verify_story_project_roundtrip import CORE, SCRIPTS, _local, _sha
from story_cast_project import encode
from story_project_receipt import RECEIPT_NAME


def verify(workspace: Path, output: Path, godot: str) -> None:
    initial=inventory(workspace)
    source_sha=_sha(workspace/RECEIPT_NAME)
    plan=make_chain(workspace)
    paths={}
    for count in (1,2):
        raw=encode(plan if count==2 else {**plan,"surum":1,"baglantilar":plan["baglantilar"][:1]})
        selected=output/f"yerel-gecit-{count}.json"
        selected.write_bytes(raw)
        exported=output/f"gecit-{count}"
        paths[count]=exported
        _local([sys.executable,"-B",str(SCRIPTS/"story_project_connector.py"),"uret",
                "--calisma",str(workspace),"--teslim-onayi",source_sha,"--plan",str(selected),
                "--onay",_sha(selected),"--cikti",str(exported),"--godot",godot],output,100)
        assert (exported/"gecit-onayli.json").read_bytes()==raw
    before={n:inventory(path) for n,path in paths.items()}
    with tempfile.TemporaryDirectory(prefix="yalniz-deneme-profili-",dir=output) as temp:
        env={**os.environ,"HOME":temp,"XDG_DATA_HOME":temp+"/data","XDG_CONFIG_HOME":temp+"/config",
             "XDG_CACHE_HOME":temp+"/cache","APPDATA":temp+"/appdata","LOCALAPPDATA":temp+"/localappdata"}
        # Separate processes are necessary: merely resetting a scene would
        # not prove that the local file belongs to the exact reopened route.
        for mode,version in (("save",2),("resume",2),("delete",2),("legacy",1)):
            completed=subprocess.run([godot,"--headless","--path",str(paths[version]),"--script",
                str(CORE/"tests/verify_story_project_checkpoint_godot.gd"),"--",mode],
                stdout=subprocess.PIPE,stderr=subprocess.STDOUT,env=env,encoding="utf-8",timeout=75)
            (output/(mode+".log")).write_text(completed.stdout,encoding="utf-8")
            assert (completed.returncode==0 and "SCRIPT ERROR:" not in completed.stdout
                    and f"AURA_PROJECT_CHECKPOINT_OK: {mode}" in completed.stdout),completed.stdout
        assert not any(file.suffix in (".save",".part") for file in Path(temp).rglob("*") if file.is_file())
    assert inventory(workspace)==initial
    assert {n:inventory(path) for n,path in paths.items()}==before
    print("AURA_PROJECT_CHECKPOINT_ACCEPTANCE_OK:",source_sha,
          len(initial),"unchanged source files",sum(len(state) for state in before.values()),
          "unchanged portable files; V1/exact V2 complete.")


def main() -> None:
    cli=argparse.ArgumentParser()
    cli.add_argument("--cikti",type=Path,required=True)
    cli.add_argument("--calisma",type=Path,help="Mevcut doğrulanmış özgün test stüdyosu.")
    cli.add_argument("--godot",default="godot")
    args=cli.parse_args()
    args.cikti.mkdir(mode=0o700,exist_ok=False)
    if args.calisma is None:
        fresh=args.cikti/"test-oykusu"
        fresh.mkdir(mode=0o700)
        build_workspace(fresh)
        args.calisma=fresh/"studio"
    verify(args.calisma.absolute(),args.cikti.absolute(),args.godot)


if __name__=="__main__":
    main()
