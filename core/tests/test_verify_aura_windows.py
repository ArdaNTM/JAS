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
