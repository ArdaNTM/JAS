"""Private subprocess bridge to the device-free production speech selectors."""
from __future__ import annotations

from contextlib import contextmanager, suppress
import json
import os
from pathlib import Path
from queue import Empty, Full, Queue
import shutil
import subprocess
from threading import Thread


# Import/bootstrap happens before any timed recognition turn. Keep a separate
# allowance for a cold, loaded CI host without loosening per-turn selection.
_STARTUP_SECONDS = 6.0
_SELECTION_SECONDS = 2.0

class BrowserSelectionError(Exception):
    pass


@contextmanager
def exact_browser_selector(*, native_live_brief: bool = False, acoustic_strong: bool = False):
    node = shutil.which("node")
    if node is None:
        raise BrowserSelectionError("Kesin tarayıcı seçimi için yerel Node.js gerekli; hiçbir ses isteği gönderilmedi.")
    script = Path(__file__).with_name("benchmark_voice_selector.mjs").resolve()
    env = {key: os.environ[key] for key in ("SYSTEMROOT", "SystemRoot") if key in os.environ}
    try:
        arguments = [node, str(script)]
        if native_live_brief:
            arguments.append("--native-live-brief")
        if acoustic_strong:
            arguments.append("--native-acoustic-strong")
        process = subprocess.Popen(
            arguments, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL, env=env, shell=False,
        )
    except OSError as exc:
        raise BrowserSelectionError("Yerel tarayıcı seçicisi başlatılamadı; ses isteği gönderilmedi.") from exc

    replies: Queue = Queue(maxsize=2)
    assert process.stdin is not None and process.stdout is not None

    def read_rows():
        try:
            while raw := process.stdout.readline(8193):
                if len(raw) > 8192 or not raw.endswith(b"\n"):
                    break
                replies.put_nowait(json.loads(raw))
        except (Full, ValueError, OSError):
            pass
        with suppress(Full):
            replies.put_nowait(None)

    reader = Thread(target=read_rows, daemon=True)
    reader.start()

    def read_reply(timeout, timeout_message):
        try:
            row = replies.get(timeout=timeout)
        except Empty as exc:
            raise BrowserSelectionError(timeout_message) from exc
        if not isinstance(row, dict):
            raise BrowserSelectionError("Kesin tarayıcı seçicisi hazır değil veya kapandı.")
        return row

    def select(text: str, *, done: bool = False) -> str:
        if not isinstance(text, str) or len(text) > 24_000:
            raise BrowserSelectionError("Yerel tarayıcı ses seçimi metin sınırını aştı.")
        try:
            process.stdin.write(json.dumps({"text": text, "done": done}).encode("ascii") + b"\n")
            process.stdin.flush()
        except OSError as exc:
            raise BrowserSelectionError("Yerel tarayıcı seçicisi kapandı.") from exc
        value = read_reply(
            _SELECTION_SECONDS, "Yerel tarayıcı seçicisi zamanında yanıt vermedi.",
        ).get("selected")
        if not isinstance(value, str) or len(value) > 420:
            raise BrowserSelectionError("Yerel tarayıcı seçicisinin yanıtı geçersiz.")
        return value

    try:
        if read_reply(
            _STARTUP_SECONDS, "Yerel tarayıcı seçicisi zamanında başlatılamadı; ses isteği gönderilmedi.",
        ) != {"protocol": 1}:
            raise BrowserSelectionError("Yerel tarayıcı seçicisi sürümü eşleşmedi.")
        yield select
    finally:
        if process.poll() is None:
            with suppress(ProcessLookupError):
                process.kill()
        with suppress(subprocess.TimeoutExpired):
            process.wait(timeout=2)
        reader.join(timeout=1)
        process.stdout.close()
        with suppress(OSError):
            process.stdin.close()
