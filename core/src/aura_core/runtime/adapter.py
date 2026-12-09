from contextlib import aclosing
from typing import Any
import os
import re

from httpx import AsyncClient

from aura_core.config.backend import BackendConfig
from aura_core.contracts.messages import (
    InferenceRequest,
    InferenceResponse,
)
from aura_core.runtime.backend import InferenceBackend
from aura_core.runtime.errors import BackendInvalidResponseError
from aura_core.runtime.ollama_stage_timing import OllamaStageTiming
from aura_core.runtime.transport import JsonTransport


# The reviewed voice-only route uses the same allocation for warm and live.
# Different Ollama runner settings can otherwise discard the warmed context.
REVIEWED_VOICE_CONTEXT_TOKENS = 4096
REVIEWED_VOICE_KEEP_ALIVE = "5m"



_THOUGHT_OPEN = "<think>"
_THOUGHT_CLOSE = "</think>"
_THOUGHT_MARKER = re.compile(r"</?think>", re.IGNORECASE | re.ASCII)


class _LiveVoiceAnswer:
    """Project explicit inline thought markers out of the private voice route.

    Some Ollama chat templates emit reasoning markers in content rather than
    using the separate thinking field. Only a potential marker suffix is held
    across deltas; the contents of the hidden span are never accumulated.
    """

    def __init__(self) -> None:
        self._depth = 0
        self._pending = ""

    def receive(self, fragment: str) -> str:
        value = self._pending + fragment
        at = 0
        visible = []
        for marker in _THOUGHT_MARKER.finditer(value):
            if self._depth == 0:
                visible.append(value[at:marker.start()])
            if marker.group()[1] != "/":
                self._depth += 1
            elif self._depth:
                self._depth -= 1
            else:
                visible.append(marker.group())
            at = marker.end()

        # Keep at most seven chars; never wait for a token while a visible
        # prefix is already available. ASCII marker matching must not alter
        # Turkish case or normalization in the surrounding answer.
        end = len(value)
        for size in range(min(end - at, len(_THOUGHT_CLOSE) - 1), 0, -1):
            suffix = value[-size:].lower()
            if _THOUGHT_OPEN.startswith(suffix) or _THOUGHT_CLOSE.startswith(suffix):
                end -= size
                break
        self._pending = value[end:]
        if self._depth == 0:
            visible.append(value[at:end])
        return "".join(visible)

    def complete(self) -> str:
        if self._depth:
            raise BackendInvalidResponseError("Live voice provider did not close its thought marker")
        tail, self._pending = self._pending, ""
        return tail


def normalize_ollama_model(model: str) -> str:
    """Normalize Ollama provider-prefix syntax without changing other model tags."""
    if not isinstance(model, str):
        raise ValueError("Ollama model must be a string")
    name = model.strip()
    if name.casefold().startswith("ollama/"):
        name = name[7:]
    if name.casefold() == "qwen3":
        name = "qwen3:latest"
    if not name or any(c.isspace() for c in name) or "/" in name or "\\" in name:
        raise ValueError("Invalid Ollama model name")
    return name


class AdapterBackend(InferenceBackend):
    def __init__(
        self,
        config: BackendConfig,
        transport: JsonTransport,
    ) -> None:
        self._config = config
        self._transport = transport

    def _build_payload(
        self,
        request: InferenceRequest,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "model": normalize_ollama_model(request.model),
            "messages": [
                message.model_dump()
                for message in request.messages
            ],
            "stream": False,
        }

        options: dict[str, Any] = {
            "temperature": request.temperature,
        }

        if request.max_tokens is not None:
            options["num_predict"] = request.max_tokens

        # Opt-in interactive profile: reduce excessive Qwen3 thinking and
        # bound generation. The user's explicit max_tokens always wins.
        if os.getenv("AURA_OLLAMA_FAST_RESPONSE", "0").strip().lower() in {"1", "true", "yes"}:
            if request.max_tokens is None:
                # Bounded independently from untrusted model/user input.
                options["num_predict"] = max(
                    128, min(2048, int(os.getenv("AURA_OLLAMA_FAST_MAX_TOKENS", "1024")))
                )
            payload["think"] = False
            payload["keep_alive"] = "10m"

        payload["options"] = options

        return payload

    def _parse_response(
        self,
        request: InferenceRequest,
        response: dict[str, Any],
    ) -> InferenceResponse:
        message = response.get("message")

        if not isinstance(message, dict):
            raise BackendInvalidResponseError(
                "Inference backend returned an invalid response"
            )

        if "content" not in message:
            raise BackendInvalidResponseError(
                "Inference backend returned an invalid response"
            )

        content = message["content"]
        if isinstance(content, str):
            import re
            content = re.sub(r"^```(?:json)?\s*\n?", "", content.strip(), flags=re.IGNORECASE)
            content = re.sub(r"\n?```\s*$", "", content.strip())

        if not isinstance(content, str):
            raise BackendInvalidResponseError(
                "Inference backend returned an invalid response"
            )

        finish_reason = (
            "stop"
            if response.get("done") is True
            else None
        )

        return InferenceResponse(
            model=request.model,
            content=content,
            finish_reason=finish_reason,
        )

    def infer(
        self,
        request: InferenceRequest,
    ) -> InferenceResponse:
        payload = self._build_payload(request)

        response = self._transport.post_json(
            endpoint=f"{self._config.endpoint}/api/chat",
            payload=payload,
            timeout=self._config.timeout,
        )

        return self._parse_response(
            request,
            response,
        )

    def infer_stream(self, request: InferenceRequest):
        """Optional incremental model response; no capability/tool execution."""
        stream_method = getattr(self._transport, "post_stream_json", None)
        if not callable(stream_method):
            # Preserve provider-agnostic compatibility for injected test runtimes.
            completed = self.infer(request)
            yield {"delta": completed.content}
            yield {"done": True, "finish_reason": completed.finish_reason}
            return

        payload = self._build_payload(request)
        payload["stream"] = True
        for event in stream_method(
            endpoint=f"{self._config.endpoint}/api/chat",
            payload=payload,
            timeout=self._config.timeout,
        ):
            yield from self._visible_stream_events(event)
            if event.get("done") is True:
                return
        raise BackendInvalidResponseError("Inference stream ended before completion")

    async def infer_stream_async(
        self, request: InferenceRequest, *, reviewed_voice_profile: bool = False, client: AsyncClient | None = None,
        frame_terminal: bool = False,
    ):
        """Cancellable native HTTP path for the configured local voice provider."""
        payload = self._build_payload(request)
        payload["stream"] = True
        # This native streaming path is reserved for local real-time voice
        # chat. Do not force thought generation before speech.
        payload["think"] = False
        if reviewed_voice_profile:
            payload["options"]["num_ctx"] = REVIEWED_VOICE_CONTEXT_TOKENS
            payload["keep_alive"] = REVIEWED_VOICE_KEEP_ALIVE
        stream = self._transport.post_stream_json_async(
            endpoint=f"{self._config.endpoint}/api/chat",
            payload=payload,
            timeout=self._config.timeout,
            **({"client": client} if client is not None else {}),
        )
        answer = _LiveVoiceAnswer()
        async with aclosing(stream):
            async for event in stream:
                terminal = event.get("done") is True
                committed_text = ""
                for visible in self._visible_stream_events(event):
                    if visible.get("done") is True:
                        # Keep content and completion from this same provider
                        # row together. No additional read or lookahead.
                        tail = answer.complete()
                        if frame_terminal:
                            if final_text := committed_text + tail:
                                visible["delta"] = final_text
                        elif tail:
                            yield {"delta": tail}
                        timing = OllamaStageTiming.from_terminal(event)
                        if timing != OllamaStageTiming(None, None, None):
                            visible["_ollama_stage_timing"] = timing
                        yield visible
                    elif fragment := answer.receive(visible["delta"]):
                        if frame_terminal and terminal:
                            committed_text = fragment
                        else:
                            yield {"delta": fragment}
                if terminal:
                    return
        raise BackendInvalidResponseError("Inference stream ended before completion")

    @staticmethod
    def _visible_stream_events(event: dict[str, Any]):
        if event.get("error"):
            raise BackendInvalidResponseError("Ollama stream returned an error")
        message = event.get("message")
        if isinstance(message, dict):
            fragment = message.get("content", "")
            if not isinstance(fragment, str):
                raise BackendInvalidResponseError("Inference stream contains invalid content")
            if fragment:
                yield {"delta": fragment}
        if event.get("done") is True:
            yield {"done": True, "finish_reason": event.get("done_reason", "stop")}
