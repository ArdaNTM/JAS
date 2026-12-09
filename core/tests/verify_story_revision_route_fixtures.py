"""Produce two actual Blender/Godot projects, from exact browser-authored cast sources."""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import sys

from verify_story_project_roundtrip import SCRIPTS, _local, _sha
from story_cast_project import split


def build(path: Path, folder: Path) -> Path:
    folder.mkdir(mode=0o700,exist_ok=False)
    plans=folder/"plans"
    python=[sys.executable,"-B"]
    _local([*python,str(SCRIPTS/"story_cast_project.py"),"paketle","--plan",str(path),
            "--onay",_sha(path),"--cikti",str(plans)],folder,30)
    assert (plans/"proje-kaynagi-onayli.json").read_bytes()==path.read_bytes()
    planned=split(path.read_bytes())
    receipts=[]
    for batch in planned.batches:
        output=folder/f"blender-{batch.ordinal}"
        _local([*python,str(SCRIPTS/"story_narrative_review.py"),"uret","--plan",str(plans/batch.name),
                "--onay",batch.digest,"--cikti",str(output)],folder,240)
        assert all((output/f'karakter-{actor["id"]}.blend').stat().st_size>10000 for actor in batch.document["characters"])
        assert all((output/f'mekan-{room["id"]}.glb').read_bytes()[:4]==b"glTF" for room in batch.document["locations"])
        receipts.extend(["--paket",f"{batch.ordinal}:{_sha(output/'manifest.json')}={output}"])
    project=folder/"studio"
    _local([*python,str(SCRIPTS/"story_project_godot.py"),"--plan",str(path),"--onay",_sha(path),
            "--dizin",str(plans),"--cikti",str(project),*receipts],folder,240)
    print("AURA_STORY_ROUTE_FIXTURE:",_sha(path),len(planned.index["karakterler"]),project,flush=True)
    return project


def main():
    args=argparse.ArgumentParser(description=__doc__)
    args.add_argument("--tarayici",type=Path,required=True)
    args.add_argument("--cikti",type=Path,required=True)
    options=args.parse_args()
    options.cikti.mkdir(mode=0o700,exist_ok=False)
    inputs=(("kadro","onceki"),("duzenlenen-kadro","sonraki"))
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures=[pool.submit(build,options.tarayici/f"{stem}-390.json",options.cikti/side)
                 for stem,side in inputs]
        for future in futures:future.result()


if __name__=="__main__":
    main()
