"""Project-owned no-audio substitute for the packaged Piper process boundary."""
import asyncio
import json
import os
import sys
import time
from pathlib import Path


def work():
    def reply(value):
        print(json.dumps(value), flush=True)

    reply({"ready": True})
    for line in sys.stdin:
        text = json.loads(line)["text"]
        pid = os.getpid()
        if text == "Bekle":
            Path(sys.argv[2]).write_text(str(pid), encoding="utf-8")
            time.sleep(60)
        reply({"audio_base64": "YQ==", "mime_type": "audio/wav", "pid": pid})


async def serve():
    from mcp.server import Server
    from mcp.server.stdio import stdio_server
    from mcp.types import CallToolResult, ListToolsResult, Tool
    from aura_core.tts.piper_worker import PiperWorker

    worker = PiperWorker((sys.executable, "-u", __file__, "worker", sys.argv[2]))

    async def call(ctx, params):
        result = await worker.synthesize((params.arguments or {})["text"])
        return CallToolResult(content=[], structuredContent=result)

    async def tools(ctx, params):
        return ListToolsResult(tools=[Tool(name="synthesize", inputSchema={"type": "object"})])

    try:
        await worker.warm()
        service = Server("piper-worker-substitute", on_call_tool=call, on_list_tools=tools)
        async with stdio_server() as (reader, writer):
            await service.run(reader, writer, service.create_initialization_options())
    finally:
        await worker.close()


if sys.argv[1] == "worker":
    work()
else:
    asyncio.run(serve())
