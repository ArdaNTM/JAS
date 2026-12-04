#!/usr/bin/env python3
"""Read-only, fail-closed check of repository inputs to an offline Windows bundle."""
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
        "dependency_locks": locks,
    }


if __name__ == "__main__":
    report = bundle_report(ROOT)
    print(json.dumps(report, indent=2))
    sys.exit(0 if report["repository_inputs_ready"] else 1)
