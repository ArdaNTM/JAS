"""A canceled Piper startup retains exact ownership of the real OS child."""
import asyncio
import os
import sys
from contextlib import asynccontextmanager

import pytest

from aura_core.tts import piper_worker
from aura_core.tts.piper_worker import PiperWorker
from test_piper_recover_warm import FIXTURE, cancel, read_trace, stage


@asynccontextmanager
async def held_start(tmp_path, monkeypatch, *, fail=False, limit=.9):
    trace = tmp_path / "process-trace"
    started = asyncio.Event()
    release = asyncio.Event()
    spawning = []
    actual_spawn = asyncio.create_subprocess_exec

    async def spawn(*args, **kwargs):
        number = len(spawning)
        if number == 0 and fail:
            spawning.append(None)
            started.set()
            await release.wait()
            raise FileNotFoundError("project-owned synthetic spawn failure")
        if number == 1 and not fail:
            assert spawning[0].returncode is not None, "two workers would load simultaneously"
        child = await actual_spawn(*args, env={
            **os.environ, "PIPER_STANDIN_PREPARE_LOG": str(trace),
        }, **kwargs)
        spawning.append(child)
        if number == 0:
            started.set()
            # Simulate the OS allocated the PID, but the process object has
            # not yet reached the canceled warm/synthesis request.
            await release.wait()
        return child

    monkeypatch.setattr(piper_worker, "_SPAWN_RETIREMENT_WAIT_SECONDS", limit, raising=False)
    monkeypatch.setattr(asyncio, "create_subprocess_exec", spawn)
    worker = PiperWorker((sys.executable, "-u", str(FIXTURE), "worker", str(tmp_path / "hold")),
                         recover_warm_after_cut=True)
    try:
        yield worker, trace, spawning, started, release
    finally:
        release.set()
        try:
            await asyncio.wait_for(worker.close(), 3)
        finally:
            # This is our disposable child process only. Reap any leftovers
            # even on a regression or on failure of the production cleanup.
            for child in spawning:
                if child is None or child.returncode is not None:
                    continue
                try:
                    child.kill()
                except ProcessLookupError:
                    pass
                await asyncio.wait_for(child.communicate(), 2)


@pytest.mark.parametrize("operation", ["warm", "speak"])
def test_cut_before_spawn_handle_does_not_duplicate_workers(tmp_path, monkeypatch, operation):
    async def verify():
        async with held_start(tmp_path, monkeypatch) as (worker, trace, children, started, release):
            first = asyncio.create_task(worker.warm() if operation == "warm" else worker.synthesize("Kesildi"))
            next_task = None
            try:
                await asyncio.wait_for(started.wait(), 2)
                (old,) = await stage(trace, "ready", 1)
                await cancel(first)
                assert worker.continuity_snapshot()[0] == "unconfirmed"
                next_task = asyncio.create_task(worker.synthesize("Yeni yanıt."))
                await asyncio.sleep(.035)
                assert len(children) == 1 and not next_task.done()
                assert children[0].returncode is None
                release.set()
                result = await asyncio.wait_for(next_task, 2)
                assert len(children) == 2 and children[0].returncode is not None
                assert result["pid"] == children[1].pid != old
                assert worker.continuity_snapshot()[0] == "ready"
                assert [(event["kind"], event["pid"]) for event in read_trace(trace)] == [
                    ("spawn", old), ("ready", old), ("spawn", children[1].pid),
                    ("ready", children[1].pid), ("synthesize", children[1].pid),
                ]
            finally:
                release.set()
                for task in (first, next_task):
                    if task is not None and not task.done():
                        await cancel(task)
    asyncio.run(verify())


def test_unsettled_handle_has_a_bound_without_revoking_cleanup_or_retrying(tmp_path, monkeypatch):
    async def verify():
        async with held_start(tmp_path, monkeypatch, limit=.07) as (worker, trace, children, started, release):
            first = asyncio.create_task(worker.synthesize("İlk"))
            await asyncio.wait_for(started.wait(), 2)
            await stage(trace, "ready", 1)
            await cancel(first)
            with pytest.raises(RuntimeError, match="önceki Piper işlemi"):
                await asyncio.wait_for(worker.synthesize("Çakışan"), 2)
            assert len(children) == 1 and children[0].returncode is None
            assert worker.continuity_snapshot()[0] == "unconfirmed"
            release.set()
            await asyncio.wait_for(children[0].wait(), 2)
            recovery = await asyncio.wait_for(worker.synthesize("İşlem kapanınca"), 2)
            assert recovery["pid"] != children[0].pid and len(children) == 2
            assert [x["kind"] for x in read_trace(trace)].count("synthesize") == 1
    asyncio.run(verify())


def test_failed_spawn_has_no_worker_to_reap_before_real_next_speech(tmp_path, monkeypatch):
    async def verify():
        async with held_start(tmp_path, monkeypatch, fail=True) as (worker, trace, children, started, release):
            first = asyncio.create_task(worker.synthesize("İlk"))
            await asyncio.wait_for(started.wait(), 2)
            await cancel(first)
            following = asyncio.create_task(worker.synthesize("Sonraki"))
            try:
                await asyncio.sleep(.035)
                assert children == [None] and not following.done()
                release.set()
                result = await asyncio.wait_for(following, 2)
                assert children[0] is None and result["pid"] == children[1].pid
                assert [x["kind"] for x in read_trace(trace)] == ["spawn", "ready", "synthesize"]
            finally:
                release.set()
                if not following.done():
                    await cancel(following)
    asyncio.run(verify())


def test_cut_again_or_close_during_the_fence_keeps_one_exact_retirement_owner(tmp_path, monkeypatch):
    async def verify():
        async with held_start(tmp_path, monkeypatch) as (worker, trace, children, started, release):
            first = asyncio.create_task(worker.synthesize("İlk"))
            await asyncio.wait_for(started.wait(), 2)
            await stage(trace, "ready", 1)
            await cancel(first)
            waiting = asyncio.create_task(worker.synthesize("İkinci"))
            await asyncio.sleep(.025)
            assert len(children) == 1
            await cancel(waiting)
            closing = asyncio.create_task(worker.close())
            try:
                await asyncio.sleep(.025)
                assert not closing.done() and children[0].returncode is None
                release.set()
                await asyncio.wait_for(closing, 2)
                assert len(children) == 1 and children[0].returncode is not None
                assert worker.continuity_snapshot()[0] != "ready"
                with pytest.raises(RuntimeError, match="closed"):
                    await worker.synthesize("Kapalı")
            finally:
                release.set()
                if not closing.done():
                    await cancel(closing)
    asyncio.run(verify())


def test_known_child_without_confirmed_reap_also_blocks_its_replacement(tmp_path, monkeypatch):
    async def verify():
        async with held_start(tmp_path, monkeypatch) as (worker, trace, children, _, release):
            release.set()
            dispose = worker._dispose
            initial_policy = asyncio.Event()

            async def no_os_confirmation(child):
                if not initial_policy.is_set():
                    initial_policy.set()
                    # Model an OS retirement attempt which did not prove
                    # completion. The real synthetic process is still alive.
                    assert child.returncode is None
                    return False
                return await dispose(child)

            monkeypatch.setattr(worker, "_dispose", no_os_confirmation)
            speaking = asyncio.create_task(worker.synthesize("Bekle"))
            try:
                (old,) = await stage(trace, "synthesize", 1)
                await cancel(speaking)
                assert initial_policy.is_set() and children[0].pid == old
                assert worker.continuity_snapshot()[0] == "unconfirmed"
                with pytest.raises(RuntimeError, match="önceki Piper işlemi"):
                    await worker.synthesize("Önceki süreç hâlâ açık")
                assert len(children) == 1 and children[0].returncode is None
                assert await dispose(children[0])
                following = await worker.synthesize("Şimdi devam et")
                assert len(children) == 2 and following["pid"] == children[1].pid != old
                assert [x["kind"] for x in read_trace(trace)].count("synthesize") == 2
            finally:
                if not speaking.done():
                    await cancel(speaking)
    asyncio.run(verify())
