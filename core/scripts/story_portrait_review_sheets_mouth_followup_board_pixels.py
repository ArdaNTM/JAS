"""Lossless 12× B-C evidence on the 81 genuinely approved native pixel rays."""
from __future__ import annotations

import struct

import story_portrait_review_sheets as single
from story_portrait_review_sheets_mouth_excerpt_pixels import stored_rgb
from story_portrait_review_sheets_mouth_followup_pixels import LIMIT, series
from story_portrait_review_sheets_mouth_marks_pixels import TILE
from story_portrait_review_sheets_mouth_pixels import pixel_codes, shade

ZOOM = 12
GAP = 8
SPAN = TILE * ZOOM
WIDTH, HEIGHT = SPAN * 2 + GAP, SPAN * 3 + GAP * 2
VOID = bytes((13, 19, 26))
STRUCT = struct.Struct("<hhhh")
CHANNELS = ("ham", "notre_gore", "ham_yon", "notre_gore_yon")
TOWARD = ((56, 109, 101), (59, 155, 124), (79, 205, 157), (143, 239, 177))
AWAY = ((115, 77, 94), (163, 91, 126), (209, 113, 158), (250, 161, 197))
NEUTRAL = (32, 45, 59)
MAX_BOARD = 230_000
CODE_BYTES = STRUCT.size * TILE**2


def signed_shade(code):
    if abs(code) < LIMIT:
        return NEUTRAL
    level = sum(abs(code) >= fence for fence in (20, 45, 90))
    return (TOWARD if code < 0 else AWAY)[level]


def encode(codes):
    single.check(len(codes) == TILE * TILE, "İzlem levhası tam 81 kod noktası gerektirir.")
    for raw, adjusted, raw_sign, adjusted_sign in codes:
        single.check(all(type(value) is int for value in (raw, adjusted, raw_sign, adjusted_sign)) and
                     0 <= raw <= 255 and 0 <= adjusted <= 510 and abs(raw_sign) <= 255 and abs(adjusted_sign) <= 510,
                     "Yerel izlem renk kodu belirlenen aralığın dışında.")
    return b"".join(STRUCT.pack(*r) for r in codes)


def decode(raw):
    single.check(len(raw) == CODE_BYTES, "İzlem renk kodları sabit 648 bayt olmalı.")
    result = list(STRUCT.iter_unpack(raw))
    _ = encode(result)
    return result


def code_data(previous, next_board):
    before_pics, after_pics = [], []
    complete = []
    for (a0, b0, a, b), (a0_again, c0, a_again, c) in zip(series(previous), series(next_board), strict=True):
        single.check(a0 == a0_again and a == a_again, "Aynı işaretin başlangıç pikselleri birebir eşleşmiyor.")
        b_mag = pixel_codes(a, b, a0, b0)
        c_mag = pixel_codes(a, c, a0, c0)
        pair = pixel_codes(b, c, b0, c0)
        complete.append((*pair, *(right - left for left, right in zip(b_mag, c_mag, strict=True))))
        before_pics.append(b)
        after_pics.append(c)
    return before_pics, after_pics, complete


def stretch(tiles):
    result = []
    for y in range(TILE):
        row = b"".join(bytes(tiles[y * TILE + x]) * ZOOM for x in range(TILE))
        result.extend([row] * ZOOM)
    return result


def raster(before, after, codes):
    panels = [
        stretch(before), stretch(after),
        stretch([shade(row[0]) for row in codes]), stretch([shade(row[1]) for row in codes]),
        stretch([signed_shade(row[2]) for row in codes]), stretch([signed_shade(row[3]) for row in codes]),
    ]
    divider = VOID * GAP
    all_rows = []
    for i in range(0, len(panels), 2):
        if i:
            all_rows.extend([VOID * WIDTH] * GAP)
        all_rows.extend(x + divider + y for x, y in zip(panels[i], panels[i + 1], strict=True))
    return stored_rgb(all_rows, WIDTH, HEIGHT)


def build(previous, next_board):
    before, after, pixels = code_data(previous, next_board)
    visual = raster(before, after, pixels)
    single.check(len(visual) <= MAX_BOARD, "12 kat izlem levhası sınırı aşıyor.")
    return visual, encode(pixels)
