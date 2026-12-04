#!/usr/bin/env python3
"""Exercise the actual native-to-scene adapter on two pinned developer fixtures."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import stat
import subprocess
import sys

from check_offline_hand_frame import infer_hands
from check_offline_hand_models import route_free_linux_workspace

FIXTURES = (
    (313215, "7172b407f8cb60ecf9e12b350489ce3079066c4a029d7b20f247cc0df984b61e"),
    (252015, "f451f6e4f2b792c4676d89f8a9d1ba639799baa6535ae9989d83fe6769d385f8"),
)


def checked_fixture(path, size, digest):
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_size != size or info.st_nlink != 1:
        raise ValueError("Invalid fixture")
    with path.open("rb") as handle:
        raw = handle.read(size + 1)
    if len(raw) != size or hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError("Invalid fixture")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("assets", type=Path)
    parser.add_argument("positive", type=Path)
    parser.add_argument("blank", type=Path)
    args = parser.parse_args()
    try:
        if not route_free_linux_workspace():
            raise ValueError("Proof requires a route-free isolated workspace")
        payload = []
        for fixture, (size, digest), expected in zip((args.positive, args.blank), FIXTURES, (1, 0), strict=True):
            checked_fixture(fixture, size, digest)
            hands = infer_hands(args.assets, fixture)
            if len(hands) != expected:
                raise ValueError("Unexpected fixture inference")
            payload.append({"schema": "aura.offline-hand-observations.v1",
                            "hands": [{"confidence": hand.confidence, "points": hand.points} for hand in hands]})
        driver = Path(__file__).resolve().parents[1] / "aura-ui" / "tests" / "offline-scene-hand-proof.mjs"
        result = subprocess.run(["node", "--experimental-strip-types", str(driver)], text=True,
                                input=json.dumps(payload, allow_nan=False, separators=(",", ":")),
                                capture_output=True, timeout=15, check=False)
        if result.returncode or result.stdout.strip() != "offline-scene-hand-proof: passed":
            raise ValueError("Scene adapter did not pass")
    except Exception:
        print("Offline scene hand proof unavailable or failed.", file=sys.stderr)
        return 2
    print(result.stdout.strip())
    return 0


if __name__ == "__main__":
    sys.exit(main())
