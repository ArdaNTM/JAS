#!/usr/bin/env python3
"""Development-only OpenCV DNN smoke test with pinned assets and no camera."""
from __future__ import annotations

import argparse
from dataclasses import dataclass
import hashlib
import json
from pathlib import Path
import stat
import sys
import time


@dataclass(frozen=True)
class Model:
    filename: str
    sha256: str
    byte_count: int
    input_size: int
    output_shapes: tuple[tuple[int, ...], ...]


MODELS = {
    "palm": Model(
        "palm_detection_mediapipe_2023feb.onnx",
        "78ff51c38496b7fc8b8ebdb6cc8c1abb02fa6c38427c6848254cdaba57fcce7c",
        3905734, 192, ((1, 2016, 18), (1, 2016, 1)),
    ),
    "landmarks": Model(
        "handpose_estimation_mediapipe_2023feb.onnx",
        "db0898ae717b76b075d9bf563af315b29562e11f8df5027a1ef07b02bef6d81c",
        4099621, 224, ((1, 63), (1, 1), (1, 1), (1, 63)),
    ),
}


def model_bytes(folder: Path, model: Model) -> bytes:
    path = folder / model.filename
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_size != model.byte_count or info.st_nlink != 1:
        raise ValueError("Invalid asset shape or byte count")
    with path.open("rb") as handle:
        raw = handle.read(model.byte_count + 1)
    if len(raw) != model.byte_count or hashlib.sha256(raw).hexdigest() != model.sha256:
        raise ValueError("Asset digest mismatch")
    return raw


def route_free_linux_workspace(proc: Path = Path("/proc/net")) -> bool:
    # Loopback only, with no route to a non-loopback interface.
    if sys.platform != "linux":
        return False
    try:
        devices = (proc / "dev").read_text(encoding="ascii").splitlines()[2:]
        routes4 = (proc / "route").read_text(encoding="ascii").splitlines()[1:]
        path6 = proc / "ipv6_route"
        routes6 = path6.read_text(encoding="ascii").splitlines() if path6.is_file() else []
        return (len(devices) == 1 and devices[0].partition(":")[0].strip() == "lo"
                and not routes4 and all(line.split()[-1:] == ["lo"] for line in routes6))
    except (OSError, UnicodeError):
        return False


def run_smoke(folder: Path) -> dict:
    if not route_free_linux_workspace():
        raise ValueError("OpenCV inference requires an isolated, route-free Linux workspace")
    if folder.is_symlink() or not folder.is_dir():
        raise ValueError("Select an existing asset directory")
    assets = {role: model_bytes(folder, spec) for role, spec in MODELS.items()}

    import cv2
    import numpy as np

    if cv2.__version__ != "4.12.0" or np.__version__ != "2.2.6":
        raise ValueError("Only the reviewed development runtime is supported")
    cv2.setNumThreads(1)
    results = {}
    for role, spec in MODELS.items():
        started = time.perf_counter()
        net = cv2.dnn.readNetFromONNX(np.frombuffer(assets[role], dtype=np.uint8))
        load_ms = (time.perf_counter() - started) * 1000
        net.setPreferableBackend(cv2.dnn.DNN_BACKEND_OPENCV)
        net.setPreferableTarget(cv2.dnn.DNN_TARGET_CPU)
        frame = np.zeros((1, spec.input_size, spec.input_size, 3), dtype=np.float32)
        names = net.getUnconnectedOutLayersNames()
        expected_names = ("Identity", *(f"Identity_{i}" for i in range(1, len(spec.output_shapes))))
        if tuple(names) != expected_names:
            raise ValueError("Unexpected ONNX output names")
        timings = []
        for _ in range(3):
            started = time.perf_counter()
            net.setInput(frame)
            output = net.forward(names)
            timings.append(round((time.perf_counter() - started) * 1000, 2))
            if tuple(item.shape for item in output) != spec.output_shapes or not all(
                np.isfinite(item).all() for item in output
            ):
                raise ValueError("Unexpected ONNX output")
            # The palm detector emits logits; hand presence emits a probability.
            limit = 0.0 if role == "palm" else 0.5
            if float(output[1].max()) >= limit:
                raise ValueError("Unexpected positive gesture signal on blank input")
        results[role] = {"output_contract": "verified", "load_ms": round(load_ms, 2),
                         "first_ms": timings[0], "next_ms": timings[1:]}

    return {
        "schema": "aura.offline-hand-model-smoke.v1", "status": "synthetic-onnx-forward-passed",
        "workspace_network": "linux-loopback-only-no-route", "models": results,
        "live_camera_used": False, "hand_tracking_verified": False, "windows_verified": False,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("asset_directory", type=Path)
    args = parser.parse_args()
    try:
        report = run_smoke(args.asset_directory)
    except Exception:
        print("Offline hand model smoke test unavailable or failed.", file=sys.stderr)
        return 1
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
