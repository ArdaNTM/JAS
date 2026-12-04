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


def test_baseline_candidate_is_explicitly_not_promoted():
    import json
    import re
    root = SCRIPT.parent.parent
    data = json.loads((root / "version_lock/windows-data-services.baseline-candidate.json").read_text())
    assert data["schema"] == "aura.windows-data-services.baseline-candidate.v1"
    assert data["status"] == "registry-metadata-only"
    assert data["platform"] == "linux/amd64"
    for flag in ("release_approved", "image_layers_verified", "windows_install_verified"):
        assert data[flag] is False
    source = (root / symbols["PROFILES"][0]).read_text()
    assert data["source_profile"] == symbols["PROFILES"][0]
    for service, image in data["images"].items():
        repo = symbols["REPOSITORIES"][service]
        assert f"image: {repo}:{image['source_tag']}" in source
        for key in ("index_digest", "platform_manifest_digest"):
            assert re.fullmatch(r"sha256:[0-9a-f]{64}", image[key])
        assert image["platform_manifest_digest"] != image["index_digest"]
    assert set(data["images"]) == set(symbols["TARGETS"])


def test_real_registry_metadata_matches_pinned_candidate_without_promoting():
    result = bundle_report(SCRIPT.parent.parent)
    assert result["candidate_oci_metadata"] == [
        {"service": "postgres", "status": "metadata-verified"},
        {"service": "qdrant", "status": "metadata-verified"},
    ]
    assert result["offline_artifacts_verified"] is False
    assert result["windows_install_verified"] is False


def test_candidate_tampering_and_missing_bytes_never_pass(tmp_path):
    import shutil
    root = SCRIPT.parent.parent
    for name in (symbols["CANDIDATE"],):
        (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(root / name, tmp_path / name)
    checker = symbols["candidate_evidence_report"]
    assert {row["status"] for row in checker(tmp_path)} == {"not-collected"}
    evidence = tmp_path / symbols["EVIDENCE_FOLDER"]
    shutil.copytree(root / symbols["EVIDENCE_FOLDER"], evidence)
    target = evidence / "postgres.linux-amd64.json"
    target.write_bytes(target.read_bytes() + b"\n ")
    assert checker(tmp_path)[0] == {"service": "postgres", "status": "digest-mismatch"}
    assert checker(tmp_path)[1]["status"] == "metadata-verified"
    candidate = tmp_path / symbols["CANDIDATE"]
    candidate.write_text(candidate.read_text().replace('"release_approved": false', '"release_approved": true'))
    assert {row["status"] for row in checker(tmp_path)} == {"invalid-candidate"}


def test_platform_binding_is_required_even_when_file_digests_match(tmp_path):
    import hashlib
    import json
    root = SCRIPT.parent.parent
    key = symbols["CANDIDATE"]
    candidate = json.loads((root / key).read_bytes())
    folder = tmp_path / symbols["EVIDENCE_FOLDER"]
    folder.mkdir(parents=True)
    evidence = root / symbols["EVIDENCE_FOLDER"]
    index = json.loads((evidence / "postgres.index.json").read_bytes())
    for item in index["manifests"]:
        if item.get("digest") == candidate["images"]["postgres"]["platform_manifest_digest"]:
            item["platform"]["architecture"] = "arm64"
    raw = json.dumps(index).encode()
    candidate["images"]["postgres"]["index_digest"] = "sha256:" + hashlib.sha256(raw).hexdigest()
    (tmp_path / key).write_text(json.dumps(candidate))
    (folder / "postgres.index.json").write_bytes(raw)
    (folder / "postgres.linux-amd64.json").write_bytes((evidence / "postgres.linux-amd64.json").read_bytes())
    assert symbols["candidate_evidence_report"](tmp_path)[0]["status"] == "platform-unverified"


def test_candidate_blob_plan_pins_exact_platform_and_counts_unique_payload_bytes():
    import json
    from subprocess import check_output
    import sys

    root = SCRIPT.parent.parent
    plan = json.loads(check_output([sys.executable, "-B", str(SCRIPT), "--candidate-blob-plan"]))
    assert plan == symbols["candidate_blob_plan"](root)
    assert plan["status"] == "candidate-plan-only"
    assert plan["platform"] == "linux/amd64"
    for flag in ("release_approved", "image_layers_verified", "windows_install_verified"):
        assert plan[flag] is False

    candidates = json.loads((root / symbols["CANDIDATE"]).read_bytes())["images"]
    expected = {}
    for service, image in candidates.items():
        manifest = json.loads((root / symbols["EVIDENCE_FOLDER"] / f"{service}.linux-amd64.json").read_bytes())
        row = plan["services"][service]
        assert row["image_ref"] == image["repository"] + "@" + image["platform_manifest_digest"]
        assert row["config_digest"] == manifest["config"]["digest"]
        assert row["layer_digests"] == [layer["digest"] for layer in manifest["layers"]]
        expected.update({d["digest"]: {"size": d["size"], "media_type": d["mediaType"]}
                         for d in (manifest["config"], *manifest["layers"])})
    assert plan["blobs"] == expected
    assert plan["total_unique_blob_bytes"] == sum(d["size"] for d in expected.values())


def test_candidate_blob_plan_never_emits_a_partial_plan(tmp_path, monkeypatch, capsys):
    import shutil

    root = SCRIPT.parent.parent
    candidate = tmp_path / symbols["CANDIDATE"]
    candidate.parent.mkdir()
    shutil.copyfile(root / symbols["CANDIDATE"], candidate)
    folder = tmp_path / symbols["EVIDENCE_FOLDER"]
    shutil.copytree(root / symbols["EVIDENCE_FOLDER"], folder)
    (folder / "qdrant.linux-amd64.json").unlink()

    main = symbols["main"]
    monkeypatch.setitem(main.__globals__, "ROOT", tmp_path)
    assert main(["--candidate-blob-plan"]) == 1
    output = capsys.readouterr()
    assert output.out == ""
    assert str(tmp_path) not in output.err
    assert "unavailable" in output.err


def _fixture_cache(tmp_path, monkeypatch):
    from hashlib import sha256
    from types import SimpleNamespace

    checked = symbols["candidate_cache_report"]
    contents = (b"example config", b"stored layer", b"must be there", b"this is the right length")
    entries = {sha256(raw).hexdigest(): raw for raw in contents}
    blobs = {"sha256:" + digest: {"size": len(raw)} for digest, raw in entries.items()}
    monkeypatch.setitem(checked.__globals__, "candidate_blob_plan", lambda root: {
        "blobs": blobs, "total_unique_blob_bytes": sum(map(len, entries.values())),
    })
    folder = tmp_path / "blobs" / "sha256"
    folder.mkdir(parents=True)
    records = [(folder / digest, raw) for digest, raw in entries.items()]
    return SimpleNamespace(checked=checked, entries=records, folder=folder)


def test_checks_payload_size_and_hash_without_accepting_install(tmp_path, monkeypatch):
    fixture = _fixture_cache(tmp_path, monkeypatch)
    records = fixture.entries
    records[0][0].write_bytes(records[0][1])
    records[1][0].write_bytes(records[1][1][:-1])
    records[3][0].write_bytes(b"X" * len(records[3][1]))
    (fixture.folder / "some-unrelated-file").write_bytes(b"irrelevant")
    before = fixture.checked(SCRIPT.parent.parent, tmp_path)
    assert before["counts"] == {"verified": 1, "missing": 1, "size-mismatch": 1,
                                "hash-mismatch": 1, "invalid-file": 0, "unreadable": 0}
    assert before["candidate_payload_bytes_verified"] is False
    for target, raw in records:
        target.write_bytes(raw)
    after = fixture.checked(SCRIPT.parent.parent, tmp_path)
    assert after["counts"]["verified"] == 4
    assert after["candidate_payload_bytes_verified"] is True
    assert after["release_approved"] is False
    assert after["windows_install_verified"] is False
    assert str(tmp_path) not in str(after)


def test_skips_links_and_special_blobs(tmp_path, monkeypatch):
    import os
    import pytest
    if os.name == "nt":
        pytest.skip("symlink permission and FIFO unavailable on Windows CI")
    fixture = _fixture_cache(tmp_path, monkeypatch)
    p, data = fixture.entries[0]
    target = tmp_path / "do-not-read"
    target.write_bytes(data)
    p.symlink_to(target)
    os.mkfifo(fixture.entries[1][0])
    os.link(target, fixture.entries[2][0])
    assert fixture.checked(SCRIPT.parent.parent, tmp_path)["counts"]["invalid-file"] == 3
    linked_cache = tmp_path / "linked"
    linked_cache.symlink_to(fixture.folder, target_is_directory=True)
    with pytest.raises(ValueError):
        fixture.checked(SCRIPT.parent.parent, linked_cache)


def test_candidate_cache_cli_reports_empty_actual_plan_and_redacts_path(tmp_path):
    import json
    from subprocess import run
    import sys

    arguments = [sys.executable, "-B", str(SCRIPT), "--check-candidate-cache"]
    result = run([*arguments, str(tmp_path)], capture_output=True, timeout=15)
    assert result.returncode == 1
    report = json.loads(result.stdout)
    assert report["expected_blobs"] == report["counts"]["missing"] > 0
    assert report["candidate_payload_bytes_verified"] is False
    assert str(tmp_path).encode() not in result.stdout + result.stderr
    result = run([*arguments, str(tmp_path / "missing-cache")], capture_output=True, timeout=15)
    assert result.returncode == 2
    assert not result.stdout
    assert str(tmp_path).encode() not in result.stderr
