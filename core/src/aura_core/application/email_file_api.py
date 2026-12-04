"""Extractively review one Owner-selected email file on the same machine."""
from __future__ import annotations

import re

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from starlette.concurrency import run_in_threadpool
from starlette.requests import ClientDisconnect

from aura_core.application.offline_email import preview_eml
from aura_core.security.http_auth import authenticated_principal

router = APIRouter(tags=["local-email-file"])
_MAX_UPLOAD = 128 * 1024
_BIDI = re.compile(r"[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]")
_C0 = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_SIGNAL = re.compile(
    r"\?|\b(?:rica|lütfen|gerekiyor|son tarih|kadar|deadline|please|confirm|request|by \d)\b|\d{1,2}:\d{2}",
    re.IGNORECASE,
)
_SIGNOFF = re.compile(r"^(merhaba|selam|hi|hello|teşekkürler|saygılar|thanks|regards)[,.! ]*$", re.IGNORECASE)


def _review(raw: bytes) -> dict[str, object]:
    record = preview_eml(raw, plain_review_only=True)
    candidates: list[tuple[int, int, str]] = []
    for line, text in enumerate(record.text_body.splitlines(), start=1):
        text = _C0.sub("", _BIDI.sub("", text)).strip()
        if not text or text.startswith(">") or _SIGNOFF.fullmatch(text):
            continue
        priority = 0 if _SIGNAL.search(text) else 1
        excerpt = text[:280] + ("…" if len(text) > 280 else "")
        candidates.append((priority, line, excerpt))
    chosen = sorted(sorted(candidates)[:5], key=lambda item: item[1])
    return {
        "subject": _BIDI.sub("", record.subject),
        "lines": [{"line": line, "text": text} for _, line, text in chosen],
        "has_plain_text": bool(record.text_body.strip()),
        "html_omitted": record.html_omitted,
        "attachments_omitted": record.attachments_omitted,
    }


@router.post("/api/mail/selected-file-review")
async def review_selected_file(
    request: Request,
    response: Response,
    principal_id: str = Depends(authenticated_principal),
) -> dict[str, object]:
    if principal_id != "local_owner" or not request.client or request.client.host not in ("127.0.0.1", "::1"):
        raise HTTPException(403, "Local Owner required")
    if request.headers.get("x-aura-selected-email") != "1":
        raise HTTPException(409, "Explicit selected email consent required")
    if request.headers.get("content-type") != "application/octet-stream":
        raise HTTPException(415, "Only raw email file bytes are supported")
    raw = bytearray()
    try:
        async for part in request.stream():
            if len(raw) + len(part) > _MAX_UPLOAD:
                raise HTTPException(413, "Email file exceeds 128 KiB")
            raw.extend(part)
        result = await run_in_threadpool(_review, bytes(raw))
    except ClientDisconnect as exc:
        raise HTTPException(400, "Email read canceled") from exc
    except (ValueError, RecursionError, TypeError) as exc:
        raise HTTPException(422, "Invalid or unsupported email file") from exc
    response.headers["Cache-Control"] = "private, no-store"
    return result
