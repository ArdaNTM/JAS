"""Loopback AURA-local motion control independent of the signed Owner plane."""
from __future__ import annotations

import sqlite3
from dataclasses import asdict

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from aura_core.evolution.local_visual_preferences import (
    LocalMotionPilotStatus,
    LocalVisualPreferenceStore,
    PilotAction,
    VisualPreferenceConflict,
)
from aura_core.security.http_auth import authenticated_principal

_SCOPE = "local_owner"


class MotionPilotCommand(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    action: PilotAction
    expected_revision: int = Field(ge=0, le=2**53 - 1)


def create_local_motion_pilot_router(
    store: LocalVisualPreferenceStore | None, *, allowed_ui_origin: str,
) -> APIRouter:
    """Trusted Core composition supplies the store only under explicit config."""
    router = APIRouter(prefix="/api/evolution/local-motion")

    def require_local_owner(request: Request, principal_id: str = Depends(authenticated_principal)) -> None:
        peer = request.client
        if (
            principal_id != _SCOPE
            or peer is None or peer.host not in {"127.0.0.1", "::1"}
            or request.headers.get("origin") not in {None, allowed_ui_origin}
            or request.headers.get("sec-fetch-site") == "cross-site"
        ):
            raise HTTPException(403, "Local Owner application session required")

    def public(status: LocalMotionPilotStatus) -> dict[str, object]:
        return {"available": store is not None, **asdict(status)}

    @router.get("", dependencies=[Depends(require_local_owner)])
    def status(response: Response) -> dict[str, object]:
        response.headers["Cache-Control"] = "no-store"
        try:
            return public(store.motion_pilot_status(_SCOPE) if store is not None else LocalMotionPilotStatus())
        except (OSError, sqlite3.Error, RuntimeError) as exc:
            raise HTTPException(503, "Local motion preference is unavailable") from exc

    @router.post("", dependencies=[Depends(require_local_owner)])
    def control(data: MotionPilotCommand, response: Response) -> dict[str, object]:
        response.headers["Cache-Control"] = "no-store"
        if store is None:
            raise HTTPException(404, "Local motion pilot is disabled")
        try:
            return public(store.control_motion_pilot(_SCOPE, data.action, expected_revision=data.expected_revision))
        except VisualPreferenceConflict as exc:
            raise HTTPException(409, "Local motion preference changed; refresh its status") from exc
        except PermissionError as exc:
            raise HTTPException(403, "Local motion command unavailable") from exc
        except (OSError, sqlite3.Error, RuntimeError) as exc:
            raise HTTPException(503, "Local motion preference is unavailable") from exc

    return router


def configured_local_motion_store(
    *, opted_in: bool, local_storage: bool, principal_id: str, state_dir: str,
) -> LocalVisualPreferenceStore | None:
    """Return no store for default/remote/non-owner/insecure configurations."""
    import os
    from pathlib import Path

    if not opted_in or not local_storage or principal_id != _SCOPE or not state_dir:
        return None
    directory = Path(state_dir)
    try:
        if not directory.is_absolute() or directory.is_symlink() or not directory.is_dir():
            return None
        if os.name == "posix":
            details = directory.stat()
            if details.st_uid != os.geteuid() or details.st_mode & 0o077:
                return None
        elif os.name == "nt":
            from aura_core.evolution.windows_owner_storage import require_private_acl

            require_private_acl(directory)
        else:
            return None
        return LocalVisualPreferenceStore(directory, allow_auto_apply=True)
    except (OSError, ValueError):
        return None
