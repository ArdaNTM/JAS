"""Authenticated loopback entry for a separately configured production worker.

It does not decide approvals, publish the output directory, or serve assets.
The existing application review/approval boundary stays authoritative.
"""
from __future__ import annotations

import json
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from aura_core.mcp.gateway import MCPGateway
from aura_core.providers.portrait_production_mcp import (
    LocalPortraitProductionMCP, PORTRAIT_LIMIT, STORY_LIMIT, GovernedPortraitProduction,
    PortraitRejected, PortraitSelection, PortraitUnavailable, _decode, _valid_options,
)
from aura_core.security.http_auth import authenticated_principal

router = APIRouter(prefix="/api/creative/local-portrait", tags=["local-portrait-production"])

_BODY_MAX = ((STORY_LIMIT + PORTRAIT_LIMIT + 6) // 3) * 4 + 2048
_LOCAL = {"localhost", "127.0.0.1", "::1"}
_INPUTS = {"oyku", "oyku_izi", "portre", "portre_izi", "karakter", "cikti_adi"}


def _local_ingress(request: Request) -> bool:
    if request.client is None or request.client.host not in ("127.0.0.1", "::1"):
        return False
    try:
        # Effectful requests require bearer auth independently of origin.
        # Reject untrusted virtual hosts and browser origins as well.
        host = urlsplit("//" + request.headers.get("host", ""))
        if host.hostname not in _LOCAL or host.username or host.password or host.path or host.query or host.fragment:
            return False
        origin = request.headers.get("origin")
        if origin is None:
            return True
        source = urlsplit(origin)
        return (source.scheme in ("http", "https") and source.hostname in _LOCAL
                and not (source.path or source.query or source.fragment or source.username or source.password))
    except ValueError:
        return False


async def _body(request: Request, *, returning: bool) -> dict:
    if request.headers.get("content-type", "").split(";", 1)[0].strip().lower() != "application/json":
        raise HTTPException(415, "Üretim isteği JSON olmalı.")
    length = request.headers.get("content-length")
    if length is not None and (len(length) > 6 or not length.isascii() or not length.isdecimal()
                               or int(length) > _BODY_MAX):
        raise HTTPException(413, "Seçilen plan boyut sınırını aşıyor.")
    raw = bytearray()
    async for packet in request.stream():
        if len(raw) + len(packet) > _BODY_MAX:
            raise HTTPException(413, "Seçilen plan boyut sınırını aşıyor.")
        raw.extend(packet)

    def unique(pairs):
        values = dict(pairs)
        if len(values) != len(pairs):
            raise ValueError
        return values

    try:
        obj = json.loads(raw.decode("utf-8"), object_pairs_hook=unique)
        keys = _INPUTS | ({"onay_kimligi"} if returning else set())
        if type(obj) is not dict or set(obj) not in (keys, keys | {"secenekler"}):
            raise ValueError
        if returning and (type(obj["onay_kimligi"]) is not str
                          or not 1 <= len(obj["onay_kimligi"]) <= 64
                          or not obj["onay_kimligi"].replace("-", "").isalnum()
                          or not obj["onay_kimligi"].isascii()):
            raise ValueError
        return obj
    except (UnicodeError, RecursionError, ValueError):
        raise HTTPException(422, "Seçilen öykü, portre, karakter ve çıktı adı gerekli.") from None


async def _submit(
    request: Request, response: Response, principal: str, *, returning: bool, checking: bool = False, receipt: bool = False,
) -> dict:
    if not _local_ingress(request):
        raise HTTPException(403, "Portre üretimi yalnız bu cihazdan kullanılabilir.")
    provider = getattr(request.app.state, "local_portrait_production", None)
    gateway = getattr(request.app.state, "mcp_gateway", None)
    if not isinstance(provider, LocalPortraitProductionMCP) or not isinstance(gateway, MCPGateway):
        raise HTTPException(503, "Yerel portre üretimi yapılandırılmadı.")
    body = await _body(request, returning=returning)
    try:
        selection = PortraitSelection(
            _decode(body["oyku"], STORY_LIMIT, body["oyku_izi"]),
            _decode(body["portre"], PORTRAIT_LIMIT, body["portre_izi"]),
            body["oyku_izi"], body["portre_izi"], body["karakter"], body["cikti_adi"],
            _valid_options(body["secenekler"], array=True) if "secenekler" in body else None,
        )
        worker = GovernedPortraitProduction(gateway, authenticated_principal=principal,
                                            destination=provider.destination())
        if checking:
            try:
                status = await worker.review_status(
                    selection, body["onay_kimligi"],
                    store=getattr(request.app.state, "approval_store", None),
                    permissions=getattr(request.app.state, "permission_engine", None),
                )
            except PortraitRejected:
                raise
            except (OSError, KeyError, ValueError, TypeError, RuntimeError):
                raise HTTPException(503, "Bu yerel inceleme durumu okunamadı.") from None
            if status is None:
                raise HTTPException(404, "Bu kesin yerel seçim için inceleme bulunamadı.")
            response.headers["Cache-Control"] = "no-store"
            if not receipt:
                return {"durum": status}
            if status != "kullanildi":
                raise HTTPException(404, "Bu kesin yerel seçim için doğrulanmış makbuz yok.")
            try:
                proof = await provider.read_completed_receipt(selection, principal, body["onay_kimligi"])
            except (OSError, ValueError, PortraitUnavailable):
                raise HTTPException(409, "Yerel üretim paketi tekrar doğrulanamadı.") from None
            if proof is None:
                raise HTTPException(404, "Bu kesin yerel seçim için doğrulanmış makbuz yok.")
            return {"durum": "hazir", "mesaj": "Yerel paket tekrar doğrulandı.", "makbuz": proof}
        result = await worker.run(selection, approval_id=body.get("onay_kimligi"))
    except PortraitRejected as error:
        raise HTTPException(422, str(error)) from None
    response.headers["Cache-Control"] = "no-store"
    if result.state == "onay_bekliyor":
        response.status_code = 202
    elif result.state == "reddedildi":
        response.status_code = 403
    elif result.state == "tamamlanmadi":
        response.status_code = 503
    payload = {"durum": result.state, "mesaj": result.message}
    if result.approval_id is not None:
        payload["onay_kimligi"] = result.approval_id
        payload["inceleme"] = {
            "karakter": selection.actor, "cikti_adi": selection.job,
            "oyku_izi": selection.story_sha256, "portre_izi": selection.portrait_sha256,
            **({"secenekler": list(selection.options)} if selection.options is not None else {}),
        }
    if result.receipt is not None:
        payload["makbuz"] = result.receipt
    return payload


@router.post("/incele")
async def request_portrait_approval(
    request: Request, response: Response, principal: str = Depends(authenticated_principal),
) -> dict:
    return await _submit(request, response, principal, returning=False)


@router.post("/uret")
async def produce_approved_portrait(
    request: Request, response: Response, principal: str = Depends(authenticated_principal),
) -> dict:
    return await _submit(request, response, principal, returning=True)

@router.post("/durum")
async def read_portrait_approval_status(
    request: Request, response: Response, principal: str = Depends(authenticated_principal),
) -> dict:
    # Body carries the existing exact selection to avoid exposing generic
    # approvals by ID. Checking never invokes a provider nor consumes a grant.
    return await _submit(request, response, principal, returning=True, checking=True)


@router.post("/makbuz")
async def read_portrait_production_receipt(
    request: Request, response: Response, principal: str = Depends(authenticated_principal),
) -> dict:
    response.headers["Cache-Control"] = "no-store"
    try:
        return await _submit(request, response, principal, returning=True, checking=True, receipt=True)
    except HTTPException as error:
        # Remembered approval state and receipt misses are not reusable
        # across later app configuration, policy or user changes.
        error.headers = {**(error.headers or {}), "Cache-Control":"no-store"}
        raise
