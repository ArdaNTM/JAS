"""Fixed nine-pixel review samples; every portable board is independently recountable."""
from __future__ import annotations

import story_portrait_review_sheets as single
from story_portrait_review_sheets_mouth_excerpt_pixels import SHOTS, region, stable_png
from story_portrait_review_sheets_mouth_pixels import H, W, pixel_codes, summary
from story_portrait_review_sheets_png import read_rgb

RADIUS = 4
TILE = 2 * RADIUS + 1
GAP = 2
PITCH = TILE + GAP
DIMENSION = TILE + PITCH
VOID = bytes((20, 29, 39))
MAX_BOARD = 1800


def valid_point(xy, box):
    w, h = region(box)
    single.check(type(xy) is list and len(xy) == 2 and all(type(n) is int for n in xy) and
                 RADIUS <= xy[0] < w - RADIUS and RADIUS <= xy[1] < h - RADIUS,
                 "İşaretin dokuz piksellik çevresi doğrulanmış ağız odağının içinde kalmalı.")
    return [box[0] + xy[0], box[1] + xy[1]]


def clip_window(raw, location):
    x, y = location
    source = read_rgb(raw, W, H)
    return [row[(x - RADIUS) * 3:(x + RADIUS + 1) * 3] for row in source[y - RADIUS:y + RADIUS + 1]]


def build_board(patches):
    a, b, c, d = (patches[k] for k in SHOTS)
    cols = VOID * GAP
    board = [x + cols + y for x, y in zip(a, b, strict=True)]
    board.extend([VOID * DIMENSION] * GAP)
    board.extend(x + cols + y for x, y in zip(c, d, strict=True))
    return stable_png(board, DIMENSION, DIMENSION)


def read_board(raw):
    board = read_rgb(raw, DIMENSION, DIMENSION)
    tiles = {}
    for i, key in enumerate(SHOTS):
        column = PITCH * (i % 2)
        top = PITCH * (i // 2)
        tiles[key] = [row[column * 3:(column + TILE) * 3] for row in board[top:top + TILE]]
    # Unknown gutters or embedded PNG metadata would be an undeclared fifth
    # channel. Reassemble the exact allowed bytes, not just decoded colors.
    single.check(raw == build_board(tiles), "İşaret levhası yalnız dört sabit yerel örnek ve kanonik RGB içermeli.")
    return tiles


def measurements(tiles):
    center = {}
    codes, adjusted = [], []
    for y in range(TILE):
        for x in range(TILE):
            samples = {key: list(tiles[key][y][x * 3:x * 3 + 3]) for key in SHOTS}
            old0, new0, old, new = (samples[key] for key in SHOTS)
            ham, relative = pixel_codes(old, new, old0, new0)
            codes.append(ham)
            adjusted.append(relative)
            if x == y == RADIUS:
                center = {"rgb": samples, "ham": ham, "notre_gore": relative}
    return center, {"ham": summary(codes), "notre_gore": summary(adjusted)}
