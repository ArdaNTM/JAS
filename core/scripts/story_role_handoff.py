"""Non-executable local production request for the already governed story helper.

Only proposal/adoption intent and exact approved source identities cross this
boundary. Paths, a model name, a port, and output destination are all chosen
separately by the existing local operator. The file cannot start anything.
"""
from __future__ import annotations

from dataclasses import dataclass
import hashlib
import hmac
import json
from pathlib import Path

from story_cast_project import regular
from story_role_proposal import DIGEST, PROPOSAL_BYTES, review_count
from build_story_game_assets_blender import strict_pairs

HANDOFF_BYTES=2048
SCHEMA={"surum","islem","kaynak_sha256","rol_sayisi","rol_sha256"}


@dataclass(frozen=True)
class RoleHandoff:
    operation: str
    source_sha: str
    count: int|None
    roles_sha: str|None


def require(condition,message):
    if not condition: raise ValueError(message)


def digest(value):
    return type(value) is str and DIGEST.fullmatch(value) is not None


def exact_hash(raw,approval,message):
    require(digest(approval) and hmac.compare_digest(hashlib.sha256(raw).hexdigest(),approval),message)


def parse_handoff(raw:bytes,approval:str)->RoleHandoff:
    require(1<=len(raw)<=HANDOFF_BYTES,"Yerel işlem belgesi boş veya boyut sınırını aşıyor.")
    exact_hash(raw,approval,"Yerel işlem belgesi onay izi dosyayla eşleşmiyor. Sağlayıcı çağrılmadı.")
    try:
        job=json.loads(raw.decode("utf-8"),object_pairs_hook=strict_pairs)
    except (UnicodeError, RecursionError, json.JSONDecodeError):
        raise ValueError("Yerel işlem belgesi geçerli UTF-8 JSON biçiminde olmalı.") from None
    require(type(job) is dict and set(job)==SCHEMA and type(job["surum"]) is int and job["surum"]==1,
            "Yerel işlem belgesinde eksik veya beklenmeyen alan var.")
    operation,source,roles,count=(job[k] for k in ("islem","kaynak_sha256","rol_sha256","rol_sayisi"))
    require(type(operation) is str and operation in ("rol-oner","kadro-taslagi") and digest(source),
            "Yerel işlem veya öykü kaynak izi geçersiz.")
    count=review_count(count)
    if operation=="rol-oner":
        require(roles is None,"Rol önerisi daha önceki bir rol dosyasını yetkilendiremez.")
    else:
        require(digest(roles) and count is not None,"Kadro taslağı için ayrı rol izi ve incelenen tam sayı gerekli.")
    return RoleHandoff(operation,source,count,roles)


def resolve_handoff(path:Path,approval:str,source_path:Path,role_path:Path|None,source_limit:int):
    """Snapshot and check all received files before any local model requests."""
    job=parse_handoff(regular(path,HANDOFF_BYTES),approval)
    require((role_path is not None)==(job.roles_sha is not None),
            "Yalnız kadro taslağı işlemi ayrıca incelenen --rol-dosyasi gerektirir.")
    raw=regular(source_path,source_limit)
    exact_hash(raw,job.source_sha,"Öykü dosyası işlem belgesindeki onaylı izle eşleşmiyor. Sağlayıcı çağrılmadı.")
    roles=None
    if role_path is not None:
        roles=regular(role_path,PROPOSAL_BYTES)
        from story_role_adoption import approved_roles
        reviewed=approved_roles(roles,role_approved=job.roles_sha,source_approved=job.source_sha)
        require(len(reviewed["roller"])==job.count,
                "İşlem belgesindeki rol sayısı incelenen rol dosyasıyla eşleşmiyor. Sağlayıcı çağrılmadı.")
    return job,raw,roles
