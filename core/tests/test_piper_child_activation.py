"""Prove the shipped Piper child entry point waits before native initialization."""
import asyncio
import os
from pathlib import Path
import subprocess
import sys

import pytest

from aura_core.tts import piper_worker
from aura_core.tts.piper_worker import PIPER_BOOT_SIGNAL, PiperWorker
from test_piper_recover_warm import FIXTURE, cancel, read_trace, stage


def _isolated(path, **extra):
    ns = {key: value for key, value in os.environ.items() if not key.startswith("AURA_PIPER_")}
    return {**ns, "PYTHONPATH": str(Path(__file__).resolve().parents[1] / "src"),
            "PYTHONDONTWRITEBYTECODE": "1", "HOME": str(path), **extra}


@pytest.mark.parametrize("data", [
    b"", b"OTHER\n", b'{"text":"Merhaba"}\n', PIPER_BOOT_SIGNAL[:-1], PIPER_BOOT_SIGNAL[:-1] + b" X\n",
])
def test_shipped_child_exits_without_inspecting_model_after_eof_or_unrelated_input(tmp_path, data):
    child = Path(__file__).resolve().parents[1] / "scripts/piper_tts_mcp.py"
    ready = subprocess.run([sys.executable, "-B", str(child), "--synthesis-worker"], input=data,
                           env=_isolated(tmp_path), capture_output=True, timeout=8)
    # No model configuration is supplied. Inspecting it at all would raise,
    # even if a genuine Piper package happens to be installed in this runtime.
    assert ready.returncode == 0 and ready.stdout == b"" and ready.stderr == b""


def test_exact_parent_signal_enters_existing_female_voice_validation(tmp_path):
    child = Path(__file__).resolve().parents[1] / "scripts/piper_tts_mcp.py"
    ready = subprocess.run([sys.executable, "-B", str(child), "--synthesis-worker"], input=PIPER_BOOT_SIGNAL,
                           env=_isolated(tmp_path, AURA_PIPER_VOICE_PROFILE="antalia"),
                           capture_output=True, timeout=8)
    assert ready.returncode != 0 and ready.stdout == b""
    assert b"AURA_PIPER_MODEL_PATH is required" in ready.stderr


def test_handle_canceled_during_owner_close_never_activates_isolated_real_child(tmp_path, monkeypatch):
    async def verify():
        trace = tmp_path / "trace"
        original = asyncio.create_subprocess_exec
        started = asyncio.Event()
        share_handle = asyncio.Event()
        observed = []

        async def hold(*args, **kwargs):
            child = await original(*args, env=_isolated(
                tmp_path, PIPER_STANDIN_BOOT="1", PIPER_STANDIN_PREPARE_LOG=str(trace),
            ), **kwargs)
            observed.append(child)
            started.set()
            await share_handle.wait()
            return child

        monkeypatch.setattr(piper_worker, "_SPAWN_RETIREMENT_WAIT_SECONDS", .07)
        monkeypatch.setattr(asyncio, "create_subprocess_exec", hold)
        worker = PiperWorker((sys.executable, "-u", str(FIXTURE), "worker", str(tmp_path / "unused")),
                             activate_on_handle=True)
        warm = asyncio.create_task(worker.warm())
        try:
            await asyncio.wait_for(started.wait(), 2)
            (pid,) = await stage(trace, "spawn", 1)
            await cancel(warm)
            await asyncio.wait_for(worker.close(), 2)  # app close may precede handoff
            assert worker.continuity_snapshot()[0] == "unconfirmed"
            assert len(observed) == 1 and observed[0].pid == pid
            assert read_trace(trace) == [{"kind": "spawn", "pid": pid}]
            share_handle.set()
            await asyncio.wait_for(observed[0].wait(), 2)
            assert read_trace(trace) == [{"kind": "spawn", "pid": pid}], "native initialization did not start"
            with pytest.raises(RuntimeError, match="closed"):
                await worker.synthesize("Yetkisiz eski ses")
        finally:
            share_handle.set()
            if not warm.done():
                await cancel(warm)
            for child in observed:
                if child.returncode is None:
                    try:
                        child.kill()
                    except ProcessLookupError:
                        pass
                    await asyncio.wait_for(child.communicate(), 2)
    asyncio.run(verify())
