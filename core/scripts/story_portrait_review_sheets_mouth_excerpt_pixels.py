"""Focus-only raster extraction and independent replay of a very small AURA handoff."""
from __future__ import annotations

import struct
import zlib

import story_portrait_review_sheets as single
from story_portrait_review_sheets_mouth_pixels import H, RING, W, pixel_codes, shade, summary
from story_portrait_review_sheets_png import SIGNATURE, chunk, read_rgb

SHOTS = ("once-notr", "sonra-notr", "once-bicim", "sonra-bicim")
MAPS = ("ham", "notre-gore")
MAX_CROP = 160_000


def region(box):
    single.check(type(box) is list and len(box) == 4 and all(type(n) is int for n in box),
                 "Ağız odağı yalnız dört sınırlı tamsayı koordinatıdır.")
    left, top, right, bottom = box
    single.check(RING <= left < right <= W - RING and RING <= top < bottom <= H - RING and
                 25 <= right - left <= W - 2 * RING and 14 <= bottom - top <= H - 2 * RING,
                 "Ağız kesiti yalnız kalibre yakın planın doğrulanmış odağını içermeli.")
    return right - left, bottom - top


def stable_png(rows, width, height):
    """Fixed RGB/filter-0/stored DEFLATE layout for an approved small crop."""
    single.check(0 < width <= W - 2 * RING and 0 < height <= H - 2 * RING,
                 "Kesitin kanonik RGB satırları sabit ölçülerde olmalı.")
    return stored_rgb(rows, width, height)


def stored_rgb(rows, width, height):
    """Lossless byte-identical encoding for bounded crop or follow-up review boards."""
    single.check(type(width) is int and type(height) is int and 0 < width <= 224 and 0 < height <= 340 and
                 len(rows) == height and all(type(row) is bytes and len(row) == width * 3 for row in rows),
                 "Yerel kanonik RGB levhası sabit boyuta uymuyor.")
    payload = b"".join(b"\x00" + row for row in rows)
    # RFC 1950 wrapper around RFC 1951 stored blocks, with fixed chunking.
    # This preserves exact bytes across operating systems and zlib encoders;
    # receiver still checks all payload and CRC/Adler bytes using the reader.
    wrapped = bytearray(b"\x78\x01")
    for start in range(0, len(payload), 65535):
        block = payload[start:start + 65535]
        wrapped.append(int(start + len(block) == len(payload)))
        wrapped.extend(struct.pack("<HH", len(block), 0xFFFF ^ len(block)))
        wrapped.extend(block)
    wrapped.extend(struct.pack(">I", zlib.adler32(payload)))
    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return SIGNATURE + chunk(b"IHDR", header) + chunk(b"IDAT", wrapped) + chunk(b"IEND", b"")


def crop(source, box):
    left, top, right, bottom = box
    width, height = region(box)
    frame = read_rgb(source, W, H)
    contents = [line[left * 3:right * 3] for line in frame[top:bottom]]
    return stable_png(contents, width, height)


def replay(data, box):
    width, height = region(box)
    first, last, before, after = [read_rgb(data[k], width, height) for k in SHOTS]
    measurements = ([], [])
    maps = ([], [])
    for lines in zip(first, last, before, after, strict=True):
        colors = (bytearray(), bytearray())
        for x in range(0, width * 3, 3):
            old0, new0, old, new = (v[x:x + 3] for v in lines)
            direct, relative = pixel_codes(old, new, old0, new0)
            for i, change in enumerate((direct, relative)):
                measurements[i].append(change)
                colors[i].extend(shade(change))
        for i in range(len(MAPS)):
            maps[i].append(bytes(colors[i]))
    return ({key: summary(value) for key, value in zip(MAPS, measurements, strict=True)},
            {key: stable_png(value, width, height) for key, value in zip(MAPS, maps, strict=True)})


def point(data, box, x, y):
    w, h = region(box)
    single.check(type(x) is int and type(y) is int and 0 <= x < w and 0 <= y < h,
                 "İşaretlenecek piksel seçilen yerel ağız kesitinin içinde olmalı.")
    colors = {key: list(read_rgb(data[key], w, h)[y][x * 3:x * 3 + 3]) for key in SHOTS}
    first, last, before, after = (colors[key] for key in SHOTS)
    direct, relative = pixel_codes(before, after, first, last)
    return {"kesit_xy": [x, y], "kare_xy": [box[0] + x, box[1] + y], "rgb": colors,
            "ham": direct, "notre_gore": relative}
