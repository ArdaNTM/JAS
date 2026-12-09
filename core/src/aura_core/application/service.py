from httpx import AsyncClient

from aura_core.contracts.messages import (
    InferenceRequest,
    InferenceResponse,
)
from aura_core.runtime.protocol import InferenceRuntime


class InferenceService:
    def __init__(self, runtime: InferenceRuntime) -> None:
        self._runtime = runtime

    def infer(
        self,
        request: InferenceRequest,
    ) -> InferenceResponse:
        return self._runtime.infer(request)
    def infer_stream(self, request: InferenceRequest):
        """Use the active inference runtime's incremental capability when supported."""
        stream = getattr(self._runtime, "infer_stream", None)
        if callable(stream):
            yield from stream(request)
        else:
            result = self._runtime.infer(request)
            yield {"delta": result.content}
            yield {"done": True, "finish_reason": result.finish_reason}


    def infer_stream_async(
        self, request: InferenceRequest, *, reviewed_voice_profile: bool = False, client: AsyncClient | None = None,
        frame_terminal: bool = False,
    ):
        terminal_options = {"frame_terminal": True} if frame_terminal else {}
        if reviewed_voice_profile:
            return self._runtime.infer_stream_async(
                request, reviewed_voice_profile=True, client=client, **terminal_options,
            )
        return self._runtime.infer_stream_async(request, **terminal_options)
