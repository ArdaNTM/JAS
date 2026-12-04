#!/usr/bin/env python3
"""Developer-only positive hand frame proof with independently implemented geometry.

Model layout and palm references: OpenCV Zoo (Apache-2.0), commit
48b10fa505aeb51fbd127fc60a5c660040e823b7. No vendor code is executed.
"""
from __future__ import annotations

import argparse
from dataclasses import dataclass
import json
import math
from pathlib import Path
import re
import stat
import sys

from check_offline_hand_models import MODELS, model_bytes, route_free_linux_workspace

MAX_WIDTH = 960
MAX_HEIGHT = 960
MAX_FIXTURE_BYTES = MAX_WIDTH * MAX_HEIGHT * 3 + 64
PALM_SIZE = 192
HAND_SIZE = 224


def read_ppm(path: Path) -> tuple[int, int, bytes]:
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_size > MAX_FIXTURE_BYTES or info.st_nlink != 1:
        raise ValueError("Invalid fixture")
    with path.open("rb") as handle:
        raw = handle.read(MAX_FIXTURE_BYTES + 1)
    head = re.match(rb"P6\n([1-9][0-9]{0,2}) ([1-9][0-9]{0,2})\n255\n", raw)
    if not head:
        raise ValueError("Only canonical fixed RGB PPM fixtures are accepted")
    w, h = map(int, head.groups())
    payload = raw[head.end():]
    if not 16 <= w <= MAX_WIDTH or not 16 <= h <= MAX_HEIGHT or len(payload) != w * h * 3:
        raise ValueError("Invalid image budget")
    return w, h, payload


def palm_anchors():
    return tuple(((x + 0.5) / grid, (y + 0.5) / grid)
                 for grid, repetitions in ((24, 2), (12, 6))
                 for y in range(grid) for x in range(grid)
                 for _ in range(repetitions))


def crop_corners(points):
    """Three source corners of a square oriented by wrist and middle-finger base."""
    wrist, middle = points[0], points[2]
    dx, dy = middle[0] - wrist[0], middle[1] - wrist[1]
    distance = math.hypot(dx, dy)
    if not math.isfinite(distance) or distance < 3:
        raise ValueError("Palm orientation unavailable")
    up = (dx / distance, dy / distance)
    right = (-up[1], up[0])
    horiz = [right[0] * x + right[1] * y for x, y in points]
    vert = [up[0] * x + up[1] * y for x, y in points]
    w, h = max(horiz) - min(horiz), max(vert) - min(vert)
    half = 1.5 * max(w, h)
    if not math.isfinite(half) or half < 5 or half > 1500:
        raise ValueError("Palm crop outside bounds")
    mid_x = (min(horiz) + max(horiz)) / 2
    mid_y = (min(vert) + max(vert)) / 2 + 0.4 * h
    return tuple((right[0] * x + up[0] * y, right[1] * x + up[1] * y)
                 for x, y in ((mid_x - half, mid_y + half),
                              (mid_x + half, mid_y + half), (mid_x - half, mid_y - half)))


def _nets_and_runtime(folder):
    if not route_free_linux_workspace():
        raise ValueError("Inference requires a route-free isolated workspace")
    if folder.is_symlink() or not folder.is_dir():
        raise ValueError("Select an existing asset directory")
    assets = {role: model_bytes(folder, spec) for role, spec in MODELS.items()}
    import cv2
    import numpy as np
    if cv2.__version__ != "4.12.0" or np.__version__ != "2.2.6":
        raise ValueError("Unreviewed developer runtime")
    cv2.setNumThreads(1)
    nets = {}
    for role, raw in assets.items():
        net = cv2.dnn.readNetFromONNX(np.frombuffer(raw, dtype=np.uint8))
        net.setPreferableBackend(cv2.dnn.DNN_BACKEND_OPENCV)
        net.setPreferableTarget(cv2.dnn.DNN_TARGET_CPU)
        nets[role] = net
    return cv2, np, nets


def _forward(net, role, image, np):
    names = ("Identity", *(f"Identity_{i}" for i in range(1, len(MODELS[role].output_shapes))))
    if tuple(net.getUnconnectedOutLayersNames()) != names:
        raise ValueError("Invalid output names")
    net.setInput(image[None].astype(np.float32) / 255)
    output = net.forward(names)
    if tuple(item.shape for item in output) != MODELS[role].output_shapes or not all(
        np.isfinite(item).all() for item in output
    ):
        raise ValueError("Invalid output")
    return output


@dataclass(frozen=True)
class HandObservation:
    confidence: float
    points: tuple[tuple[float, float], ...]


def infer_hands(folder: Path, fixture: Path) -> tuple[HandObservation, ...]:
    cv, np, nets = _nets_and_runtime(folder)
    w, h, pixels = read_ppm(fixture)
    rgb = np.frombuffer(pixels, dtype=np.uint8).reshape((h, w, 3))
    ratio = PALM_SIZE / max(w, h)
    sw, sh = max(1, round(w * ratio)), max(1, round(h * ratio))
    pad_x, pad_y = (PALM_SIZE - sw) // 2, (PALM_SIZE - sh) // 2
    frame = np.zeros((PALM_SIZE, PALM_SIZE, 3), dtype=np.uint8)
    frame[pad_y:pad_y + sh, pad_x:pad_x + sw] = cv.resize(rgb, (sw, sh), interpolation=cv.INTER_AREA)
    boxes, logits = _forward(nets["palm"], "palm", frame, np)
    # 0.70 palm probability implies raw logit >= log(0.7/0.3).
    scores = logits[0, :, 0]
    ranked = [int(i) for i in np.argsort(-scores, kind="stable")[:64] if scores[i] >= 0.84729786]
    anchors = palm_anchors()
    rows, locations, certainty = [], [], []
    for i in ranked:
        cx, cy = anchors[i]
        dx, dy, bw, bh = (float(n) for n in boxes[0, i, :4])
        if not 4 <= bw <= PALM_SIZE * 2 or not 4 <= bh <= PALM_SIZE * 2:
            continue
        rows.append((cx * PALM_SIZE + dx - bw / 2, cy * PALM_SIZE + dy - bh / 2, bw, bh))
        locations.append(tuple(((cx * PALM_SIZE + float(x) - pad_x) * w / sw,
                                (cy * PALM_SIZE + float(y) - pad_y) * h / sh)
                               for x, y in boxes[0, i, 4:].reshape(7, 2)))
        certainty.append(1.0 / (1.0 + math.exp(-float(scores[i]))))
    if not rows:
        return ()
    keep = cv.dnn.NMSBoxes(rows, certainty, 0.69, 0.30)
    destination = np.float32(((0, 0), (HAND_SIZE, 0), (0, HAND_SIZE)))
    result = []
    for index in keep[:4]:
        try:
            source = np.float32(crop_corners(locations[int(index)]))
        except ValueError:
            continue
        to_crop = cv.getAffineTransform(source, destination)
        crop = cv.warpAffine(rgb, to_crop, (HAND_SIZE, HAND_SIZE))
        screen, confidence, _, _ = _forward(nets["landmarks"], "landmarks", crop, np)
        if not 0.8 <= float(confidence[0, 0]) <= 1.0:
            continue
        points = screen.reshape(21, 3)
        coords = cv.transform(points[:, :2][None], cv.invertAffineTransform(to_crop))[0]
        normalized = coords / (w, h)
        if not np.isfinite(normalized).all() or np.any(normalized < -0.02) or np.any(normalized > 1.02):
            continue
        result.append(HandObservation(float(confidence[0, 0]),
                                      tuple((float(x), float(y)) for x, y in np.clip(normalized, 0.0, 1.0))))
        if len(result) == 2:
            break
    return tuple(result)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("asset_directory", type=Path)
    parser.add_argument("fixture", type=Path)
    args = parser.parse_args()
    try:
        hands = infer_hands(args.asset_directory, args.fixture)
    except Exception:
        print("Offline hand frame verification unavailable or failed.", file=sys.stderr)
        return 2
    # Deliberately omit the image, coordinates, filenames and model internals.
    print(json.dumps({"schema": "aura.offline-hand-frame.v1", "hand_count": len(hands),
                      "points_per_hand": [len(hand.points) for hand in hands],
                      "live_camera_used": False, "windows_verified": False}))
    return 0 if hands else 1


if __name__ == "__main__":
    sys.exit(main())
