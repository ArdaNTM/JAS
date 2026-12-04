"""One local entry point for deterministic AURA release checks, not hardware acceptance."""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

from check_windows_bundle_inputs import bundle_report
from check_local_hand_assets import STATUS as HAND_ASSET_STATUS, hand_assets_status

ROOT = Path(__file__).resolve().parents[1]
HUD_TESTS = (
    "hologram-intent.test.mjs",
    "local-panel-intent.test.mjs",
    "recovery-shell.test.mjs",
    "voice-readiness.test.mjs",
    "voice-review.test.mjs",
    "local-tts-benchmark.test.mjs",
    "local-stt-benchmark.test.mjs",
    "event-announcements.test.mjs",
    "scene-camera-session.test.mjs",
    "scene-detector-frames.test.mjs",
    "scene-detector-session.test.mjs",
    "live-scene-hand.test.mjs",
    "scene-hand-model-asset.test.mjs",
    "scene-hand-preview.test.mjs",
    "local-schedule-draft.test.mjs",
    "local-window-preview.test.mjs",
    "local-collection-source.test.mjs",
    "scene-camera-ocr.test.mjs",
)
AUTOMATIC = ("release-integrity", "synthetic-hud", "offline-bundle-inputs")
CHECK_STATUS = frozenset({"passed", "failed", "timeout", "not-run", "not-ready"})
MANUAL = {
    "turkish-playback-and-latency": "Yerel Piper ile ilk ve sonraki Turkce ses cikisini dinle ve sureyi olc.",
    "wake-and-microphone-release": "Ayrica izin vererek dogru ve benzer tetikleyicileri dene; kapatinca mikrofonun birakildigini gor.",
    "local-intent-and-scene": "Hazir yerel modeli ve acik 3B sahneyi gercek Windows oturumunda dene.",
    "window-and-turkish-ocr": "Izinli tek pencere ve ornek Turkce metinle yerel OCR kontrolu yap.",
    "camera-ocr-and-hand-tracking": "Ayrica izin vererek kamerada OCR ve el takibini ayri ayri kontrol et.",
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
        "optional_hand_assets": hand_assets_status(root, os.getenv("AURA_HAND_WORKER_ASSET_DIR")),
        "windows_live_acceptance": "not-verified",
        "manual_checks": [{"id": name, "status": "not-run", "step": step} for name, step in MANUAL.items()],
    }


def _verified_release_digest(root: Path, passed: bool) -> str | None:
    if not passed:
        return None
    try:
        with (root / "release-manifest.final.json").open("rb") as handle:
            raw = handle.read(2 * 1024 * 1024 + 1)
        if len(raw) > 2 * 1024 * 1024:
            return None
        digest = json.loads(raw).get("release_digest")
    except (OSError, ValueError, AttributeError):
        return None
    return digest if isinstance(digest, str) and re.fullmatch(r"sha256:[0-9a-f]{64}", digest) else None


def share_safe_report(report: dict, root: Path) -> dict:
    """Construct a closed schema; do not copy unknown labels, metadata or output."""
    statuses = report.get("automatic_checks", {})
    automatic = {}
    for key in AUTOMATIC:
        value = statuses.get(key) if isinstance(statuses, dict) else None
        automatic[key] = value if isinstance(value, str) and value in CHECK_STATUS else "not-run"
    hand_status = report.get("optional_hand_assets")
    return {
        "schema": "aura-verification-summary-v1",
        "optional_hand_assets": hand_status if isinstance(hand_status, str) and hand_status in HAND_ASSET_STATUS else "not-configured",
        "host_is_windows": report.get("host_is_windows") is True,
        "release_digest": _verified_release_digest(root, automatic["release-integrity"] == "passed"),
        "automatic_checks": automatic,
        "windows_live_acceptance": "not-verified",
        "manual_checks_not_run": list(MANUAL),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--json", action="store_true", help="Print one self-contained JSON report.")
    mode.add_argument("--share-safe", action="store_true", help="Print only the allowlisted support summary.")
    args = parser.parse_args()
    report = collect_report(ROOT, python=sys.executable, node=shutil.which("node"))
    safe = share_safe_report(report, ROOT)
    if args.share_safe:
        print(json.dumps(safe, indent=2))
    elif args.json:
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
        for image in report["offline_bundle_inputs"]["candidate_oci_metadata"]:
            print(f"  {image['service']} (aday OCI metadata): {image['status']}")
        print(f"Yerel el modeli paketi (istege bagli): {report['optional_hand_assets']}")
        print("\nCanli kabul: DOGRULANMADI (izinli, ayri kontroller)")
        for item in report["manual_checks"]:
            print(f"  - {item['step']}")
        print("\nPaylasilabilir ozet (yalnizca surum ve sonuc kodlari):")
        print(json.dumps(safe, separators=(",", ":")))
    return 0 if all(value == "passed" for value in report["automatic_checks"].values()) else 1


if __name__ == "__main__":
    raise SystemExit(main())
