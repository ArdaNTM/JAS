"""One local entry point for deterministic AURA release checks, not hardware acceptance."""
from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path

from check_windows_bundle_inputs import bundle_report

ROOT = Path(__file__).resolve().parents[1]
HUD_TESTS = (
    "hologram-intent.test.mjs",
    "voice-readiness.test.mjs",
    "voice-review.test.mjs",
    "scene-camera-session.test.mjs",
    "scene-detector-frames.test.mjs",
    "scene-detector-session.test.mjs",
    "scene-hand-model-asset.test.mjs",
    "scene-hand-preview.test.mjs",
    "local-schedule-draft.test.mjs",
)
MANUAL = {
    "turkish-playback-and-latency": "Yerel Piper ile ilk ve sonraki Turkce ses cikisini dinle ve sureyi olc.",
    "wake-and-microphone-release": "Ayrica izin vererek dogru ve benzer tetikleyicileri dene; kapatinca mikrofonun birakildigini gor.",
    "local-intent-and-scene": "Hazir yerel modeli ve acik 3B sahneyi gercek Windows oturumunda dene.",
    "physical-camera": "Izinli yerel onizlemeyi ac/kapat; donanim gostergesinin sondugunu dogrula.",
    "owner-passkey": "Gercek Owner passkey onayini ve iptalini ayri kontrol et.",
    "clean-windows-install": "Ayrilmis temiz Windows ortaminda kurulum, veri sagligi ve geri yukleme kontrolu yap.",
}


def run_check(argv: list[str], cwd: Path) -> str:
    try:
        completed = subprocess.run(argv, cwd=cwd, stdin=subprocess.DEVNULL,
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                   timeout=60, check=False)
    except subprocess.TimeoutExpired:
        return "timeout"
    except OSError:
        return "not-run"
    return "passed" if completed.returncode == 0 else "failed"


def collect_report(root: Path, *, python: str, node: str | None,
                   runner=run_check, host: str = sys.platform) -> dict:
    checked = {}
    release = root / "core" / "scripts" / "verify_final_lock.py"
    checked["release-integrity"] = runner([python, "-B", str(release)], root) if release.is_file() else "not-run"
    hud = root / "aura-ui"
    if node and all((hud / "tests" / name).is_file() for name in HUD_TESTS):
        checked["synthetic-hud"] = runner([node, "--experimental-strip-types", "--test",
                                          *[f"tests/{name}" for name in HUD_TESTS]], hud)
    else:
        checked["synthetic-hud"] = "not-run"
    bundle = bundle_report(root)
    checked["offline-bundle-inputs"] = "passed" if bundle["repository_inputs_ready"] else "not-ready"
    return {
        "host_is_windows": host == "win32",
        "automatic_checks": checked,
        "offline_bundle_inputs": bundle,
        "windows_live_acceptance": "not-verified",
        "manual_checks": [{"id": name, "status": "not-run", "step": step} for name, step in MANUAL.items()],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--json", action="store_true", help="Print one self-contained JSON report.")
    args = parser.parse_args()
    report = collect_report(ROOT, python=sys.executable, node=shutil.which("node"))
    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print("AURA - Windows dogrulama ozeti")
        if not report["host_is_windows"]:
            print("Windows disinda calisti; bu bir Windows kabul sonucu degil.")
        for check, status in report["automatic_checks"].items():
            print(f"{check}: {status}")
        for image in report["offline_bundle_inputs"]["images"]:
            if image["status"] != "digest-declared":
                print(f"  {image['service']} ({image['profile']}): {image['status']}")
        print("\nCanli kabul: DOGRULANMADI (izinli, ayri kontroller)")
        for item in report["manual_checks"]:
            print(f"  - {item['step']}")
    return 0 if all(value == "passed" for value in report["automatic_checks"].values()) else 1


if __name__ == "__main__":
    raise SystemExit(main())
