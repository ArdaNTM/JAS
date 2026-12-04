from pathlib import Path
import runpy

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "check_windows_bundle_inputs.py"
symbols = runpy.run_path(str(SCRIPT))
image_status = symbols["image_status"]
bundle_report = symbols["bundle_report"]


def compose(pg, qdrant):
    return f"services:\n  postgres:\n    image: {pg}\n  qdrant:\n    image: {qdrant}\n"


def test_rejects_mutable_and_unresolved_references():
    assert image_status(compose("postgres:latest", "qdrant/qdrant:v1"), "postgres") == "floating-tag"
    assert image_status(compose("postgres:16.4-alpine", "qdrant/qdrant:v1"), "postgres") == "mutable-tag"
    assert image_status(compose("postgres:${PG_VERSION}", "qdrant/qdrant:v1"), "postgres") == "unsupported-reference"
    assert image_status(compose("other:16", "qdrant/qdrant:v1"), "postgres") == "unsupported-reference"
    assert image_status("services:\n  postgres:\n    image: postgres:1\n    image: postgres:2\n", "postgres") == "missing-or-ambiguous-image"


def test_digest_declarations_do_not_imply_install_verification(tmp_path):
    sha = "a" * 64
    for name in symbols["PROFILES"]:
        path = tmp_path / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(compose(f'"postgres:16@sha256:{sha}"',f"qdrant/qdrant@sha256:{sha}"), encoding="utf-8-sig")
    initial = bundle_report(tmp_path)
    assert initial["repository_inputs_ready"] is False
    for name in symbols["LOCKS"]:
        path = tmp_path / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.touch()
    result = bundle_report(tmp_path)
    assert result["repository_inputs_ready"] is True
    assert result["offline_artifacts_verified"] is False
    assert result["windows_install_verified"] is False
