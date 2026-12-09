"""Recount an approved revision follow-up on exactly the same nine-pixel native patch."""
from __future__ import annotations

import story_portrait_review_sheets as single
from story_portrait_review_sheets_mouth_marks_pixels import RADIUS, TILE, read_board
from story_portrait_review_sheets_mouth_pixels import pixel_codes, summary

LIMIT = 3
FEATURES = ("ham", "notre_gore")


def series(board):
    raw = read_board(board)
    return [([tuple(raw[key][y][x * 3:x * 3 + 3]) for key in ("once-notr", "sonra-notr", "once-bicim", "sonra-bicim")])
            for y in range(TILE) for x in range(TILE)]


def trend(previous_values, candidate_values):
    deltas = [v - u for u, v in zip(previous_values, candidate_values, strict=True)]
    count = len(deltas)
    return {"piksel": count, "yaklasan": sum(value <= -LIMIT for value in deltas),
            "uzaklasan": sum(value >= LIMIT for value in deltas),
            "esige_gore_ayni": sum(-LIMIT < value < LIMIT for value in deltas),
            "ortalama_degisimi_q": round(sum(deltas) * 1000 / count),
            "en_az": min(deltas), "en_cok": max(deltas)}


def followup(previous, candidate):
    notes = []
    for (a0, b0, a, b), (a0_new, c0, a_new, c) in zip(series(previous), series(candidate), strict=True):
        # Even with matching parent manifests, never compare a translated,
        # recompressed color-space-converted or independently altered A.
        single.check(a0 == a0_new and a == a_new, "İki kartın ortak başlangıç pikselleri birebir aynı değil.")
        notes.append((pixel_codes(a, b, a0, b0), pixel_codes(a, c, a0, c0), pixel_codes(b, c, b0, c0)))
    at_center = notes[RADIUS * TILE + RADIUS]
    return {measure: {
                "merkez": {
                    "onceki_uzaklik": at_center[0][i], "yeni_uzaklik": at_center[1][i],
                    "fark": at_center[1][i] - at_center[0][i], "iki_aday_farki": at_center[2][i],
                },
                "odaga_uzaklik_degisimi": trend([row[0][i] for row in notes], [row[1][i] for row in notes]),
                "iki_aday_dogrudan": summary([row[2][i] for row in notes]),
            } for i, measure in enumerate(FEATURES)}
