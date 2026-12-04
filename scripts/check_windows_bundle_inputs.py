#!/usr/bin/env python3
"""Read-only, fail-closed check of repository inputs to an offline Windows bundle."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import stat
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


def _inspect_evidence(root: Path, service: str, candidate: dict) -> tuple[str, dict | None]:
    tag = candidate.get("source_tag") if isinstance(candidate, dict) else None
    if not isinstance(tag, str) or not re.fullmatch(r"[a-zA-Z0-9._-]{1,128}", tag):
        return "invalid-candidate", None
    repo = "docker.io/" + ("library/" if service == "postgres" else "") + REPOSITORIES[service]
    if (not isinstance(candidate, dict) or candidate.get("repository") != repo
            or not _is_digest(candidate.get("index_digest")) or not _is_digest(candidate.get("platform_manifest_digest"))
            or candidate["index_digest"] == candidate["platform_manifest_digest"]):
        return "invalid-candidate", None
    folder = root / EVIDENCE_FOLDER
    if folder.is_symlink():
        return "invalid-evidence", None
    try:
        index_raw, index = _read_metadata(folder / f"{service}.index.json")
        manifest_raw, manifest = _read_metadata(folder / f"{service}.linux-amd64.json")
    except FileNotFoundError:
        return "not-collected", None
    except (OSError, ValueError, RecursionError):
        return "invalid-evidence", None
    if _sha(index_raw) != candidate["index_digest"] or _sha(manifest_raw) != candidate["platform_manifest_digest"]:
        return "digest-mismatch", None
    entries = index.get("manifests")
    if (index.get("schemaVersion") != 2 or type(index.get("mediaType")) is not str or index["mediaType"] not in INDEX_TYPES
            or not isinstance(entries, list) or not 1 <= len(entries) <= 128):
        return "invalid-evidence", None
    matching = []
    for row in entries:
        platform = row.get("platform") if isinstance(row, dict) else None
        if not isinstance(platform, dict) or platform.get("os") != "linux" or platform.get("architecture") != "amd64":
            continue
        if platform.get("variant") in (None, "v1"):
            matching.append(row)
    if len(matching) != 1:
        return "platform-unverified", None
    selected = matching[0]
    if (not _descriptor(selected, media_types=MANIFEST_TYPES)
            or selected["digest"] != candidate["platform_manifest_digest"]
            or selected["size"] != len(manifest_raw)):
        return "platform-unverified", None
    layers = manifest.get("layers")
    if (manifest.get("schemaVersion") != 2 or manifest.get("mediaType") != selected["mediaType"]
            or not _descriptor(manifest.get("config")) or not isinstance(layers, list)
            or not 1 <= len(layers) <= 128 or not all(_descriptor(layer) for layer in layers)):
        return "invalid-evidence", None
    return "metadata-verified", manifest


def candidate_evidence_report(root: Path) -> list[dict]:
    try:
        images = _candidate_file(root)
    except FileNotFoundError:
        return [{"service": service, "status": "not-collected"} for service in TARGETS]
    except (OSError, ValueError, RecursionError):
        return [{"service": service, "status": "invalid-candidate"} for service in TARGETS]
    return [{"service": service, "status": _inspect_evidence(root, service, images[service])[0]} for service in TARGETS]


PLAN_SCHEMA = "aura.windows-data-services.offline-blob-plan.v1"
CONFIG_TYPES = {
    "application/vnd.oci.image.config.v1+json",
    "application/vnd.docker.container.image.v1+json",
}
LAYER_TYPES = {
    "application/vnd.oci.image.layer.v1.tar",
    "application/vnd.oci.image.layer.v1.tar+gzip",
    "application/vnd.oci.image.layer.v1.tar+zstd",
    "application/vnd.docker.image.rootfs.diff.tar.gzip",
}


def candidate_blob_plan(root: Path) -> dict:
    """Describe the exact bytes needed, without fetching or accepting them."""
    images = _candidate_file(root)
    services, blobs = {}, {}
    for service in TARGETS:
        image = images[service]
        status, manifest = _inspect_evidence(root, service, image)
        if manifest is None:
            raise ValueError(f"{service}: {status}")
        items = [manifest["config"], *manifest["layers"]]
        for position, descriptor in enumerate(items):
            if not _descriptor(descriptor, media_types=CONFIG_TYPES if position == 0 else LAYER_TYPES):
                raise ValueError(f"{service}: unsupported-blob-media-type")
            digest = descriptor["digest"]
            spec = {"size": descriptor["size"], "media_type": descriptor["mediaType"]}
            if digest in blobs and blobs[digest] != spec:
                raise ValueError("conflicting-blob-metadata")
            blobs[digest] = spec
        services[service] = {
            "image_ref": f"{image['repository']}@{image['platform_manifest_digest']}",
            "config_digest": items[0]["digest"],
            "layer_digests": [item["digest"] for item in items[1:]],
        }
    return {
        "schema": PLAN_SCHEMA,
        "status": "candidate-plan-only",
        "platform": "linux/amd64",
        "services": services,
        "blobs": blobs,
        "total_unique_blob_bytes": sum(item["size"] for item in blobs.values()),
        "image_layers_verified": False,
        "release_approved": False,
        "windows_install_verified": False,
    }


CACHE_MAX_BYTES = 512 * 1024 * 1024
CACHE_STATUSES = ("missing", "size-mismatch", "hash-mismatch", "invalid-file", "unreadable", "verified")


def _link_or_reparse(info: os.stat_result) -> bool:
    return stat.S_ISLNK(info.st_mode) or bool(
        getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
    )


def _cache_path(cache: Path) -> Path | None:
    base = Path(os.path.abspath(cache))
    if os.name == "nt":
        # Reject UNC/device paths and mapped remote drives before touching the directory.
        import ctypes
        if not re.fullmatch(r"[a-zA-Z]:", base.drive) or ctypes.windll.kernel32.GetDriveTypeW(
            ctypes.c_wchar_p(base.anchor)
        ) not in (2, 3, 6):
            raise ValueError("cache requires a local disk")
    for folder in (*reversed(base.parents), base):
        info = folder.lstat()
        if _link_or_reparse(info) or not stat.S_ISDIR(info.st_mode):
            raise ValueError("cache must be a regular directory")
    for name in ("blobs", "sha256"):
        base /= name
        try:
            info = base.lstat()
        except FileNotFoundError:
            return None
        if _link_or_reparse(info) or not stat.S_ISDIR(info.st_mode):
            raise ValueError("invalid blob directory")
    return base


def _fingerprint(info: os.stat_result) -> tuple:
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns


def _blob_status(path: Path, expected_digest: str, expected_size: int) -> str:
    try:
        info = path.lstat()
        if _link_or_reparse(info) or not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
            return "invalid-file"
        if info.st_size != expected_size:
            return "size-mismatch"
        flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_BINARY", 0)
        fd = os.open(path, flags)
        try:
            opened = os.fstat(fd)
            if (not stat.S_ISREG(opened.st_mode) or opened.st_nlink != 1
                    or _fingerprint(opened) != _fingerprint(info)):
                return "invalid-file"
            remaining = expected_size
            sha = hashlib.sha256()
            while remaining:
                chunk = os.read(fd, min(remaining, 1024 * 1024))
                if not chunk:
                    return "size-mismatch"
                sha.update(chunk)
                remaining -= len(chunk)
            if os.read(fd, 1):
                return "size-mismatch"
            if _fingerprint(os.fstat(fd)) != _fingerprint(opened):
                return "invalid-file"
            return "verified" if sha.hexdigest() == expected_digest else "hash-mismatch"
        finally:
            os.close(fd)
    except FileNotFoundError:
        return "missing"
    except OSError:
        return "unreadable"


def candidate_cache_report(root: Path, cache: Path) -> dict:
    plan = candidate_blob_plan(root)  # derive pins internally, never trust plan JSON from the cache
    if not 0 < plan["total_unique_blob_bytes"] <= CACHE_MAX_BYTES:
        raise ValueError("candidate blob budget exceeded")
    folder = _cache_path(cache)
    counts = dict.fromkeys(CACHE_STATUSES, 0)
    if folder is None:
        counts["missing"] = len(plan["blobs"])
    else:
        for digest, blob in plan["blobs"].items():
            name = digest.removeprefix("sha256:")
            counts[_blob_status(folder / name, name, blob["size"])] += 1
    return {
        "schema": "aura.windows-data-services.offline-cache-check.v1",
        "expected_blobs": len(plan["blobs"]),
        "counts": counts,
        "candidate_payload_bytes_verified": counts["verified"] == len(plan["blobs"]),
        "release_approved": False,
        "windows_install_verified": False,
    }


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


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--candidate-blob-plan", action="store_true",
                       help="Print verified metadata as an inert local JSON artifact plan")
    modes.add_argument("--check-candidate-cache", metavar="LOCAL_OCI_DIR", type=Path,
                       help="Check locally supplied blob bytes without loading or installing them")
    args = parser.parse_args(argv)
    if args.check_candidate_cache is not None:
        try:
            report = candidate_cache_report(ROOT, args.check_candidate_cache)
        except (OSError, ValueError, RecursionError):
            print("Candidate cache check unavailable: invalid local cache or candidate metadata.", file=sys.stderr)
            return 2
        print(json.dumps(report, indent=2, sort_keys=True))
        return 0 if report["candidate_payload_bytes_verified"] else 1
    if args.candidate_blob_plan:
        try:
            plan = candidate_blob_plan(ROOT)
        except (OSError, ValueError, RecursionError):
            print("Candidate blob plan unavailable: local metadata is missing or invalid.", file=sys.stderr)
            return 1
        print(json.dumps(plan, indent=2, sort_keys=True))
        return 0
    report = bundle_report(ROOT)
    print(json.dumps(report, indent=2))
    return 0 if report["repository_inputs_ready"] else 1


if __name__ == "__main__":
    sys.exit(main())
