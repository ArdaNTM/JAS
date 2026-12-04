"""Read-only local hand asset availability check, without executing the model."""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import re
import stat

_ROLES = ("module", "glue", "wasm")
STATUS = frozenset({"not-configured", "unavailable", "mismatched", "verified"})
MAX_BYTES = 16 * 1024 * 1024


def _pins(root: Path):
    with (root / "scripts" / "offline-hand-asset-pins.json").open("rb") as handle:
        raw = handle.read(8193)
    if len(raw) > 8192:
        raise ValueError("Invalid asset inventory")
    doc = json.loads(raw.decode("utf-8-sig"))
    if not isinstance(doc, dict) or doc.get("schema") != "aura.offline-hand-assets.v1":
        raise ValueError("Invalid asset inventory")
    runtime, models = doc["runtime"], doc["models"]
    if set(runtime) != set(_ROLES) or [item["role"] for item in models] != ["palm", "landmarks"]:
        raise ValueError("Invalid asset inventory")
    pins = [runtime[role] for role in _ROLES] + [item["file"] for item in models]
    for name, size, digest in pins:
        if (not isinstance(name, str) or not re.fullmatch(r"[a-zA-Z0-9._-]+", name)
                or name in (".", "..") or type(size) is not int or not 1 <= size <= MAX_BYTES
                or not isinstance(digest, str) or not re.fullmatch(r"[a-f0-9]{64}", digest)):
            raise ValueError("Invalid asset inventory")
    if len({item[0] for item in pins}) != 5 or sum(item[1] for item in pins) > 24 * 1024 * 1024:
        raise ValueError("Invalid asset inventory budget")
    return pins


def _regular(info):
    return not bool(getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT)


def _same_size_digest(file: Path, size: int, expected: str) -> bool:
    info = file.lstat()
    if not _regular(info) or not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_size != size:
        return False
    sha = hashlib.sha256()
    with file.open("rb") as handle:
        opened = os.fstat(handle.fileno())
        if (opened.st_ino, opened.st_dev, opened.st_size) != (info.st_ino, info.st_dev, size):
            return False
        remaining = size
        while remaining:
            chunk = handle.read(min(remaining, 1024 * 1024))
            if not chunk:
                return False
            sha.update(chunk)
            remaining -= len(chunk)
        return not handle.read(1) and sha.hexdigest() == expected


def hand_assets_status(root: Path, configured: str | None) -> str:
    if not configured:
        return "not-configured"
    if configured.startswith(("\\", "//")):
        return "unavailable"
    folder = Path(configured)
    if not folder.is_absolute() or ".." in folder.parts:
        return "unavailable"
    try:
        # Never follow symbolic links or NTFS junctions, including parent hops.
        for directory in (folder, *folder.parents):
            info = directory.lstat()
            if not _regular(info) or not stat.S_ISDIR(info.st_mode):
                return "unavailable"
        for name, size, digest in _pins(root):
            if not _same_size_digest(folder / name, size, digest):
                return "mismatched"
    except (OSError, ValueError, TypeError, KeyError, AttributeError, RecursionError):
        return "unavailable"
    return "verified"
