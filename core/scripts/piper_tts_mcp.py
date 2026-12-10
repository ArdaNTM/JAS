"""Local Turkish Piper voice behind AURA's existing MCP/Gateway boundary.

No implicit voice download; voice model and its licensing are managed by the
operator. Cache voice loading to remove the per-utterance ONNX startup cost.
"""
from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import io
import json
import os
import sys
import threading
import wave
from functools import lru_cache
from pathlib import Path
from typing import Any

from aura_core.tts.piper_continuity import PIPER_CONTINUITY_URI, serve_piper_resource
from aura_core.tts.piper_worker import PIPER_BOOT_SIGNAL, PiperWorker
from aura_core.tts.text import clean_for_speech
from aura_core.tts.turkish_measurements import spell_turkish_currency, spell_turkish_measurements

import mcp.server.stdio
import mcp.types as types
from mcp.server import Server, ServerRequestContext

_voice_lock = threading.Lock()
_cached_voice: Any = None
_cached_identity: tuple[str, str, str] | None = None


_ANTALIA_HASHES = (
    "8da26b23b8855ce9fcd600a8756dc2cbeed6f9014e899d90df637c899e03cdf4",
    "e6ff7446c60e0f7e62fc972bd99f3c68a9f0a45ee48d3f508dcde764e8501f3f",
)


def _voice_profile() -> str:
    profile = os.getenv("AURA_PIPER_VOICE_PROFILE", "").strip().casefold()
    if profile not in ("", "antalia"):
        raise ValueError("Desteklenmeyen Türkçe ses profili.")
    return profile


def _fingerprint(path: Path) -> tuple[int, int, int, int, int]:
    f = path.stat()
    return f.st_dev, f.st_ino, f.st_size, f.st_mtime_ns, f.st_ctime_ns


@lru_cache(maxsize=4)
def _verify_asset(path: Path, signature: tuple[int, int, int, int, int], expected: str) -> None:
    with path.open("rb") as asset:
        digest = hashlib.file_digest(asset, "sha256").hexdigest()
    if _fingerprint(path) != signature or not hmac.compare_digest(digest, expected):
        raise ValueError("Antalia ses dosyası doğrulanamadı. Başka sese geçilmeyecek.")


def _voice_paths() -> tuple[Path, Path]:
    raw = os.getenv("AURA_PIPER_MODEL_PATH", "").strip()
    if not raw:
        raise RuntimeError("AURA_PIPER_MODEL_PATH is required for local Turkish Piper speech.")
    model = Path(raw).expanduser()
    config_raw = os.getenv("AURA_PIPER_CONFIG_PATH", "").strip()
    config = Path(config_raw).expanduser() if config_raw else Path(str(model) + ".json")
    if not model.is_file() or model.suffix.lower() != ".onnx":
        raise RuntimeError("Piper ONNX voice model is missing.")
    if not config.is_file():
        raise RuntimeError("Piper voice configuration .onnx.json is missing.")
    # Do not accidentally use an English voice for a Turkish interface.
    metadata = json.loads(config.read_text(encoding="utf-8-sig"))
    language = metadata.get("language", {})
    language_code = language.get("code") if isinstance(language, dict) else language
    if language_code not in ("tr_TR", "tr-TR"):
        raise RuntimeError("AURA Turkish TTS requires a tr_TR Piper voice.")
    if _voice_profile() == "antalia":
        model, config = model.resolve(strict=True), config.resolve(strict=True)
        for path, digest in zip((model, config), _ANTALIA_HASHES):
            _verify_asset(path, _fingerprint(path), digest)
    return model, config


def synthesize(text: str) -> dict[str, Any]:
    global _cached_voice, _cached_identity
    if not text.strip() or len(text) > 4000:
        raise ValueError("Speech text must have 1..4000 characters")
    text = clean_for_speech(text)
    if not text:
        raise ValueError("Speech text has no speakable content")
    model, config = _voice_paths()
    text = spell_turkish_currency(spell_turkish_measurements(text))
    identity = (_voice_profile(), str(model.resolve()), str(config.resolve()))
    try:
        from piper import PiperVoice, SynthesisConfig
    except ImportError as exc:
        raise RuntimeError("Piper selected but piper-tts is not installed in the Core Python environment.") from exc
    with _voice_lock:
        if _cached_voice is None or _cached_identity != identity:
            _cached_voice = PiperVoice.load(str(model), config_path=str(config))
            _cached_identity = identity
        buffer = io.BytesIO()
        def bounded(name: str, default: str, low: float, high: float) -> float:
            value = float(os.getenv(name, default))
            if not low <= value <= high:
                raise ValueError("Invalid local Piper voice synthesis setting")
            return value

        # Pace and natural variation are configurable, with safe finite limits.
        # Model/voice quality remains voice-dependent.
        syn_config = SynthesisConfig(
            length_scale=bounded("AURA_PIPER_LENGTH_SCALE", "0.96", 0.7, 1.6),
            noise_scale=bounded("AURA_PIPER_NOISE_SCALE", "0.72", 0.2, 1.2),
            noise_w_scale=bounded("AURA_PIPER_NOISE_W_SCALE", "0.85", 0.2, 1.2),
        )
        with wave.open(buffer, "wb") as wav_file:
            _cached_voice.synthesize_wav(text, wav_file, syn_config=syn_config)
    encoded = base64.b64encode(buffer.getvalue()).decode("ascii")
    if len(encoded) > 16_000_000:
        raise RuntimeError("Piper synthesized audio exceeds delivery limit")
    return {
        "mime_type": "audio/wav",
        "audio_base64": encoded,
        "voice": model.stem,
        "provider": "piper",
        **({"voice_profile": "antalia", "synthetic_voice": True} if identity[0] == "antalia" else {}),
    }


async def handle_list_tools(ctx: ServerRequestContext, params: Any) -> types.ListToolsResult:
    return types.ListToolsResult(tools=[types.Tool(
        name="synthesize",
        description="Synthesize local Turkish speech with a configured Piper voice.",
        inputSchema={
            "type": "object",
            "properties": {"text": {"type": "string", "maxLength": 4000}},
            "required": ["text"],
            "additionalProperties": False,
        },
    )])


async def handle_call_tool(ctx: ServerRequestContext, params: types.CallToolRequestParams,
                           *, worker: PiperWorker) -> types.CallToolResult:
    if params.name != "synthesize":
        return types.CallToolResult(content=[types.TextContent(type="text", text="Unknown tool")], isError=True)
    try:
        result = await worker.synthesize(str((params.arguments or {}).get("text", "")))
        # FullDuplexSessionManager's EventBusAudioPlayer consumes the structured
        # result, not a JSON string in the MCP text content.
        return types.CallToolResult(
            content=[types.TextContent(type="text", text=json.dumps({
                "mime_type": result["mime_type"], "voice": result["voice"],
            }))],
            structuredContent=result,
        )
    except Exception as exc:
        # Return only an error class; never include local paths or provider secrets.
        return types.CallToolResult(
            content=[types.TextContent(type="text", text=f"Piper synthesis failed ({type(exc).__name__})")],
            isError=True,
        )


def validate_configuration() -> None:
    """Load and cache the configured local ONNX voice before MCP readiness."""
    global _cached_voice, _cached_identity
    model, config = _voice_paths()
    try:
        from piper import PiperVoice
    except ImportError as exc:
        raise RuntimeError("Piper selected but piper-tts is not installed in the Core Python environment.") from exc
    identity = (_voice_profile(), str(model.resolve()), str(config.resolve()))
    with _voice_lock:
        if _cached_voice is None or _cached_identity != identity:
            _cached_voice = PiperVoice.load(str(model), config_path=str(config))
            _cached_identity = identity


def _synthesis_worker_main() -> None:
    """Private stdio child: same validation/cache, no request metadata or paths."""
    def send(row):
        sys.stdout.buffer.write(json.dumps(row, ensure_ascii=False).encode("utf-8") + b"\n")
        sys.stdout.buffer.flush()

    # Before model file inspection/import/native loading, require the
    # parent's positive handoff. If the owner exits while the OS handle
    # is still pending, its pipe closing cannot trigger a model load.
    if sys.stdin.buffer.readline(len(PIPER_BOOT_SIGNAL) + 1) != PIPER_BOOT_SIGNAL:
        return
    validate_configuration()
    send({"ready": True})
    while raw := sys.stdin.buffer.readline(64_001):
        if len(raw) > 64_000 or not raw.endswith(b"\n"):
            return
        ticket = None
        try:
            body = json.loads(raw)
            text = body.get("text")
            if not isinstance(text, str):
                raise ValueError("Invalid voice request")
            if "native_reply_ticket" in body:
                supplied = body["native_reply_ticket"]
                if not isinstance(supplied, str) or len(supplied) != 24 or any(ch not in "0123456789abcdef" for ch in supplied):
                    raise ValueError("Invalid local reply ticket")
                ticket = supplied
            result = synthesize(text)
        except Exception as exc:
            result = {"error": type(exc).__name__}
        if ticket is not None:
            result["native_reply_ticket"] = ticket
        send(result)


async def main() -> None:
    antalia = _voice_profile() == "antalia"
    worker = PiperWorker(
        (sys.executable, "-u", str(Path(__file__).resolve()), "--synthesis-worker"),
        activate_on_handle=True,
        # Explicit runtime-operator choice, scoped to the existing pinned
        # Turkish female voice. Remains off for other providers/profiles.
        recover_warm_after_cut=(os.getenv("AURA_PIPER_WARM_RECOVERY", "0") == "1"
                                and antalia),
    )

    async def call(ctx: ServerRequestContext, params: types.CallToolRequestParams):
        return await handle_call_tool(ctx, params, worker=worker)

    async def resources(_ctx, _params):
        return types.ListResourcesResult(resources=[
            types.Resource(uri=PIPER_CONTINUITY_URI, name="piper-continuity", mime_type="application/json"),
        ])

    async def read_resource(_ctx, params: types.ReadResourceRequestParams):
        state, recovery = worker.continuity_snapshot()
        return serve_piper_resource(params.uri, state=state, recovery_enabled=recovery)

    try:
        # Keep the existing readiness gate: validate and warm before advertising.
        await worker.warm()
        server = Server(
            "aura-piper-tts",
            on_list_tools=handle_list_tools,
            on_call_tool=call,
            **({"on_list_resources": resources, "on_read_resource": read_resource} if antalia else {}),
        )
        async with mcp.server.stdio.stdio_server() as (read_stream, write_stream):
            await server.run(read_stream, write_stream, server.create_initialization_options())
    finally:
        await worker.close()


if __name__ == "__main__":
    if sys.argv[1:] == ["--synthesis-worker"]:
        _synthesis_worker_main()
    else:
        asyncio.run(main())
