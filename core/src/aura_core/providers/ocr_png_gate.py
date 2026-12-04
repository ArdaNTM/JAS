"""Canonicalize a bounded screenshot PNG before passing it to a native OCR tool."""
from __future__ import annotations

import struct
import zlib

_SIGNATURE = b"\x89PNG\r\n\x1a\n"
_MAX_BYTES = 8 * 1024 * 1024
_MAX_PIXELS = 4 * 1024 * 1024
_MAX_CHUNKS = 128
_DROP = {b"pHYs", b"gAMA", b"sRGB", b"cHRM", b"tEXt", b"iTXt", b"zTXt", b"iCCP", b"tIME", b"eXIf"}


def _chunk(kind: bytes, payload: bytes) -> bytes:
    return struct.pack(">I", len(payload)) + kind + payload + struct.pack(">I", zlib.crc32(kind + payload))


def normalize_ocr_png(image: bytes) -> bytes:
    """Return only IHDR/IDAT/IEND for 8-bit, non-interlaced gray/RGB/RGBA."""
    if type(image) is not bytes or not 45 <= len(image) <= _MAX_BYTES or not image.startswith(_SIGNATURE):
        raise ValueError("A bounded screenshot PNG is required for local OCR")
    pos = 8
    header = None
    scanline = height = 0
    pieces: list[bytes] = []
    data_ended = False
    for _ in range(_MAX_CHUNKS):
        if pos + 12 > len(image):
            break
        size, kind = struct.unpack_from(">I4s", image, pos)
        end = pos + 12 + size
        if end > len(image):
            break
        payload = image[pos + 8:end - 4]
        if zlib.crc32(kind + payload) != struct.unpack_from(">I", image, end - 4)[0]:
            raise ValueError("OCR PNG chunk checksum mismatch")
        if header is None:
            if kind != b"IHDR" or size != 13:
                raise ValueError("OCR PNG image header is invalid")
            width, height, bits, color, compression, filtering, interlace = struct.unpack(">IIBBBBB", payload)
            channels = {0: 1, 2: 3, 6: 4}.get(color)
            if (not 1 <= width <= 4096 or not 1 <= height <= 4096 or width * height > _MAX_PIXELS
                    or bits != 8 or channels is None or any((compression, filtering, interlace))):
                raise ValueError("OCR PNG geometry or format is unsupported")
            header = payload
            scanline = 1 + width * channels
        elif kind == b"IDAT" and not data_ended:
            pieces.append(payload)
        elif kind == b"IEND" and not size and end == len(image) and pieces:
            compressed = b"".join(pieces)
            inflater = zlib.decompressobj()
            expected = height * scanline
            try:
                raw = inflater.decompress(compressed, expected + 1)
            except zlib.error as exc:
                raise ValueError("OCR PNG data is invalid") from exc
            if (len(raw) != expected or not inflater.eof or inflater.unconsumed_tail
                    or inflater.unused_data or any(value > 4 for value in raw[::scanline])):
                raise ValueError("OCR PNG scanlines do not match the bounded image geometry")
            return _SIGNATURE + _chunk(b"IHDR", header) + _chunk(b"IDAT", compressed) + _chunk(b"IEND", b"")
        elif kind in _DROP:
            data_ended = data_ended or bool(pieces)
        else:
            raise ValueError("Unsupported OCR PNG chunk or ordering")
        pos = end
    raise ValueError("OCR PNG is incomplete")
