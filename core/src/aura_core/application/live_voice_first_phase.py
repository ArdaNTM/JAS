"""Allowlisted timing of the exact first textual delta of one local turn.

This is not provider metadata, a physical audio observation, a trace ID or
an authorization grant. It may attach to a nonempty first delta after the
existing native-stream checks, without another ASGI wait or wire record.
"""
from __future__ import annotations

import math
from typing import TypedDict


class FirstVoiceCorePhase(TypedDict, total=False):
    v: int
    admission_ms: int
    model_check_ms: int
    provider_to_first_text_ms: int


def _elapsed_ms(start: float, end: float) -> int | None:
    if not math.isfinite(start) or not math.isfinite(end) or start < 0:
        return None
    milliseconds = (end - start) * 1_000
    if not 0 <= milliseconds <= 60_000:
        return None
    return round(milliseconds)


def first_voice_core_phase(
    offered_at: float,
    provider_started_at: float | None,
    first_text_at: float | None,
    model_check_ms: float | None,
) -> FirstVoiceCorePhase | None:
    if provider_started_at is None or first_text_at is None:
        return None
    admission = _elapsed_ms(offered_at, provider_started_at)
    first_text = _elapsed_ms(provider_started_at, first_text_at)
    if admission is None or first_text is None:
        return None
    result: FirstVoiceCorePhase = {
        "v": 1,
        "admission_ms": admission,
        "provider_to_first_text_ms": first_text,
    }
    if model_check_ms is not None and math.isfinite(model_check_ms) and 0 <= model_check_ms <= 60_000:
        catalog = round(model_check_ms)
        if catalog <= admission:
            result["model_check_ms"] = catalog
    return result
