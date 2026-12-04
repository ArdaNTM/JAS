import sys
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[2] / "scripts"
sys.path.insert(0, str(SCRIPTS))
from verify_aura_windows import HUD_TESTS, collect_report  # noqa: E402
sys.path.remove(str(SCRIPTS))


def test_reports_fixed_checks_without_claiming_live_acceptance(tmp_path):
    for name in ("core/scripts/verify_final_lock.py", *[f"aura-ui/tests/{name}" for name in HUD_TESTS]):
        path = tmp_path / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.touch()
    calls = []

    def runner(argv, cwd):
        calls.append((argv, cwd))
        return "passed"

    result = collect_report(tmp_path, python="python", node="node", runner=runner, host="win32")
    assert result["host_is_windows"] is True
    assert result["automatic_checks"] == {
        "release-integrity": "passed", "synthetic-hud": "passed", "offline-bundle-inputs": "not-ready",
    }
    assert len(calls) == 2
    assert calls[0][0][:2] == ["python", "-B"]
    assert calls[1][0][:3] == ["node", "--experimental-strip-types", "--test"]
    assert result["windows_live_acceptance"] == "not-verified"
    assert all(item["status"] == "not-run" for item in result["manual_checks"])


def test_missing_runtime_or_repo_is_not_reported_as_pass(tmp_path):
    def never(*args):
        raise AssertionError("Must not run there")

    report = collect_report(tmp_path, python="python", node=None, runner=never, host="linux")
    assert report["host_is_windows"] is False
    assert report["automatic_checks"]["synthetic-hud"] == "not-run"
    assert report["automatic_checks"]["release-integrity"] == "not-run"


def test_windows_ci_uses_batch_wrapper_and_requires_software_checks():
    root = SCRIPTS.parent
    workflow = (root / ".github/workflows/aura-windows-launcher.yml").read_text(encoding="utf-8")
    wrapper = (SCRIPTS / "Verify-AURA.bat").read_text(encoding="ascii")
    assert "Verify-AURA.bat --json" in workflow
    assert "release-integrity' -ne 'passed'" in workflow
    assert "synthetic-hud' -ne 'passed'" in workflow
    assert "windows_live_acceptance -ne 'not-verified'" in workflow
    assert 'verify_aura_windows.py" --json' in wrapper
    machine = wrapper.split(":machine_report\n", 1)[1]
    assert 'verify_aura_windows.py" --json' in machine
    assert "exit /b %errorlevel%" in machine
    assert "pause" not in machine


def test_share_safe_summary_is_allowlisted_and_has_no_raw_diagnostics(tmp_path):
    import json
    from verify_aura_windows import share_safe_report

    digest = "sha256:" + "a" * 64
    (tmp_path / "release-manifest.final.json").write_text(json.dumps({
        "release_digest": digest, "leaked": "PRIVATE_MODEL_PATH",
    }), encoding="utf-8")
    report = share_safe_report({
        "host_is_windows": True,
        "automatic_checks": {
            "release-integrity": "passed", "synthetic-hud": "C:\\PRIVATE_USER\\raw.log",
            "offline-bundle-inputs": "not-ready", "PRIVATE_USER": "passed",
        },
        "offline_bundle_inputs": {"images": [{"status": "PRIVATE_REGISTRY_TOKEN"}]},
        "windows_live_acceptance": "verified",
        "manual_checks": [{"id": "PRIVATE_ID"}],
    }, tmp_path)
    assert set(report) == {
        "schema", "host_is_windows", "release_digest", "automatic_checks",
        "windows_live_acceptance", "manual_checks_not_run",
    }
    assert report["release_digest"] == digest
    assert report["automatic_checks"] == {
        "release-integrity": "passed", "synthetic-hud": "not-run", "offline-bundle-inputs": "not-ready",
    }
    assert report["windows_live_acceptance"] == "not-verified"
    assert "window-and-turkish-ocr" in report["manual_checks_not_run"]
    assert "PRIVATE" not in json.dumps(report)


def test_share_safe_summary_requires_valid_digest_and_successful_integrity(tmp_path):
    import json
    from verify_aura_windows import share_safe_report

    manifest = tmp_path / "release-manifest.final.json"
    manifest.write_text(json.dumps({"release_digest": "PRIVATE_TOKEN"}), encoding="utf-8")
    assert share_safe_report({"automatic_checks": {"release-integrity": "passed"}}, tmp_path)["release_digest"] is None
    manifest.write_text(json.dumps({"release_digest": "sha256:" + "b" * 64}), encoding="utf-8")
    assert share_safe_report({"automatic_checks": {"release-integrity": "failed"}}, tmp_path)["release_digest"] is None


def test_share_safe_batch_uses_separate_noninteractive_label():
    wrapper = (SCRIPTS / "Verify-AURA.bat").read_text(encoding="ascii")
    assert 'if /i "%~1"=="--share-safe" goto share_safe_report' in wrapper
    machine = wrapper.split(":share_safe_report\n", 1)[1].split(":machine_report\n", 1)[0]
    assert 'verify_aura_windows.py" --share-safe' in machine
    assert "exit /b %errorlevel%" in machine
    assert "pause" not in machine
