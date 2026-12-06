"""Normal microphone-free codec fixtures for the production local STT decoder."""
from __future__ import annotations

import io
from pathlib import Path
from importlib.metadata import version
from fractions import Fraction
import tomllib
import wave

import av
import numpy as np
import pytest

from aura_core.application.full_duplex_session import FasterWhisperRecognizer

SOURCE_RATE = 48_000
TARGET_RATE = 16_000
TONE_HZ = 480
SOURCE_BLOCK = 960


def _tone() -> np.ndarray:
    t = np.arange(SOURCE_RATE, dtype=np.float64) / SOURCE_RATE
    return (0.25 * np.sin(2 * np.pi * TONE_HZ * t)).astype(np.float32)


def _wave(samples: np.ndarray) -> bytes:
    output = io.BytesIO()
    with wave.open(output, "wb") as target:
        target.setparams((1, 2, SOURCE_RATE, 0, "NONE", "not compressed"))
        target.writeframes((samples * 32767).astype("<i2").tobytes())
    return output.getvalue()


def _opus(samples: np.ndarray, fmt: str) -> bytes:
    output = io.BytesIO()
    with av.open(output, "w", format=fmt) as container:
        stream = container.add_stream("libopus", rate=SOURCE_RATE)
        stream.layout = "mono"
        for start in range(0, samples.size, SOURCE_BLOCK):
            frame = av.AudioFrame.from_ndarray(
                samples[None, start : start + SOURCE_BLOCK],
                format="fltp",
                layout="mono",
            )
            frame.sample_rate = SOURCE_RATE
            frame.time_base = Fraction(1, SOURCE_RATE)
            frame.pts = start
            for packet in stream.encode(frame):
                container.mux(packet)
        for packet in stream.encode():
            container.mux(packet)
    return output.getvalue()


def test_runtime_audio_decoder_matches_lock() -> None:
    lockfile = Path(__file__).resolve().parents[1] / "uv.lock"
    with lockfile.open("rb") as file:
        locked = tomllib.load(file)
    [pin] = [item["version"] for item in locked["package"] if item["name"] == "av"]
    assert av.__version__ == version("av") == pin


@pytest.mark.parametrize("fmt", ["wav", "webm", "ogg"])
def test_normal_audio_container_decodes_to_mono_16khz(fmt: str) -> None:
    samples = _tone()
    encoded = _wave(samples) if fmt == "wav" else _opus(samples, fmt)
    result = FasterWhisperRecognizer._decode_audio(encoded)
    assert result.dtype == np.float32
    assert result.shape == (TARGET_RATE,)
    assert np.isfinite(result).all()
    # Ignore codec edges and verify that the same audible tone survived decoding.
    interior = result[1_000:15_000]
    freq = np.fft.rfftfreq(interior.size, d=1 / TARGET_RATE)
    peak = freq[np.argmax(np.abs(np.fft.rfft(interior)))]
    assert abs(peak - TONE_HZ) <= 2
    assert 0.13 <= np.sqrt(np.mean(interior**2)) <= 0.22
