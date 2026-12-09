"""Prove the two real browser exports and their edited Blender/Godot assets."""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import subprocess
import sys

from verify_story_project_roundtrip import SCRIPTS, _local, _sha
from story_cast_project import split
from story_godot_export import glb_contents


def verify(inputs: Path, folder: Path, compare: bool) -> None:
    source = inputs / "duzenlenen-kadro-390.json"
    baseline = inputs / "kadro-390.json"
    role_file = inputs / "roller-390.json"
    for artifact in (source, baseline, role_file):
        assert artifact.read_bytes() == artifact.with_name(artifact.name.replace("-390", "-1280")).read_bytes()
    source_digest = _sha(source)
    raw = source.read_bytes()
    overlay = inputs / "kadroyu-surdur-390.json"
    if overlay.exists():
        assert overlay.read_bytes() == overlay.with_name("kadroyu-surdur-1280.json").read_bytes()
        saved = json.loads(overlay.read_bytes())
        assert saved == {
            "surum": 1, "kaynak_kadro_sha256": _sha(baseline), "rol_sha256": _sha(role_file),
            "karakterler": [{"kimlik": "rol-1", "ad": "Nisan Gecegözcüsü", "mekan": "giris"},
                            {"kimlik": json.loads(raw)["characters"][-1]["id"], "ad": "Bora Işıkçizgisi", "mekan": "giris"}],
            "mekanlar": [{"kimlik": "giris", "ad": "Saat çatısı", "duzen": "roof",
                          "olay": "Çatıda saatin sesini dinlerler."}],
        }
        reject_overlay = folder / "taslak-uretme-reddi"
        command = [sys.executable, "-B", str(SCRIPTS / "story_cast_project.py"), "paketle", "--plan", str(overlay),
                   "--onay", _sha(overlay), "--cikti", str(reject_overlay)]
        response = subprocess.run(command, capture_output=True, encoding="utf-8", timeout=30)
        assert response.returncode != 0 and not reject_overlay.exists(), response.stdout + response.stderr
    expected = json.loads(baseline.read_bytes())
    original_cast = [(row["id"], row["role"], row["goal"]) for row in expected["characters"]]
    expected["characters"][0].update(name="Nisan Gecegözcüsü", location="giris")
    expected["characters"][-1].update(name="Bora Işıkçizgisi")
    expected["locations"][1].update(label="Saat çatısı", kind="roof", hook="Çatıda saatin sesini dinlerler.")
    assert json.loads(raw) == expected
    assert [(row["kimlik"], row["rol"], row["amac"]) for row in json.loads(role_file.read_bytes())["roller"]] == original_cast
    assert len(original_cast) in (30, 37) and len({row[0] for row in original_cast}) == len(original_cast)
    plans = folder / "plans"
    bad = folder / "ret"
    python = [sys.executable, "-B"]
    packet = [*python, str(SCRIPTS / "story_cast_project.py"), "paketle", "--plan", str(source)]
    denied = subprocess.run([*packet, "--onay", _sha(baseline), "--cikti", str(bad)],
                            capture_output=True, encoding="utf-8", timeout=30)
    assert denied.returncode != 0 and not bad.exists(), denied.stdout + denied.stderr
    _local([*packet, "--onay", source_digest, "--cikti", str(plans)], folder, 30)
    assert (plans / "proje-kaynagi-onayli.json").read_bytes() == raw
    index = split(raw).index
    assert sum(batch["karakter_sayisi"] for batch in index["paketler"]) == len(original_cast)

    def bake(row: dict) -> str:
        out = folder / f'blender-{row["sira"]}'
        _local([*python, str(SCRIPTS / "story_narrative_review.py"), "uret", "--plan", str(plans / row["dosya"]),
                "--onay", row["sha256"], "--cikti", str(out)], folder, 240)
        recipe = json.loads((plans / row["dosya"]).read_bytes())
        for actor in recipe["characters"]:
            stem = "karakter-" + actor["id"]
            assert (out / (stem + ".blend")).stat().st_size > 10000
            assert (out / (stem + ".glb")).read_bytes()[:4] == b"glTF"
        if any(room["id"] == "giris" for room in recipe["locations"]):
            editable = out / "mekan-giris.blend"
            assert editable.stat().st_size > 10000
            model = glb_contents((out / "mekan-giris.glb").read_bytes())
            assert {"Parapet", "Anten direği"} <= {node.get("name") for node in model["nodes"]}
            assert "Giriş sütunu sol" not in {node.get("name") for node in model["nodes"]}
            assert {node.get("extras", {}).get("aura_character_id") for node in model["nodes"]} - {None} == {
                actor["id"] for actor in recipe["characters"] if actor["location"] == "giris"}
        return f'{row["sira"]}:{_sha(out / "manifest.json")}={out}'

    with ThreadPoolExecutor(max_workers=2) as pool:
        manifests = list(pool.map(bake, index["paketler"]))
    target = folder / "studio"
    export = [*python, str(SCRIPTS / "story_project_godot.py"), "--plan", str(source), "--onay", source_digest,
              "--dizin", str(plans), "--cikti", str(target)]
    for receipt in manifests:
        export.extend(["--paket", receipt])
    _local(export, folder, 240)

    shipped = json.loads((target / "aura-story.json").read_bytes())
    imported = json.loads((target / "godot-aktarim.json").read_bytes())
    assert len(shipped["characters"]) == len(original_cast)
    assert {row["id"] for row in shipped["characters"]} == {row[0] for row in original_cast}
    names = {row["id"]: row["name"] for row in shipped["characters"]}
    assert names["rol-1"] == "Nisan Gecegözcüsü" and names[f"rol-{len(original_cast)}"] == "Bora Işıkçizgisi"
    roofs = [row for row in shipped["locations"] if row["id"] == "giris"]
    assert roofs and all(row["name"].split(" · Paket ")[0] == "Saat çatısı" for row in roofs)
    assert [item for row in roofs for item in row["cast"]].count("rol-1") == 1
    assert "rol-1" not in {item for row in shipped["locations"] if row["id"] == "atolye" for item in row["cast"]}
    portable = {row["scene_id"]: row for row in imported["locations"]}
    for row in roofs:
        report = portable[row["scene_id"]]
        assert report["cast_count"] == len(row["cast"]) and report["mesh_count"] >= 7
        physical = (target / "mekanlar" / (row["scene_id"] + ".tscn")).read_text(encoding="utf-8")
        assert "Parapet" in physical and "Anten direği" in physical
    # Independently launch the editable Godot review and use its actual actor
    # picker, loaded workspace scenes, and active locomotion clip for every actor.
    _local(["godot", "--headless", "--path", str(target), "--script",
            str(Path(__file__).with_name("verify_story_project_godot.gd"))], folder, 120)
    if compare:
        before = folder / "onceki-planlar"
        _local([*python, str(SCRIPTS / "story_cast_project.py"), "paketle", "--plan", str(baseline), "--onay",
                _sha(baseline), "--cikti", str(before)], folder, 30)
        baseline_packets = split(baseline.read_bytes()).index["paketler"]
        entry_packet = next(row for row in baseline_packets
                            if any(room["id"] == "giris" for room in json.loads((before / row["dosya"]).read_bytes())["locations"]))
        old_asset = folder / "onceki-blender"
        _local([*python, str(SCRIPTS / "story_narrative_review.py"), "uret", "--plan", str(before / entry_packet["dosya"]),
                "--onay", entry_packet["sha256"], "--cikti", str(old_asset)], folder, 240)
        actor_room = next(row for row in roofs if "rol-1" in row["cast"])
        new_view = folder / f'blender-{actor_room["project_package"]}' / "mekan-giris.blend"
        args = ["blender", "-b", "-t", "2", "--factory-startup", "--disable-autoexec", "--python-exit-code", "1",
                "--python", str(Path(__file__).with_name("verify_story_revision_blender.py")),
                "--", str(old_asset/"mekan-giris.blend"), str(new_view)]
        proof = subprocess.run(args,capture_output=True,encoding="utf-8",timeout=70)
        (folder / "blender-karsilastirma.log").write_text(proof.stdout+proof.stderr,encoding="utf-8")
        assert proof.returncode==0 and "AURA_EDITABLE_ROOM_BEFORE_AFTER_OK" in proof.stdout, proof.stdout + proof.stderr
    assert _sha(source) == source_digest
    print("AURA_ROLE_SCENE_REVISION_OK:", source_digest, len(original_cast), "actors;",
          len(index["paketler"]), "real Blender packets;", len(roofs), "actual roof scene(s).")


def main() -> None:
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--tarayici", type=Path, required=True)
    cli.add_argument("--cikti", type=Path, required=True)
    cli.add_argument("--karsilastir", action="store_true", help="Ayrıca önceki gerçek odanın düzenlenebilir Blender dosyasını aç.")
    args = cli.parse_args()
    args.cikti.mkdir(mode=0o700, exist_ok=False)
    verify(args.tarayici.absolute(), args.cikti.absolute(), args.karsilastir)


if __name__ == "__main__":
    main()
