"""Allowlist optional native Ollama terminal timings for Core-only live metrics."""
from dataclasses import dataclass
from typing import Mapping


@dataclass(frozen=True, slots=True)
class OllamaStageTiming:
    load_ms: int | None
    prompt_ms: int | None
    generation_ms: int | None

    @classmethod
    def from_terminal(cls, event: Mapping[str, object]) -> "OllamaStageTiming":
        # https://docs.ollama.com/api/chat documents these integer nanoseconds.
        # Missing or malformed metrics are unknown, not zero. Never retain
        # tokens, logprobs, content, timestamps or unbounded provider metadata.
        def duration(key: str) -> int | None:
            value = event.get(key)
            if type(value) is not int or not 0 <= value <= 60_000_000_000:
                return None
            return round(value / 1_000_000)

        return cls(duration("load_duration"), duration("prompt_eval_duration"), duration("eval_duration"))
