import hashlib
import json
from pathlib import Path
import sys

import pytest

SCRIPTS = Path(__file__).resolve().parents[2] / "scripts"
sys.path.insert(0, str(SCRIPTS))
from check_local_hand_assets import hand_assets_status  # noqa: E402
from verify_aura_windows import share_safe_report  # noqa: E402
sys.path.remove(str(SCRIPTS))


def test_optional_asset_check_does_not_conflate_bytes_with_hardware(tmp_path):
    scripts = tmp_path / "scripts"
    scripts.mkdir()
    folder = tmp_path / "local-assets"
    folder.mkdir()
    names = ["module.mjs", "glue.mjs", "engine.wasm", "palm.onnx", "hand.onnx"]
    expected = []
    for name in names:
        payload = name.encode()
        (folder / name).write_bytes(payload)
        expected.append([name, len(payload), hashlib.sha256(payload).hexdigest()])
    doc = {"schema": "aura.offline-hand-assets.v1", "runtime": dict(zip(("module", "glue", "wasm"), expected[:3])),
           "models": [{"role": "palm", "file": expected[3]}, {"role": "landmarks", "file": expected[4]}]}
    (scripts / "offline-hand-asset-pins.json").write_text(json.dumps(doc))
    assert hand_assets_status(tmp_path, None) == "not-configured"
    assert hand_assets_status(tmp_path, "relative-folder") == "unavailable"
    assert hand_assets_status(tmp_path, str(folder)) == "verified"
    safe = share_safe_report({"optional_hand_assets": "verified"}, tmp_path)
    assert safe["optional_hand_assets"] == "verified"
    assert safe["windows_live_acceptance"] == "not-verified"
    (folder / names[0]).write_bytes(b"x" * expected[0][1])
    assert hand_assets_status(tmp_path, str(folder)) == "mismatched"
    safe = share_safe_report({"optional_hand_assets": str(folder)}, tmp_path)
    assert safe["optional_hand_assets"] == "not-configured" and str(folder) not in str(safe)


def test_hand_asset_directory_symlink_is_rejected(tmp_path):
    destination = tmp_path / "original"
    destination.mkdir()
    linked = tmp_path / "link"
    try:
        linked.symlink_to(destination, target_is_directory=True)
    except OSError:
        pytest.skip("Directory symlink creation unavailable")
    assert hand_assets_status(tmp_path, str(linked)) == "unavailable"
