"""Local Owner disk pressure band without paths or raw metrics."""
from __future__ import annotations

import math
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from aura_core.application.system_telemetry import SystemTelemetry
from aura_core.security.http_auth import authenticated_principal

router = APIRouter(tags=["local-disk-warning"])
DiskBand = Literal["unavailable", "low", "in_band", "recovered"]
_RECOVERY_MARGIN = 5


def _band(telemetry: SystemTelemetry) -> DiskBand:
    usage = telemetry.disk_usage_percent()
    if type(usage) not in (int, float) or not 0 <= usage <= 100 or not math.isfinite(usage):
        return "unavailable"
    threshold = telemetry.disk_warning
    if usage >= threshold:
        return "low"
    return "recovered" if usage <= max(0, threshold - _RECOVERY_MARGIN) else "in_band"


@router.get("/api/runtime/disk-warning")
def read_local_disk_warning(
    request: Request,
    response: Response,
    principal_id: str = Depends(authenticated_principal),
) -> dict[str, DiskBand]:
    if principal_id != "local_owner" or not request.client or request.client.host not in ("127.0.0.1", "::1"):
        raise HTTPException(403, "Local Owner required")
    telemetry = getattr(request.app.state, "system_telemetry", None)
    response.headers["Cache-Control"] = "no-store"
    # This reads only the server's existing fixed telemetry volume; no path comes from HTTP.
    return {"band": _band(telemetry) if isinstance(telemetry, SystemTelemetry) else "unavailable"}
