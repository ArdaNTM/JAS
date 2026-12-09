"""Exact browser/native V3 revision proof; no production launch, migration or hidden conversion."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

from verify_story_project_chain import inventory
from verify_story_project_roundtrip import CORE, SCRIPTS, _sha
from story_cast_project import encode
from story_project_receipt import RECEIPT_NAME
from verify_story_role_scene_witness import run


def before_plan(delivery):
    def point(pack, room, name, x, depth=190):
        return {"paket": pack, "mekan": room, "ad": name, "x_cm": x, "derinlik_cm": depth}

    route = [
        {"kimlik": "ilk-esik",
         "cikis": point(1, "atolye", "Önceki atölye çıkışı", 165),
         "varis": point(2, "giris", "Önceki giriş varışı", -165)},
        {"kimlik": "son-esik",
         "cikis": point(2, "giris", "Önceki giriş çıkışı", 165),
         "varis": point(1, "giris", "Önceki kayıt odası varışı", -165)},
    ]
    clues = []
    for order, ((pack, room), resident) in enumerate((
        ((1, "atolye"), "rol-3"), ((2, "giris"), "rol-28"), ((1, "giris"), "rol-2")
    ), 1):
        clue = point(pack, room, f"Önceki not {order}", 0, 145)
        clue.update(metin=f"Eski defterin {order}. işaretini hatırla.", karakter=resident)
        clues.append(clue)
    return {"surum": 3, "calisma_sha256": delivery, "oyuncu": {"paket": 1, "kimlik": "rol-1", "tasima": True},
            "baglantilar": route, "ipuclari": clues}


def receipt(root):
    return _sha(root / RECEIPT_NAME)


def connector(studio, plan, target, godot, command="uret", approval=None):
    cmd = [sys.executable, "-B", str(SCRIPTS / "story_project_connector.py"), command,
           "--calisma", str(studio), "--teslim-onayi", receipt(studio), "--plan", str(plan)]
    if command == "uret":
        cmd.extend(["--onay", approval or _sha(plan), "--cikti", str(target), "--godot", godot])
    return cmd


def baked(studio, plan, target, evidence, label, godot):
    run(connector(studio, plan, target, godot), evidence, label + "-uret")
    run([godot, "--headless", "--path", str(target), "--script", "res://verify.gd"],
        evidence, label + "-yuru", proof="AURA_PROJECT_STORY_CLUES_OK: 3")
    assert (target / "gecit-onayli.json").read_bytes() == plan.read_bytes()
    source = inventory(studio)
    for name, digest in inventory(target).items():
        if name.startswith(("mekanlar/", "karakterler/")):
            assert source[name] == digest


def prep(args):
    output = args.cikti
    output.mkdir(mode=0o700, exist_ok=False)
    base = args.tarayici
    paths = [base / f"{stem}-390.{extension}"
             for stem, extension in [("kaynak", "txt"), ("roller", "json"), ("kadro", "json"), ("duzenlenen-kadro", "json")]]
    for path in paths:
        assert path.read_bytes() == path.with_name(path.name.replace("-390", "-1280")).read_bytes()
    inputs = inventory(args.onceki), inventory(args.sonraki)
    assert receipt(args.onceki) != receipt(args.sonraki)
    for studio in (args.onceki, args.sonraki):
        actors = json.loads((studio / "aura-story.json").read_bytes())["characters"]
        assert [actor["id"] for actor in actors] == [f"rol-{i}" for i in range(1, 31)]
    old_plan = output / "onceki-ipuclu-rota.json"
    old_plan.write_bytes(encode(before_plan(receipt(args.onceki))))
    baked(args.onceki, old_plan, output / "onceki-oyun", output, "onceki", args.godot)
    stem = output / "ipuclu-etki.json"
    cmd = [sys.executable, "-B", str(SCRIPTS / "story_role_route_audit.py")]
    for path, name, approval in zip(paths, ("oyku", "rol-plani", "onceki-plan", "sonraki-plan"),
                                   ("oyku-onayi", "rol-onayi", "onceki-kaynak-onayi", "sonraki-kaynak-onayi"), strict=True):
        cmd.extend(["--"+name, str(path), "--"+approval, _sha(path)])
    run([*cmd, "--onceki-studyo", str(args.onceki), "--onceki-teslim-onayi", receipt(args.onceki),
         "--sonraki-studyo", str(args.sonraki), "--sonraki-teslim-onayi", receipt(args.sonraki),
         "--rota", str(old_plan), "--rota-onayi", _sha(old_plan), "--cikti", str(stem)], output, "ipuclu-etki")
    report = json.loads(stem.read_bytes())
    assert report["rota_surumu"] == 3 and len(report["gecitler"]) == 2
    assert report["oyuncu"]["onceki_sahne"] == "p0001-atolye" and report["oyuncu"]["sonraki_sahne"] == "p0001-giris"
    assert [point["karakter"] for point in report["gozlem_kisileri"]] == ["rol-3", "rol-28", "rol-2"]
    assert inputs == (inventory(args.onceki), inventory(args.sonraki))
    print("AURA_PROJECT_V3_AUDIT_OK:", _sha(stem), _sha(old_plan), flush=True)


def checkpoint_isolation(old_game: Path, new_game: Path, output: Path, godot: str) -> None:
    script = str(CORE/"tests/verify_story_project_clue_checkpoint_godot.gd")
    # Use one explicit portable profile for both independent exports, as on the
    # same computer. A matching folder/profile is not sufficient to resume.
    with TemporaryDirectory(prefix="ortak-kontrol-profili-",dir=output) as temp:
        env = {**os.environ,"HOME":temp,"XDG_DATA_HOME":temp+"/data","XDG_CONFIG_HOME":temp+"/config",
               "XDG_CACHE_HOME":temp+"/cache","APPDATA":temp+"/appdata","LOCALAPPDATA":temp+"/localappdata"}

        def checkpoint(scene,mode,label):
            completed=subprocess.run([godot,"--headless","--path",str(scene),"--script",script,"--",mode],
                                     capture_output=True,encoding="utf-8",env=env,timeout=75)
            log=completed.stdout+completed.stderr
            (output/(label+".log")).write_text(log,encoding="utf-8")
            assert completed.returncode==0 and "SCRIPT ERROR:" not in log and \
                f"AURA_PROJECT_STORY_RESUME_OK: {mode}" in log, log

        def filenames():
            return set(Path(temp).rglob("aura-paket-gecidi-*.save"))

        checkpoint(old_game,"save","eski-varisi-kaydet")
        old_record,=filenames()
        original=old_record.read_bytes()
        checkpoint(new_game,"foreign","yeni-oyun-eski-kaydi-gormez")
        assert filenames()=={old_record} and old_record.read_bytes()==original
        checkpoint(new_game,"save","yeni-varisi-ayri-kaydet")
        new_record,=filenames()-{old_record}
        replacement=new_record.read_bytes()
        assert new_record.parent==old_record.parent and replacement!=original
        new_record.write_bytes(original)  # Simulate the owner accidentally copying their old save.
        checkpoint(new_game,"misfiled","kopyalanan-eski-kaydi-reddet")
        assert old_record.read_bytes()==original and new_record.read_bytes()==original
        new_record.write_bytes(replacement)
        checkpoint(new_game,"resume","yeni-ipuclari-yeniden-oynanir")
        assert filenames()=={old_record} and old_record.read_bytes()==original
        checkpoint(old_game,"resume","asil-rota-kaydi-bagimsiz")
        assert filenames()==set()
        assert not any(file.suffix==".part" for file in Path(temp).rglob("*") if file.is_file())


def finish(args):
    output = args.cikti
    output.mkdir(mode=0o700, exist_ok=False)
    inputs = inventory(args.onceki), inventory(args.sonraki)
    files = []
    for folder, name in [(args.notlar, "ipuclu-duzeltme-notu"), (args.yeni, "duzeltilmis-ipuclu-rota")]:
        narrow, wide = (folder/f"{name}-{width}.json" for width in (390,1280))
        assert narrow.read_bytes() == wide.read_bytes()
        files.append(narrow)
    note_path, revised_path = files
    old_path = args.etki / "onceki-ipuclu-rota.json"
    report = args.etki / "ipuclu-etki.json"
    note = json.loads(note_path.read_bytes())
    previous = json.loads(old_path.read_bytes())
    revised = json.loads(revised_path.read_bytes())
    assert note["onceki_rota_sha256"] == _sha(old_path) and note["rapor_sha256"] == _sha(report)
    assert note["onceki_gecitler"] == previous["baglantilar"] and note["onceki_ipuclari"] == previous["ipuclari"]
    assert revised["surum"] == 3 and revised["calisma_sha256"] == receipt(args.sonraki)
    assert revised["oyuncu"] == previous["oyuncu"] and revised["oyuncu"]["kimlik"] == "rol-1"
    assert [(part["paket"],part["mekan"],part["x_cm"],part["derinlik_cm"]) for edge in revised["baglantilar"]
            for part in (edge["cikis"],edge["varis"])] == [
        (1,"giris",168,189), (2,"giris",-172,191), (2,"giris",174,190), (1,"atolye",-174,187)]
    assert [item["ad"] for item in revised["ipuclari"]] == ["Yeni gözlem 1", "Yeni gözlem 2", "Yeni gözlem 3"]
    assert [item["karakter"] for item in revised["ipuclari"]] == ["rol-2",None,"rol-3"]
    partial=args.yeni/"yarim-ipuclu-rota-390.json"
    assert partial.read_bytes()==partial.with_name("yarim-ipuclu-rota-1280.json").read_bytes()
    unfinished=json.loads(partial.read_bytes())
    assert unfinished["not_sha256"]==_sha(note_path)
    assert unfinished["taslak_ipuclari"][1]["metin"]==""
    for i, (studio, path, approval) in enumerate([
        (args.sonraki, note_path, None), (args.sonraki, partial, None), (args.sonraki, old_path, None),
        (args.onceki, revised_path, None), (args.sonraki, revised_path, _sha(old_path)),
    ]):
        refused=output/f"reddedildi-{i}"
        run(connector(studio,path,refused,args.godot,approval=approval),output,refused.name,exit_code=1)
        assert not refused.exists()
    checked=output/"duzeltilen-oyun"
    baked(args.sonraki,revised_path,checked,output,"duzeltilen",args.godot)
    checkpoint_isolation(args.etki/"onceki-oyun",checked,output,args.godot)
    assert inputs == (inventory(args.onceki),inventory(args.sonraki))
    print("AURA_PROJECT_V3_CORRECTION_OK:",_sha(revised_path),len(inputs[0]),len(inputs[1]),
          "exact two real thresholds, three distinct room slices, same stable character; no original writes.",flush=True)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("islem",choices=("hazirla","dogrula"))
    for name in ("onceki","sonraki","cikti"):
        parser.add_argument("--"+name,type=Path,required=True)
    for name in ("tarayici","notlar","yeni","etki"):
        parser.add_argument("--"+name,type=Path)
    parser.add_argument("--godot",default="godot")
    args=parser.parse_args()
    required=("tarayici",) if args.islem=="hazirla" else ("notlar","yeni","etki")
    if any(getattr(args,name) is None for name in required):
        parser.error("Gerekli yerel kanıt klasörleri eksik.")
    (prep if args.islem=="hazirla" else finish)(args)


if __name__=="__main__":
    main()
