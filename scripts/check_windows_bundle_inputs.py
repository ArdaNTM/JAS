#!/usr/bin/env python3
"""Read-only, fail-closed check of repository inputs to an offline Windows bundle."""
import hashlib
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
TARGETS = ("postgres", "qdrant")
PROFILES = ("core/deployment/docker-compose.yml", "core/deployment/docker-compose.production.yml")
LOCKS = ("core/uv.lock", "aura-ui/package-lock.json")
MAX_COMPOSE_BYTES = 64 * 1024
REPOSITORIES = {"postgres": "postgres", "qdrant": "qdrant/qdrant"}


CANDIDATE = "version_lock/windows-data-services.baseline-candidate.json"
EVIDENCE_FOLDER = "version_lock/windows-data-services.oci-metadata"
CANDIDATE_SCHEMA = "aura.windows-data-services.baseline-candidate.v1"
MAX_METADATA_BYTES = 128 * 1024
DIGEST = re.compile(r"sha256:[a-f0-9]{64}")
INDEX_TYPES = {
    "application/vnd.oci.image.index.v1+json",
    "application/vnd.docker.distribution.manifest.list.v2+json",
}
MANIFEST_TYPES = {
    "application/vnd.oci.image.manifest.v1+json",
    "application/vnd.docker.distribution.manifest.v2+json",
}


def _unique_pairs(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("ambiguous JSON")
        result[key] = value
    return result


def _read_metadata(path: Path) -> tuple[bytes, dict]:
    if path.is_symlink() or not path.is_file():
        raise FileNotFoundError()
    with path.open("rb") as handle:
        raw = handle.read(MAX_METADATA_BYTES + 1)
    if not raw or len(raw) > MAX_METADATA_BYTES:
        raise ValueError("metadata budget")
    document = json.loads(raw.decode("utf-8"), object_pairs_hook=_unique_pairs)
    if not isinstance(document, dict):
        raise ValueError("metadata shape")
    return raw, document


def _sha(raw: bytes) -> str:
    return "sha256:" + hashlib.sha256(raw).hexdigest()


def _is_digest(value):
    return type(value) is str and DIGEST.fullmatch(value) is not None


def _descriptor(value, *, media_types=None):
    if not isinstance(value, dict):
        return False
    media = value.get("mediaType")
    return (_is_digest(value.get("digest")) and type(value.get("size")) is int
            and 0 < value["size"] < (1 << 40)
            and type(media) is str and 0 < len(media) <= 120
            and (media_types is None or media in media_types)
            and "urls" not in value and "data" not in value)


def _candidate_file(root: Path) -> dict:
    _, candidate = _read_metadata(root / CANDIDATE)
    if (candidate.get("schema") != CANDIDATE_SCHEMA or candidate.get("status") != "registry-metadata-only"
            or candidate.get("platform") != "linux/amd64" or candidate.get("source_profile") != PROFILES[0]
            or any(candidate.get(flag) is not False for flag in (
                "release_approved", "image_layers_verified", "windows_install_verified"
            ))):
        raise ValueError("candidate scope")
    images = candidate.get("images")
    if not isinstance(images, dict) or set(images) != set(TARGETS):
        raise ValueError("candidate services")
    return images


def _check_evidence(root: Path, service: str, candidate: dict) -> str:
    tag = candidate.get("source_tag") if isinstance(candidate, dict) else None
    if not isinstance(tag, str) or not re.fullmatch(r"[a-zA-Z0-9._-]{1,128}", tag):
        return "invalid-candidate"
    repo = "docker.io/" + ("library/" if service == "postgres" else "") + REPOSITORIES[service]
    if (not isinstance(candidate, dict) or candidate.get("repository") != repo
            or not _is_digest(candidate.get("index_digest")) or not _is_digest(candidate.get("platform_manifest_digest"))
            or candidate["index_digest"] == candidate["platform_manifest_digest"]):
        return "invalid-candidate"
    folder = root / EVIDENCE_FOLDER
    if folder.is_symlink():
        return "invalid-evidence"
    try:
        index_raw, index = _read_metadata(folder / f"{service}.index.json")
        manifest_raw, manifest = _read_metadata(folder / f"{service}.linux-amd64.json")
    except FileNotFoundError:
        return "not-collected"
    except (OSError, ValueError, RecursionError):
        return "invalid-evidence"
    if _sha(index_raw) != candidate["index_digest"] or _sha(manifest_raw) != candidate["platform_manifest_digest"]:
        return "digest-mismatch"
    entries = index.get("manifests")
    if (index.get("schemaVersion") != 2 or type(index.get("mediaType")) is not str or index["mediaType"] not in INDEX_TYPES
            or not isinstance(entries, list) or not 1 <= len(entries) <= 128):
        return "invalid-evidence"
    matching = []
    for row in entries:
        platform = row.get("platform") if isinstance(row, dict) else None
        if not isinstance(platform, dict) or platform.get("os") != "linux" or platform.get("architecture") != "amd64":
            continue
        if platform.get("variant") in (None, "v1"):
            matching.append(row)
    if len(matching) != 1:
        return "platform-unverified"
    selected = matching[0]
    if (not _descriptor(selected, media_types=MANIFEST_TYPES)
            or selected["digest"] != candidate["platform_manifest_digest"]
            or selected["size"] != len(manifest_raw)):
        return "platform-unverified"
    layers = manifest.get("layers")
    if (manifest.get("schemaVersion") != 2 or manifest.get("mediaType") != selected["mediaType"]
            or not _descriptor(manifest.get("config")) or not isinstance(layers, list)
            or not 1 <= len(layers) <= 128 or not all(_descriptor(layer) for layer in layers)):
        return "invalid-evidence"
    return "metadata-verified"


def candidate_evidence_report(root: Path) -> list[dict]:
    try:
        images = _candidate_file(root)
    except FileNotFoundError:
        return [{"service": service, "status": "not-collected"} for service in TARGETS]
    except (OSError, ValueError, RecursionError):
        return [{"service": service, "status": "invalid-candidate"} for service in TARGETS]
    return [{"service": service, "status": _check_evidence(root, service, images[service])} for service in TARGETS]


def image_status(text: str, service: str) -> str:
    """Recognize only this repository's literal, two/four-space Compose shape."""
    if len(re.findall(r"^services:[ \t]*(?:#.*)?$", text, re.MULTILINE)) != 1:
        return "unsupported-compose"
    header = rf"^  {re.escape(service)}:[ \t]*(?:#.*)?$"
    if len(re.findall(header, text, re.MULTILINE)) != 1:
        return "missing-or-ambiguous-service"
    block = re.split(header, text, maxsplit=1, flags=re.MULTILINE)[1]
    block = re.split(r"^(?: {0,2}[^ \t\r\n#])", block, maxsplit=1, flags=re.MULTILINE)[0]
    rows = re.findall(r"^    image:[ \t]+([^\r\n#]+?)[ \t]*(?:#.*)?$", block, re.MULTILINE)
    if len(rows) != 1 or re.search(r"^    (?:extends|include|<<):", block, re.MULTILINE):
        return "missing-or-ambiguous-image"
    value = rows[0]
    if len(value) >= 2 and value[0] == value[-1] and value[0] in {"'", '"'}:
        value = value[1:-1]
    match = re.fullmatch(r"([a-z0-9/]+)(?::([a-zA-Z0-9._-]+))?(?:@sha256:([a-f0-9]{64}))?", value)
    if not match or match[1] != REPOSITORIES[service]:
        return "unsupported-reference"
    if match[3]:
        return "digest-declared"
    return "mutable-tag" if match[2] and match[2].lower() != "latest" else "floating-tag"


def bundle_report(root: Path) -> dict:
    images = []
    for path in PROFILES:
        target = root / path
        try:
            with target.open("rb") as handle:
                raw = handle.read(MAX_COMPOSE_BYTES + 1)
            text = raw.decode("utf-8-sig") if len(raw) <= MAX_COMPOSE_BYTES else ""
        except (OSError, UnicodeError):
            text = ""
        for service in TARGETS:
            images.append({"profile": path, "service": service, "status": image_status(text, service)})
    locks = [{"file": name, "present": (root / name).is_file()} for name in LOCKS]
    ready = all(row["status"] == "digest-declared" for row in images) and all(row["present"] for row in locks)
    return {
        "repository_inputs_ready": ready,
        "offline_artifacts_verified": False,
        "windows_install_verified": False,
        "images": images,
        "candidate_oci_metadata": candidate_evidence_report(root),
        "dependency_locks": locks,
    }


if __name__ == "__main__":
    report = bundle_report(ROOT)
    print(json.dumps(report, indent=2))
    sys.exit(0 if report["repository_inputs_ready"] else 1)
