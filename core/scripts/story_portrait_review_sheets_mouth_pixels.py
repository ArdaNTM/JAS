"""Bounded RGB evidence read only from the fixed native mouth camera's actual frames."""
from __future__ import annotations

from itertools import product

import story_portrait_review_sheets as single
from story_portrait_review_sheets_mouth_values import DIMENSIONS
from story_portrait_review_sheets_pair import Q
from story_portrait_review_sheets_png import read_rgb, write_rgb

W, H = DIMENSIONS
BASE_MARGIN = 3
RING = 8
GAP = 8
ATLAS_W, ATLAS_H = 2 * W + GAP, 2 * H + GAP
THRESHOLD = 8
SHADES = ((32, 45, 59), (77, 132, 151), (106, 192, 212), (246, 183, 99), (247, 91, 83))
VOID = (13, 19, 26)
FRAME = (109, 238, 203)
RIM = (93, 116, 145)
ZONES = ("odak", "cevre")
MAPS = ("ham", "notre_gore")


def ceil_div(a, b):
    return -((-a) // b)


def focus(crop, front):
    """Use Blender's approved ortho camera right/up axes and its landscape horizontal scale."""
    matrix = front["matris_q"]
    center = crop["hedef_um"]
    scale = crop["olcek_um"]
    right, up = ([matrix[i + axis] for i in (0, 4, 8)] for axis in (0, 1))
    projections = []
    step = Q * scale
    for bounds in crop["kutular_um"]:
        for corner in product(*zip(*bounds, strict=True)):
            delta = [point - origin for point, origin in zip(corner, center, strict=True)]
            x, y = (sum(a * b for a, b in zip(delta, basis, strict=True)) for basis in (right, up))
            # Both axes use W pixels per ortho-width in landscape Blender.
            projections.append((W // 2 * step + x * W, H // 2 * step - y * W))
    left = min(x for x, _ in projections) // step - BASE_MARGIN
    top = min(y for _, y in projections) // step - BASE_MARGIN
    right_edge = ceil_div(max(x for x, _ in projections), step) + BASE_MARGIN
    bottom = ceil_div(max(y for _, y in projections), step) + BASE_MARGIN
    # No silent clamping: an offscreen ring would make the comparison smaller
    # on one side and turn quantitative evidence into a crop-dependent number.
    single.check(RING <= left < right_edge <= W - RING and RING <= top < bottom <= H - RING and
                 25 <= right_edge - left <= W - 2 * RING and 14 <= bottom - top <= H - 2 * RING,
                 "Onaylı ağız bölgesi ve çevresi kesilmeden yakın plan içine sığmalı.")
    core = [left, top, right_edge, bottom]
    wide = [left - RING, top - RING, right_edge + RING, bottom + RING]
    return {"odak": core, "cevre_disi": wide}


def in_box(x, y, box):
    left, top, right, bottom = box
    return left <= x < right and top <= y < bottom


def border(x, y, box):
    return in_box(x, y, box) and (x in (box[0], box[2] - 1) or y in (box[1], box[3] - 1))


def count_box(box):
    return (box[2] - box[0]) * (box[3] - box[1])


def pixel_codes(old, new, old_neutral, new_neutral):
    """Maximum absolute channel delta, first with then without baseline drift."""
    difference = [b - a for a, b in zip(old, new, strict=True)]
    baseline = [b - a for a, b in zip(old_neutral, new_neutral, strict=True)]
    return max(map(abs, difference)), max(abs(a - b) for a, b in zip(difference, baseline, strict=True))


def shade(code):
    return SHADES[sum(code >= step for step in (THRESHOLD, 20, 45, 90))]


def summary(samples):
    ordered = sorted(samples)
    count = len(ordered)
    single.check(count > 0, "Yakın plan ölçüm bölgesi boş.")
    # Nearest-rank p95, not interpolated: the reported code was observed.
    return {"piksel": count, "esik_ustu": sum(code >= THRESHOLD for code in ordered),
            "tepe": ordered[-1], "yuzdelik95": ordered[ceil_div(count * 95, 100) - 1],
            "ortalama_q": round(sum(ordered) * 1000 / count)}


def measure_frames(neutral_left, neutral_right, before, after, window):
    """Produce canonical visual atlas and exact (uncropped-by-reader) measurement records."""
    first0, last0, first, last = (read_rgb(image, W, H) for image in (neutral_left, neutral_right, before, after))
    core, outer = window["odak"], window["cevre_disi"]
    measurements = {kind: {zone: [] for zone in ZONES} for kind in MAPS}
    panels = [[bytearray() for _ in range(H)] for _ in range(4)]
    for y in range(H):
        for x in range(W):
            index = x * 3
            # The top panels use genuine native pixels except the two clearly
            # disclosed one-pixel outlines; stats always read the raw sources.
            if border(x, y, core):
                source_pair = (FRAME, FRAME)
            elif border(x, y, outer):
                source_pair = (RIM, RIM)
            else:
                source_pair = (first[y][index:index + 3], last[y][index:index + 3])
            panels[0][y].extend(source_pair[0])
            panels[1][y].extend(source_pair[1])
            if not in_box(x, y, outer):
                panels[2][y].extend(VOID)
                panels[3][y].extend(VOID)
                continue
            zone = "odak" if in_box(x, y, core) else "cevre"
            fields = pixel_codes(first[y][index:index + 3], last[y][index:index + 3],
                                 first0[y][index:index + 3], last0[y][index:index + 3])
            for i, kind in enumerate(MAPS):
                delta = fields[i]
                measurements[kind][zone].append(delta)
                panels[i + 2][y].extend(shade(delta))
    for groups in measurements.values():
        single.check(len(groups["odak"]) == count_box(core) and
                     len(groups["cevre"]) == count_box(outer) - count_box(core),
                     "Yerel piksel sayımı kalibre alanla aynı değil.")
    join = bytes(VOID * GAP)
    middle = [bytes(VOID * ATLAS_W)] * GAP
    board = [bytes(a) + join + bytes(b) for a, b in zip(panels[0], panels[1], strict=True)]
    board.extend(middle)
    board.extend(bytes(a) + join + bytes(b) for a, b in zip(panels[2], panels[3], strict=True))
    output = write_rgb(board, ATLAS_W, ATLAS_H)
    return {kind: {zone: summary(data) for zone, data in groups.items()}
            for kind, groups in measurements.items()}, output
