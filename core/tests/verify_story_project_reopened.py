"""Prove actual edited Chromium downloads with the standalone Godot runner."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

from verify_story_project_chain import inventory
from verify_story_project_roundtrip import SCRIPTS, _local, _sha
from story_project_receipt import RECEIPT_NAME


def verify(workspace: Path, evidence: Path, output: Path, godot: str) -> None:
    initial = inventory(workspace)
    delivery = _sha(workspace / RECEIPT_NAME)
    for version, label in ((2, "rota"), (4, "gozlem"), (5, "karar"), (6, "sonuc")):
        original = evidence / f"{label}-390.json"
        revised = evidence / f"{label}-duzenlenen-390.json"
        for path in (original, revised):
            desktop = path.with_name(path.name.replace("-390.", "-1280."))
            assert path.read_bytes() == desktop.read_bytes(), path
        expected = json.loads(original.read_bytes())
        assert expected["surum"] == version and expected["calisma_sha256"] == delivery
        assert expected["baglantilar"][-1]["varis"]["ad"] != "Düzenlenen avluya giriş"
        expected["baglantilar"][-1]["varis"]["ad"] = "Düzenlenen avluya giriş"
        assert json.loads(revised.read_bytes()) == expected
        assert _sha(original) != _sha(revised)

        game = output / f"sahne-{version}"
        invalid = output / f"eski-onay-{version}"
        command = [
            sys.executable, "-B", str(SCRIPTS / "story_project_connector.py"), "uret",
            "--calisma", str(workspace), "--teslim-onayi", delivery, "--plan", str(revised),
            "--godot", godot,
        ]
        denied = subprocess.run([*command, "--onay", _sha(original), "--cikti", str(invalid)],
                                capture_output=True, encoding="utf-8", timeout=30)
        assert denied.returncode != 0 and not invalid.exists(), denied.stdout + denied.stderr
        _local([*command, "--onay", _sha(revised), "--cikti", str(game)], output, 100)
        assert (game / "gecit-onayli.json").read_bytes() == revised.read_bytes()
        assert json.loads((game / "gecit-inceleme.json").read_bytes())["baglantilar"][-1]["varis"]["ad"] == (
            "Düzenlenen avluya giriş")
        portable = inventory(game)
        for key, digest in portable.items():
            if key.startswith(("karakterler/", "mekanlar/")):
                assert initial[key] == digest
        with tempfile.TemporaryDirectory(prefix="yalniz-deneme-profili-", dir=output) as temp:
            env = {**os.environ, "HOME": temp, "XDG_DATA_HOME": temp, "XDG_CONFIG_HOME": temp,
                   "XDG_CACHE_HOME": temp, "APPDATA": temp, "LOCALAPPDATA": temp}
            runs = [()] if version != 6 else [(), ("--", "branch-two")]
            for index, flags in enumerate(runs):
                played = subprocess.run([godot, "--headless", "--path", str(game),
                                         "--script", "res://verify.gd", *flags],
                                        env=env, capture_output=True, encoding="utf-8", timeout=75)
                report = played.stdout + played.stderr
                (output / f"v{version}-{index}.log").write_text(report, encoding="utf-8")
                assert played.returncode == 0 and "SCRIPT ERROR:" not in report, report
                assert "AURA_GODOT_OK: 3 farklı özgün paket dilimi, 2 onaylı eşik" in report
                if version >= 4:
                    assert "AURA_PROJECT_STORY_CLUES_OK: 6" in report
        assert inventory(game) == portable
        print(f"AURA_REOPENED_ROUTE_OK v{version}: {_sha(revised)}", flush=True)
    assert inventory(workspace) == initial


def main() -> None:
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--calisma", type=Path, required=True)
    cli.add_argument("--tarayici", type=Path, required=True)
    cli.add_argument("--cikti", type=Path, required=True)
    cli.add_argument("--godot", default="godot")
    args = cli.parse_args()
    args.cikti.mkdir(mode=0o700, exist_ok=False)
    verify(args.calisma.absolute(), args.tarayici.absolute(), args.cikti.absolute(), args.godot)


if __name__ == "__main__":
    main()
