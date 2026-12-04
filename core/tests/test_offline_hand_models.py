from dataclasses import replace
import hashlib
from pathlib import Path
import runpy

import pytest

probe = runpy.run_path(str(Path(__file__).resolve().parents[2] / "scripts" / "check_offline_hand_models.py"))


def test_model_digest_mismatch_and_links_never_pass(tmp_path):
    raw = b"synthetic model bytes"
    candidate = replace(probe["MODELS"]["palm"], byte_count=len(raw), sha256=hashlib.sha256(raw).hexdigest())
    file = tmp_path / candidate.filename
    file.write_bytes(raw)
    assert probe["model_bytes"](tmp_path, candidate) == raw
    file.write_bytes(raw.replace(b"bytes", b"butes"))
    with pytest.raises(ValueError):
        probe["model_bytes"](tmp_path, candidate)
    file.unlink()
    nominated = tmp_path / "elsewhere"
    nominated.write_bytes(raw)
    try:
        file.symlink_to(nominated)
    except OSError:
        pytest.skip("File symlink creation unavailable")
    with pytest.raises(ValueError):
        probe["model_bytes"](tmp_path, candidate)


@pytest.mark.skipif(__import__("sys").platform != "linux", reason="Linux-only isolation check")
def test_isolation_check_rejects_non_loopback_and_ipv4_ipv6_routes(tmp_path):
    (tmp_path / "dev").write_text("header\nheader\n  lo: 0 0 0\n", encoding="ascii")
    (tmp_path / "route").write_text("header\n", encoding="ascii")
    (tmp_path / "ipv6_route").write_text("test lo\n", encoding="ascii")
    isolated = probe["route_free_linux_workspace"]
    assert isolated(tmp_path)
    (tmp_path / "ipv6_route").write_text("test eth0\n", encoding="ascii")
    assert not isolated(tmp_path)
    (tmp_path / "ipv6_route").unlink()
    (tmp_path / "route").write_text("header\neth0 00000000\n", encoding="ascii")
    assert not isolated(tmp_path)
    (tmp_path / "route").write_text("header\n", encoding="ascii")
    (tmp_path / "dev").write_text("header\nheader\n  lo: 0 0 0\n  eth0: 0 0 0\n", encoding="ascii")
    assert not isolated(tmp_path)
