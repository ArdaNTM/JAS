"""Opt-in local production for one reviewed portrait; no UI or default policies."""
from __future__ import annotations

import asyncio
import base64
import binascii
import ctypes
from contextvars import ContextVar
from dataclasses import dataclass
from datetime import datetime, timezone
import errno
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import signal
import stat
import sys
import tempfile
from uuid import uuid4

from aura_core.kernel.capabilities import (
    CapabilityCategory, CapabilityDefinition, CapabilityRegistry, ProviderType,
)
from aura_core.enterprise.approval_store import ApprovalStatus
from aura_core.kernel.permissions import AuthorizationDecision, AuthorizationRequest, RiskLevel
from aura_core.kernel.services import ServiceCategory, ServiceDefinition, ServiceRegistry
from aura_core.mcp.dispatch_context import current_dispatch
from aura_core.mcp.gateway import MCPGateway, MCPGatewayRequest
from aura_core.mcp.mcp_provider import MCPTool
from aura_core.mcp.provider import ProviderDefinition, ProviderRegistry
from aura_core.providers.portrait_recipe_source import RecipeSourceChanged, portrait_recipe_source_identity

CAPABILITY = "creative.portrait.local.produce"
OPERATION = CAPABILITY
PROVIDER = "creative.portrait.blender.local"
TOOL = "produce_reviewed_portrait"
SCOPE = "creative/portrait/owner-selected-local-output"
RECIPE = "portre-atolyesi-ten-mimik-v2"
STORY_LIMIT = 32_768
PORTRAIT_LIMIT = 8192
MAX_FILES = 32
MAX_ASSET_BYTES = 48_000_000
MAX_JOB_BYTES = 120_000_000
MAX_MANIFEST = 64_000
JOB = re.compile(r"[a-z0-9][a-z0-9-]{0,47}")
HEX = re.compile(r"[0-9a-f]{64}")
ASSET = re.compile(r"[a-z0-9][a-z0-9._-]{0,95}")
_RECEIPT_NAME = "uretim-makbuzu.json"
_RECEIPT_SEAL = ".aura-uretim-onay-izi"
_OPTION_PROFILES = {
    "iris": ("local_iris_detail", "radial-pigment-1"),
    "bakis": ("local_eye_gaze", "yatay-bakis-1"),
    "kas": ("local_brow_expression", "kas-kavis-1"),
    "goz-acikligi": ("local_lid_expression", "goz-acikligi-1"),
    "yuz": ("local_face_craft", "ten-mimik-1"),
}
PRODUCTION_OPTIONS = tuple(_OPTION_PROFILES)


def _valid_options(value: object, *, array: bool) -> tuple[str, ...]:
    if (type(value) is not (list if array else tuple) or len(value) > len(PRODUCTION_OPTIONS)
            or any(type(entry) is not str or entry not in _OPTION_PROFILES for entry in value)
            or tuple(value) != tuple(key for key in PRODUCTION_OPTIONS if key in value)):
        raise PortraitRejected("Üretim seçenekleri yalnız beklenen sıradaki özgün seçimleri içermeli.")
    return tuple(value)

_returning_review: ContextVar[tuple[str, str] | None] = ContextVar("portrait_returning_review", default=None)

_FORBIDDEN_DOS = {"con", "aux", "prn", "nul", *(f"com{i}" for i in range(1, 10)),
                  *(f"lpt{i}" for i in range(1, 10))}


class PortraitRejected(ValueError):
    """Unapproved, unsupported or invalid local production request."""


class PortraitUnavailable(RuntimeError):
    """Production did not publish an output."""


def _digest(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def _id(value: object, message: str) -> str:
    if type(value) is not str or JOB.fullmatch(value) is None or value in _FORBIDDEN_DOS:
        raise PortraitRejected(message)
    return value


def _stamp(value: object) -> str:
    if type(value) is not str or HEX.fullmatch(value) is None:
        raise PortraitRejected("Onay izi geçersiz.")
    return value


def _verified(raw: bytes, limit: int, approved: str) -> bytes:
    if type(raw) is not bytes or not 1 <= len(raw) <= limit:
        raise PortraitRejected("Seçilen plan boş veya izin verilen boyutu aşıyor.")
    if not hmac.compare_digest(_digest(raw), _stamp(approved)):
        raise PortraitRejected("Seçilen plan artık incelenen onay iziyle eşleşmiyor.")
    return raw


def _b64_size(length: int) -> int:
    return ((length + 2) // 3) * 4


def _decode(value: object, limit: int, approved: str) -> bytes:
    if type(value) is not str or not 4 <= len(value) <= _b64_size(limit):
        raise PortraitRejected("Plan verisi sınır dışında.")
    try:
        raw = base64.b64decode(value, validate=True)
    except (binascii.Error, ValueError):
        raise PortraitRejected("Plan verisi okunamadı.") from None
    if base64.b64encode(raw).decode("ascii") != value:
        raise PortraitRejected("Plan verisi standart kodlamada değil.")
    return _verified(raw, limit, approved)


def _path_kind(path: Path, *, directory: bool) -> os.stat_result:
    if not path.is_absolute():
        raise PortraitRejected("Yerel üretim yolu mutlak olmalı.")
    try:
        if path.resolve(strict=True) != path:
            raise PortraitRejected("Yerel üretim yolu doğrudan bir dosya veya klasör olmalı.")
        found = path.lstat()
    except OSError:
        raise PortraitUnavailable("Seçilen yerel üretim konumu bulunamadı.") from None
    if not (stat.S_ISDIR(found.st_mode) if directory else stat.S_ISREG(found.st_mode)):
        raise PortraitRejected("Yerel üretim konumu beklenen dosya türünde değil.")
    return found


def _private_directory(path: Path) -> tuple[int, int]:
    state = _path_kind(path, directory=True)
    if state.st_uid != os.geteuid() or stat.S_IMODE(state.st_mode) != 0o700:
        raise PortraitRejected("Üretim için yalnızca sahibine açık bir klasör seç.")
    return state.st_dev, state.st_ino


def _executable(path: Path) -> tuple[int, int, int, int]:
    state = _path_kind(path, directory=False)
    if not os.access(path, os.X_OK) or state.st_mode & (stat.S_IWGRP | stat.S_IWOTH):
        raise PortraitRejected("Yerel çalıştırıcı güvenli değil.")
    return state.st_dev, state.st_ino, state.st_size, state.st_mtime_ns


def _rename_to_new(dir_fd: int, source: str, dest: str) -> None:
    # Linux RENAME_NOREPLACE prevents an intervening empty output directory
    # from being silently replaced. Unsupported filesystems fail closed.
    try:
        rename = ctypes.CDLL(None, use_errno=True).renameat2
    except AttributeError:
        raise PortraitUnavailable("Dosya sistemi güvenli çıktı taşımasını desteklemiyor.") from None
    rename.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_uint]
    rename.restype = ctypes.c_int
    if rename(dir_fd, os.fsencode(source), dir_fd, os.fsencode(dest), 1) != 0:
        code = ctypes.get_errno()
        if code in (errno.EEXIST, errno.ENOTEMPTY):
            raise PortraitRejected("Bu çıktı zaten var; üzerine yazılmadı.")
        raise PortraitUnavailable("Yeni çıktı güvenli biçimde taşınamadı.")


def _read_regular(path: Path | str, limit: int, *, dir_fd: int | None = None) -> bytes:
    fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW, dir_fd=dir_fd)
    with os.fdopen(fd, "rb") as stream:
        observed = os.fstat(stream.fileno())
        if not stat.S_ISREG(observed.st_mode) or observed.st_nlink != 1 or observed.st_size > limit:
            raise PortraitUnavailable("Üretilen dosya güvenli biçimde okunamadı.")
        data = stream.read(limit + 1)
    if not 0 < len(data) <= limit or len(data) != observed.st_size:
        raise PortraitUnavailable("Üretilen dosya boş, değişmiş veya sınır dışında.")
    return data


@dataclass(frozen=True, slots=True)
class PortraitSelection:
    """Immutable bytes selected by the authenticated local caller, not by MCP paths."""

    story: bytes
    portrait: bytes
    story_sha256: str
    portrait_sha256: str
    actor: str
    job: str
    options: tuple[str, ...] | None = None

    def __post_init__(self) -> None:
        _verified(self.story, STORY_LIMIT, self.story_sha256)
        _verified(self.portrait, PORTRAIT_LIMIT, self.portrait_sha256)
        _id(self.actor, "Karakter kimliği geçersiz.")
        _id(self.job, "Yerel çıktı adı geçersiz.")
        if self.options is not None:
            _valid_options(self.options, array=False)

    def effective_options(self) -> tuple[str, ...]:
        # Omitted is the older full recipe, while an explicit empty tuple
        # deliberately requests base geometry and no optional craft.
        return PRODUCTION_OPTIONS if self.options is None else self.options

    def _arguments(self, destination: str) -> dict[str, object]:
        arguments: dict[str, object] = {
            "story_base64": base64.b64encode(self.story).decode("ascii"),
            "portrait_base64": base64.b64encode(self.portrait).decode("ascii"),
            "story_sha256": self.story_sha256, "portrait_sha256": self.portrait_sha256,
            "actor": self.actor, "job": self.job, "destination": destination, "recipe": RECIPE,
        }
        if self.options is not None:
            arguments["options"] = list(self.options)
        return arguments

    @classmethod
    def _from_arguments(cls, args: dict) -> PortraitSelection:
        return cls(
            _decode(args["story_base64"], STORY_LIMIT, args["story_sha256"]),
            _decode(args["portrait_base64"], PORTRAIT_LIMIT, args["portrait_sha256"]),
            args["story_sha256"], args["portrait_sha256"], args["actor"], args["job"],
            _valid_options(args["options"], array=True) if "options" in args else None,
        )


@dataclass(frozen=True, slots=True)
class PortraitOutcome:
    state: str
    message: str
    approval_id: str | None = None
    receipt: dict | None = None


def _preview_source(selected: PortraitSelection) -> bytes:
    """Project only the selected actor and their room; never modify the cast."""
    def unique(pairs):
        result = dict(pairs)
        if len(result) != len(pairs):
            raise ValueError
        return result

    try:
        story = json.loads(selected.story.decode("utf-8"), object_pairs_hook=unique)
        if type(story) is not dict or set(story) != {"title", "premise", "characters", "locations"}:
            raise ValueError
        characters, locations = story["characters"], story["locations"]
        # The approved source is already byte-bounded by PortraitSelection.
        # Package limits belong to the projected job, not to the full story:
        # only one uniquely selected actor and room may enter the worker.
        if type(characters) is not list or type(locations) is not list:
            raise ValueError
        actor, = (row for row in characters if row["id"] == selected.actor)
        location, = (row for row in locations if row["id"] == actor["location"])
        projected = {**story, "characters": [actor], "locations": [location]}
        return json.dumps(projected, ensure_ascii=False, allow_nan=False,
                          sort_keys=True, separators=(",", ":")).encode("utf-8")
    except (AttributeError, UnicodeError, KeyError, TypeError, ValueError, RecursionError):
        raise PortraitRejected("Seçilen özgün karakter ve mekân öyküde doğrulanamadı.") from None


def _approval_seal(principal: str, approval_id: str, proof: dict) -> bytes:
    # Local assurance binding, not a signature or substitute for Gateway auth.
    # Including the entire receipt precludes attributing changed assets to it.
    raw = json.dumps([principal, approval_id, proof], sort_keys=True, separators=(",", ":")).encode("utf-8")
    return _digest(raw).encode("ascii")


def _receipt(folder: Path, selected: PortraitSelection, destination: str, preview: bytes, *,
             directory_fd: int | None = None) -> dict:
    if directory_fd is None:
        if folder.is_symlink() or not folder.is_dir():
            raise PortraitUnavailable("Üretim paketi oluşturulmadı.")
    def read(name: str, limit: int) -> bytes:
        return (_read_regular(folder / name, limit) if directory_fd is None
                else _read_regular(name, limit, dir_fd=directory_fd))
    expected = {}
    preview_sha = _digest(preview)
    room = json.loads(preview)["locations"][0]["id"]
    raw = read("manifest.json", MAX_MANIFEST)
    try:
        manifest = json.loads(raw)
        characters = manifest["characters"]
        locations = manifest["locations"]
        if (manifest["brief_sha256"] != preview_sha or manifest["external_upload"] is not False
                or type(characters) is not list or len(characters) != 1
                or type(locations) is not list or len(locations) != 1 or locations[0]["id"] != room):
            raise ValueError
        owners = [row for row in characters if "local_portrait_plan" in row]
        proof = owners[0]["local_portrait_plan"] if len(owners) == 1 else {}
        if (len(owners) != 1 or owners[0]["id"] != selected.actor
                or proof.get("sha256") != selected.portrait_sha256
                or proof["plan"]["karakter"] != selected.actor):
            raise ValueError
        active_options = selected.effective_options()
        for option, (field, profile) in _OPTION_PROFILES.items():
            output_row = owners[0]
            if ((option in active_options and output_row.get(field) != profile)
                    or (option not in active_options and field in output_row)):
                raise ValueError
        actor_files = None
        for prefix, rows in (("karakter", characters), ("mekan", locations)):
            for row in rows:
                row_id = _id(row["id"], "Çıktı varlığı kimliği geçersiz.")
                for ext in ("blend", "glb"):
                    file = f"{prefix}-{row_id}.{ext}"
                    spec = row["files"][ext]
                    if (spec["file"] != file or type(spec["bytes"]) is not int
                            or not 1 <= spec["bytes"] <= MAX_ASSET_BYTES):
                        raise ValueError
                    expected[file] = (_stamp(spec["sha256"]), spec["bytes"])
                if row is owners[0]:
                    actor_files = (f"{prefix}-{row_id}.blend", f"{prefix}-{row_id}.glb")
        if actor_files is None:
            raise ValueError
    except (AttributeError, IndexError, KeyError, TypeError, ValueError, RecursionError):
        raise PortraitUnavailable("Üretilen dosyalar seçilen öykü ve portreyle eşleşmedi.") from None
    expected["manifest.json"] = (_digest(raw), len(raw))
    count, size, hashes = 0, 0, {}
    with os.scandir(folder if directory_fd is None else directory_fd) as entries:
        for entry in entries:
            if directory_fd is not None and entry.name in (_RECEIPT_NAME, _RECEIPT_SEAL):
                continue
            count += 1
            if count > MAX_FILES or not ASSET.fullmatch(entry.name) or entry.name not in expected:
                raise PortraitUnavailable("Pakette onaysız bir dosya bulundu.")
            data = raw if entry.name == "manifest.json" else read(entry.name, MAX_ASSET_BYTES)
            size += len(data)
            if size > MAX_JOB_BYTES:
                raise PortraitUnavailable("Üretim paketi boyut sınırını aştı.")
            checksum = _digest(data)
            if (checksum, len(data)) != expected[entry.name]:
                raise PortraitUnavailable("Varlık onaylı paket bildiriminden farklı.")
            hashes[entry.name] = checksum
    if set(hashes) != set(expected):
        raise PortraitUnavailable("Üretim paketinde doğrulanmış bir dosya eksik.")
    return {
        "recipe": RECIPE, "actor": selected.actor, "job": selected.job, "destination": destination,
        "story_sha256": selected.story_sha256, "portrait_sha256": selected.portrait_sha256,
        "preview_sha256": preview_sha, "manifest_sha256": hashes["manifest.json"], "files": hashes,
        "portrait_files": list(actor_files),
        **({"options": list(selected.options)} if selected.options is not None else {}),
    }


class LocalPortraitProductionMCP:
    """Native bake happens in its own process tree, never in the preview UI."""

    def __init__(
        self, *, workspace: Path, blender: Path, timeout: int = 180,
    ) -> None:
        if sys.platform != "linux":
            raise PortraitUnavailable("Bu yerel portre çalışanı şu anda yalnız Linux üzerinde kullanılabilir.")
        if type(timeout) is not int or not 3 <= timeout <= 240:
            raise PortraitRejected("Yerel üretim süresi sınır dışında.")
        self._workspace = workspace
        self._workspace_identity = _private_directory(workspace)
        self._python = Path(sys.executable).resolve(strict=True)
        self._blender = blender
        self._binary_identity = _executable(blender)
        self._script = Path(__file__).resolve().parents[3] / "scripts" / "portrait_production_worker.py"
        _path_kind(self._script, directory=False)
        self._script_sha = _digest(_read_regular(self._script, MAX_MANIFEST))
        self._trusted_code_root = self._script.parent
        self._trusted_code_sha = self._checked_recipe_source()
        self._timeout = timeout
        self._slot = asyncio.Lock()
        self._receipt_slot = asyncio.Lock()

    def destination(self) -> str:
        # Keep the absolute path out of telemetry and return receipts. This
        # context binds a prior approval to the configured destination/version.
        return _digest(json.dumps([str(self._workspace), self._workspace_identity,
                                  str(self._blender), self._binary_identity,
                                  self._script_sha, self._trusted_code_sha, RECIPE]).encode("utf-8"))

    async def list_tools(self) -> tuple[MCPTool, ...]:
        fields = {"actor": 48, "job": 48, "destination": 64, "story_sha256": 64,
                  "portrait_sha256": 64, "story_base64": _b64_size(STORY_LIMIT),
                  "portrait_base64": _b64_size(PORTRAIT_LIMIT), "recipe": len(RECIPE)}
        props = {key: {"type": "string", "minLength": 1, "maxLength": limit}
                 for key, limit in fields.items()}
        props["recipe"]["enum"] = [RECIPE]
        props["options"] = {
            "type": "array", "maxItems": len(PRODUCTION_OPTIONS),
            "items": {"type": "string", "enum": list(PRODUCTION_OPTIONS)},
        }
        return (MCPTool(TOOL, "İncelenen tek özgün portreyi seçilen yerel konuma üret.",
                        {"type": "object", "properties": props, "required": list(fields),
                         "additionalProperties": False}),)

    async def call_tool(self, name: str, arguments: dict | None = None) -> dict:
        grant = current_dispatch()
        if (grant is None or grant.capability_id != CAPABILITY or grant.tool_name != TOOL
                or grant.risk_level != "high" or grant.approval_consumed is not True or name != TOOL):
            raise PermissionError("Yerel portre üretimi için tek kullanımlık AURA onayı gerekli.")
        needed = {
            "story_sha256", "portrait_sha256", "story_base64", "portrait_base64",
            "actor", "job", "destination", "recipe",
        }
        if type(arguments) is not dict or set(arguments) not in (needed, needed | {"options"}):
            raise PortraitRejected("Portre isteği desteklenmeyen alan içeriyor.")
        if arguments["recipe"] != RECIPE or _stamp(arguments["destination"]) != self.destination():
            raise PortraitRejected("Üretim ayarı veya seçilen çıktı konumu değişti.")
        selected = PortraitSelection._from_arguments(arguments)
        if self._slot.locked():
            raise PortraitUnavailable("Bir portre üretiliyor. Yeni işlem için yeniden onay iste.")
        async with self._slot:
            try:
                return await self._production(selected, grant.principal_id)
            except OSError:
                raise PortraitUnavailable("Yerel üretim tamamlanmadı; çıktı yayımlanmadı.") from None

    def _checked_recipe_source(self) -> str:
        try:
            _path_kind(self._trusted_code_root, directory=True)
            return portrait_recipe_source_identity(self._trusted_code_root, _read_regular)
        except (OSError, RecipeSourceChanged):
            raise PortraitRejected("Yerel üretim tarifinin kaynakları değişti veya doğrulanamadı.") from None

    def _check_config(self) -> None:
        if (_private_directory(self._workspace) != self._workspace_identity
                or _executable(self._blender) != self._binary_identity
                or _digest(_read_regular(self._script, MAX_MANIFEST)) != self._script_sha):
            raise PortraitRejected("Seçilen konum ya da çalıştırıcı değişti; yeniden inceleme gerekli.")
        if self._checked_recipe_source() != self._trusted_code_sha:
            raise PortraitRejected("Yerel üretim tarifinin kaynakları değişti; yeniden inceleme gerekli.")

    async def _execute(self, scratch: Path, stage: Path, selected: PortraitSelection, preview: bytes) -> None:
        story = scratch / "oyku.json"
        portrait = scratch / "portre.json"
        story.write_bytes(preview)
        portrait.write_bytes(selected.portrait)
        env = {
            "PATH": "/usr/bin:/bin", "LANG": "C.UTF-8", "HOME": str(scratch), "TMPDIR": str(scratch),
            "XDG_DATA_HOME": str(scratch / "data"), "XDG_CONFIG_HOME": str(scratch / "config"),
            "XDG_CACHE_HOME": str(scratch / "cache"), "BLENDER_USER_RESOURCES": str(scratch / "blender"),
        }
        argv = (
            str(self._python), "-B", "-E", "-s", str(self._script),
            "--oyku", str(story), "--oyku-izi", _digest(preview), "--portre", str(portrait),
            "--portre-izi", selected.portrait_sha256, "--karakter", selected.actor,
            "--blender", str(self._blender), "--cikti", str(stage),
        )
        if selected.options is not None:
            argv += ("--secenekler", ",".join(selected.options))
        # Shield starting the child so cancellation cannot lose its process ID.
        launch = asyncio.create_task(asyncio.create_subprocess_exec(
            *argv, cwd=scratch, env=env, start_new_session=True,
            stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.DEVNULL,
        ))
        process = None
        try:
            process = await asyncio.shield(launch)
            if await asyncio.wait_for(process.wait(), self._timeout) != 0:
                raise PortraitUnavailable("Blender üretimi veya paket doğrulaması başarısız.")
        except (TimeoutError, asyncio.CancelledError) as error:
            async def stop():
                child = process if process is not None else await launch
                try:
                    os.killpg(child.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                await child.wait()

            cleanup = asyncio.create_task(stop())
            cancelled = isinstance(error, asyncio.CancelledError)
            # Even a repeated user cancel cannot let a child keep writing to a
            # scratch directory while it is being cleaned, or release our slot.
            while not cleanup.done():
                try:
                    await asyncio.shield(cleanup)
                except asyncio.CancelledError:
                    cancelled = True
                except OSError:
                    break
            if not cleanup.cancelled():
                try:
                    cleanup.result()
                except OSError:
                    pass
            if cancelled:
                raise asyncio.CancelledError from None
            raise PortraitUnavailable("Portre üretimi zaman sınırında durduruldu.") from None

    async def read_completed_receipt(self, selected: PortraitSelection, principal: str, approval_id: str) -> dict | None:
        """Read and revalidate a published package; never call Blender or a tool."""
        if self._receipt_slot.locked():
            raise PortraitUnavailable("Başka bir yerel makbuz doğrulanıyor.")
        async with self._receipt_slot:
            task = asyncio.create_task(asyncio.to_thread(self._read_completed_receipt, selected, principal, approval_id))
            cancelled = False
            # A disconnected browser cannot enqueue unbounded overlapping disk reads.
            while not task.done():
                try:
                    await asyncio.shield(task)
                except asyncio.CancelledError:
                    cancelled = True
                except (OSError, ValueError, RuntimeError):
                    break
            if cancelled:
                if not task.cancelled():
                    task.exception()
                raise asyncio.CancelledError
            return task.result()

    def _read_completed_receipt(self, selected: PortraitSelection, principal: str, approval_id: str) -> dict | None:
        self._check_config()
        preview = _preview_source(selected)
        workspace_fd = os.open(self._workspace, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            ws_state = os.fstat(workspace_fd)
            if (ws_state.st_dev, ws_state.st_ino) != self._workspace_identity:
                raise PortraitRejected("Çıktı klasörü değişti.")
            try:
                package = os.open(selected.job, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=workspace_fd)
            except FileNotFoundError:
                return None
            try:
                # Read only files in this already-open directory, not a path
                # that another local process might rename during verification.
                try:
                    seal = _read_regular(_RECEIPT_SEAL, 64, dir_fd=package)
                    stored = json.loads(_read_regular(_RECEIPT_NAME, MAX_MANIFEST, dir_fd=package))
                except (FileNotFoundError, UnicodeError, ValueError, RecursionError):
                    return None  # older, incomplete, or invalidated output
                if type(stored) is not dict or not hmac.compare_digest(seal, _approval_seal(principal, approval_id, stored)):
                    return None
                if stored != _receipt(self._workspace / selected.job, selected, self.destination(), preview, directory_fd=package):
                    return None
                same_name = os.stat(selected.job, dir_fd=workspace_fd, follow_symlinks=False)
                opened = os.fstat(package)
                if (same_name.st_dev, same_name.st_ino) != (opened.st_dev, opened.st_ino):
                    return None
                self._check_config()
                return stored
            finally:
                os.close(package)
        finally:
            os.close(workspace_fd)

    async def _production(self, selected: PortraitSelection, principal: str) -> dict:
        await asyncio.to_thread(self._check_config)
        preview = _preview_source(selected)
        # The destination name is an approval-bound leaf, never an arbitrary path.
        dest = self._workspace / selected.job
        if os.path.lexists(dest):
            raise PortraitRejected("Bu çıktı zaten var; üzerine yazılmadı.")
        workspace_fd = os.open(self._workspace, os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            ws_state = os.fstat(workspace_fd)
            if (ws_state.st_dev, ws_state.st_ino) != self._workspace_identity:
                raise PortraitRejected("Çıktı klasörü değişti.")
            with tempfile.TemporaryDirectory(prefix=".aura-portre-", dir=self._workspace) as work:
                scratch = Path(work)
                stage = scratch / "paket"
                await self._execute(scratch, stage, selected, preview)
                proof = _receipt(stage, selected, self.destination(), preview)
                await asyncio.to_thread(self._check_config)
                with (stage / _RECEIPT_NAME).open("xb") as stream:
                    stream.write(json.dumps(proof, ensure_ascii=False, sort_keys=True,
                                            separators=(",", ":")).encode("utf-8"))
                review = _returning_review.get()
                # Only a consumed local Gateway dispatch entered this method.
                # Write the opaque binding before the atomic publish, with no
                # receipt for a request which was merely queued or approved.
                if review is not None and review[0] == principal:
                    with (stage / _RECEIPT_SEAL).open("xb") as stream:
                        stream.write(_approval_seal(*review, proof))
                _rename_to_new(workspace_fd, f"{scratch.name}/paket", selected.job)
        finally:
            os.close(workspace_fd)
        return proof


def register_local_portrait_production(
    *, services: ServiceRegistry, providers: ProviderRegistry, capabilities: CapabilityRegistry,
    workspace: Path, blender: Path, timeout: int = 180,
) -> LocalPortraitProductionMCP:
    """Register explicitly in a local composition. Does not grant permissions."""
    if (any(p.definition.provider_id == PROVIDER for p in providers.records())
            or capabilities.providers(CAPABILITY)):
        raise ValueError("Yerel portre üretimi zaten kayıtlı.")
    instance = LocalPortraitProductionMCP(workspace=workspace, blender=blender, timeout=timeout)
    record = services.register(ServiceDefinition(
        name="aura-local-portrait-production", version="1.0.0", provider="mcp",
        category=ServiceCategory.MCP,
    ), instance)
    providers.register(ProviderDefinition(provider_id=PROVIDER, name="Yerel portre üretimi",
                                         version="1.0.0", service_id=record.service_id), instance)
    capabilities.register(CapabilityDefinition(
        capability_id=CAPABILITY, name="Yerel portre üretimi", version="1.0.0",
        description="İncelenen özgün portre için tek kullanımlık yerel üretim.",
        provider_id=PROVIDER, provider_type=ProviderType.MCP, category=CapabilityCategory.VISUALIZATION,
        risk_level="high", tool_name=TOOL,
    ))
    return instance


class GovernedPortraitProduction:
    """Local trusted caller: show selection, request approval, then consume it."""

    def __init__(self, gateway: MCPGateway, *, authenticated_principal: str, destination: str):
        if not isinstance(gateway, MCPGateway):
            raise TypeError("Mevcut AURA izin geçidi gerekli.")
        if (type(authenticated_principal) is not str
                or not 1 <= len(authenticated_principal) <= 128
                or not authenticated_principal.isprintable()
                or authenticated_principal != authenticated_principal.strip()):
            raise PortraitRejected("Geçerli yerel oturum gerekli.")
        self._gateway, self._principal = gateway, authenticated_principal
        self._destination = _stamp(destination)

    def _request(self, selected: PortraitSelection, approval_id: str | None) -> MCPGatewayRequest:
        if type(selected) is not PortraitSelection:
            raise PortraitRejected("İncelenmiş yerel plan seçimi gerekli.")
        _preview_source(selected)
        return MCPGatewayRequest(
            request_id="portrait:" + uuid4().hex, principal_id=self._principal,
            capability_id=CAPABILITY, operation_id=OPERATION, resource_scope=SCOPE,
            risk_level=RiskLevel.HIGH, tool_name=TOOL, approval_id=approval_id,
            arguments=selected._arguments(self._destination),
        )

    async def review_status(self, selected: PortraitSelection, approval_id: str, *, store, permissions) -> str | None:
        """Read only one exact portrait decision. The pinned Gateway alone can dispatch."""
        # Require the composition's exact same trusted store and engine, not
        # browser-supplied policy, fingerprints or alternate storage. Reuse
        # the pinned Gateway's fingerprint helpers without altering it.
        if (store is None or permissions is None or store is not self._gateway._approval_store
                or permissions is not self._gateway._permission_engine):
            return None
        request = self._request(selected, approval_id)
        policy = permissions.authorize(AuthorizationRequest(
            request_id=request.request_id, principal_id=request.principal_id,
            capability_id=CAPABILITY, operation_id=OPERATION, resource_scope=SCOPE,
            risk_level=RiskLevel.HIGH, tool_name=TOOL,
        ))
        if policy.decision is not AuthorizationDecision.REQUIRE_APPROVAL:
            return None
        record = await self._gateway._call_store(store.get, approval_id)
        if (record is None or record.principal_id != self._principal or record.capability_id != CAPABILITY
                or record.operation_id != OPERATION or record.resource_scope != SCOPE
                or not hmac.compare_digest(record.request_fingerprint, self._gateway._request_fingerprint(request))
                or not hmac.compare_digest(record.policy_digest, self._gateway._policy_digest(policy))):
            return None
        if record.status in (ApprovalStatus.PENDING, ApprovalStatus.APPROVED):
            deadline = datetime.fromisoformat(record.expires_at)
            if deadline.tzinfo is None:
                return None
            if deadline <= datetime.now(timezone.utc):
                return "suresi_doldu"
        return {"pending":"bekliyor", "approved":"onayli", "denied":"reddedildi",
                "expired":"suresi_doldu", "consumed":"kullanildi", "revoked":"geri_alindi"}.get(record.status.value)

    async def run(self, selected: PortraitSelection, *, approval_id: str | None = None) -> PortraitOutcome:
        request = self._request(selected, approval_id)
        marker = _returning_review.set((self._principal, approval_id) if approval_id else None)
        try:
            reply = await self._gateway.invoke(request)
        except PermissionError:
            return PortraitOutcome("reddedildi", "Tek kullanımlık üretim onayı gerekli.")
        except PortraitRejected as error:
            return PortraitOutcome("reddedildi", str(error))
        except PortraitUnavailable as error:
            return PortraitOutcome("tamamlanmadi", str(error))
        except (OSError, KeyError, LookupError):
            return PortraitOutcome("tamamlanmadi", "Yerel portre üreticisi şu an kullanılamıyor.")
        finally:
            _returning_review.reset(marker)
        if reply.decision is AuthorizationDecision.REQUIRE_APPROVAL:
            if approval_id is None and reply.approval_id is not None:
                return PortraitOutcome("onay_bekliyor", "Seçilen kaynakları ve yerel çıktıyı doğrula.",
                                       approval_id=reply.approval_id)
            return PortraitOutcome("reddedildi", "Onay eksik, kullanılmış veya bu seçime ait değil.")
        if reply.decision is not AuthorizationDecision.ALLOW or reply.provider_id != PROVIDER:
            return PortraitOutcome("reddedildi", "Bu işlem için AURA üretim izni yok.")
        result = reply.result
        if (not isinstance(result, dict) or result.get("recipe") != RECIPE
                or result.get("story_sha256") != selected.story_sha256
                or result.get("portrait_sha256") != selected.portrait_sha256
                or result.get("actor") != selected.actor or result.get("job") != selected.job
                or result.get("destination") != self._destination
                or ("options" in result) != (selected.options is not None)
                or (selected.options is not None and result.get("options") != list(selected.options))):
            return PortraitOutcome("tamamlanmadi", "Üretim makbuzu doğrulanamadı.")
        return PortraitOutcome("hazir", "Düzenlenebilir yerel portre paketi hazır.", receipt=result)
