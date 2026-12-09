"""Project-owned no-audio substitute for the packaged Piper process boundary."""
import asyncio
import base64
import io
import json
import os
import sys
import time
import struct
import wave
from pathlib import Path


def work():
    path = os.getenv("PIPER_STANDIN_PREPARE_LOG")
    pid = os.getpid()

    def trace(kind):
        if path:
            with Path(path).open("a", encoding="utf-8") as file:
                file.write(json.dumps({"kind": kind, "pid": pid}) + chr(10))

    def reply(value):
        print(json.dumps(value), flush=True)

    recovery = bool(path and Path(path).exists())
    trace("spawn")
    if os.getenv("PIPER_STANDIN_BOOT") == "1":
        from aura_core.tts.piper_worker import PIPER_BOOT_SIGNAL
        if sys.stdin.buffer.readline(len(PIPER_BOOT_SIGNAL) + 1) != PIPER_BOOT_SIGNAL:
            return
    if recovery and (delay := os.getenv("PIPER_STANDIN_DELAY_RECOVERY_SECONDS")):
        time.sleep(float(delay))
    trace("ready")
    reply({"ready": True})
    for line in sys.stdin:
        text = json.loads(line)["text"]
        trace("synthesize")
        if text == "Bekle":
            Path(sys.argv[2]).write_text(str(pid), encoding="utf-8")
            time.sleep(60)
        # A tiny deterministic nonzero PCM waveform, not recorded speech
        # and not a model. Actual browser decoding/playback can verify it.
        output = io.BytesIO()
        with wave.open(output, "wb") as stream:
            stream.setparams((1, 2, 22050, 0, "NONE", "not compressed"))
            stream.writeframes(struct.pack("<h", 300) * 1024)
        reply({"audio_base64": base64.b64encode(output.getvalue()).decode("ascii"),
               "mime_type": "audio/wav", "pid": pid})


async def serve():
    from mcp.server import Server
    from mcp.server.stdio import stdio_server
    from mcp.types import CallToolResult, ListToolsResult, Tool
    from aura_core.tts import piper_worker
    from aura_core.tts.piper_continuity import serve_piper_resource
    from aura_core.tts.piper_worker import PiperWorker

    if limit := os.getenv("PIPER_STANDIN_READY_TIMEOUT"):
        piper_worker._RECOVERY_TIMEOUT_SECONDS = float(limit)

    worker = PiperWorker((sys.executable, "-u", __file__, "worker", sys.argv[2]),
                         recover_warm_after_cut=os.getenv("PIPER_STANDIN_RECOVER_WARM") == "1",
                         activate_on_handle=os.getenv("PIPER_STANDIN_BOOT") == "1")

    if gate := os.getenv("PIPER_STANDIN_RECOVERY_REAP_GATE"):
        actual_dispose = worker._dispose
        retired_children = 0

        async def hold_recovery_result(child):
            nonlocal retired_children
            retired_children += 1
            index = retired_children
            result = await actual_dispose(child)
            if index == 2:
                # The actual child has been signalled and reaped. Hold only
                # result delivery, like delayed scheduling of the cleanup task.
                Path(gate + ".waiting").write_text(str(child.pid), encoding="utf-8")
                async with asyncio.timeout(4):
                    while not Path(gate).exists():
                        await asyncio.sleep(.005)
                if os.getenv("PIPER_STANDIN_RECOVERY_REAP_UNCONFIRMED") == "1":
                    return False
            return result

        worker._dispose = hold_recovery_result

    async def call(ctx, params):
        result = await worker.synthesize((params.arguments or {})["text"])
        return CallToolResult(content=[], structuredContent=result)

    async def tools(ctx, params):
        if marker := os.getenv("PIPER_STANDIN_LIST_MARKER"):
            with Path(marker).open("a", encoding="utf-8") as file:
                file.write("list\n")
        schema = {"type": "object"}
        if os.getenv("PIPER_STANDIN_STRICT_SCHEMA") == "1":
            schema.update(properties={"text": {"type": "string", "maxLength": 5}}, required=["text"],
                          additionalProperties=False)
        return ListToolsResult(tools=[Tool(name="synthesize", inputSchema=schema)])

    async def resource(_ctx, params):
        if marker := os.getenv("PIPER_STANDIN_RESOURCE_READ_MARKER"):
            with Path(marker).open("a", encoding="utf-8") as file:
                file.write("read"+chr(10))
        if gate := os.getenv("PIPER_STANDIN_RESOURCE_READ_GATE"):
            while not Path(gate).exists():
                await asyncio.sleep(.005)
        if delay := os.getenv("PIPER_STANDIN_RESOURCE_READ_DELAY"):
            await asyncio.sleep(float(delay))
        state, recovery = worker.continuity_snapshot()
        return serve_piper_resource(params.uri, state=state, recovery_enabled=recovery)

    opts = {"on_read_resource": resource} if os.getenv("PIPER_STANDIN_CONTINUITY") == "1" else {}
    try:
        await worker.warm()
        service = Server("piper-worker-substitute", on_call_tool=call, on_list_tools=tools, **opts)
        async with stdio_server() as (reader, writer):
            await service.run(reader, writer, service.create_initialization_options())
    finally:
        await worker.close()


if sys.argv[1] == "worker":
    work()
else:
    asyncio.run(serve())
