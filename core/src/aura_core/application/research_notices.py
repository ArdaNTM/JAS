"""A bounded, process-local inbox for an authenticated research requester."""
from __future__ import annotations

from collections import deque
from dataclasses import dataclass
from threading import Lock
from time import time
from uuid import uuid4


@dataclass(frozen=True, slots=True)
class _Notice:
    owner: str
    notice_id: str
    created_ms: int


class ResearchCompletionNotices:
    """Stores no directive, result, task binding, credential, or provider text."""

    _RETENTION_MS = 60_000

    def __init__(self) -> None:
        self._lock = Lock()
        self._rows: deque[_Notice] = deque(maxlen=64)

    def publish(self, *, principal_id: str) -> None:
        with self._lock:
            self._rows.append(_Notice(principal_id, uuid4().hex, int(time() * 1000)))

    def latest(self, *, principal_id: str) -> dict[str, str | int] | None:
        now = int(time() * 1000)
        with self._lock:
            for candidate in reversed(self._rows):
                if candidate.owner == principal_id and 0 <= now - candidate.created_ms <= self._RETENTION_MS:
                    return {"notice_id": candidate.notice_id, "created_ms": candidate.created_ms,
                            "code": "research_completed"}
        return None
