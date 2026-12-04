# Nirvana Voice Engine

Nirvana Voice is an opt-in, local voice path:

`browser microphone → local VAD → sherpa-onnx KWS/streaming ASR → streaming LLM → sentence queue → governed Kokoro MCP TTS → ordered Web Audio`

The microphone remains browser-permission controlled. Speech text, wake words,
and audio never grant permission for actions. TTS execution crosses the existing
MCP Gateway and Permission Engine; generated audio is delivered only to the
local UI event stream.

## Safe default

`AURA_NIRVANA_VOICE_ENABLED` defaults to `0`. No package/model is installed,
downloaded, or loaded automatically. The normal local faster-whisper path
continues when the flag is off. An enabled but unhealthy Sherpa profile
blocks microphone startup instead of silently switching providers.

## Use “Hey AURA” with the local Turkish speech recognizer

The standard full-duplex session uses the existing local faster-whisper
recognizer. With the optional Sherpa profile **off**, open
**Sistem Çekirdeği → Full-Duplex → Yerel ses hazırlığını kontrol et**.
Check the “Hey AURA” microphone option for this session, then press
**Mikrofon + Sesi Başlat** and grant the local microphone prompt if needed.
Say **“Hey AURA”** as a standalone phrase and wait for confirmation. Then say
one command; the 12-second window begins after the wake phrase has been
transcribed. The command appears for review only. Inserting and submitting
are separate user actions. Stop the session when finished.

This is text matching **after local transcription**, not an acoustic keyword
model. Speech detected by the session is locally transcribed even before a
match; browser permission and the explicit session opt-in remain required.
Recognition quality depends on the active model and microphone. No model or
license acknowledgment is installed or set by this option.

## Optional dedicated sherpa-onnx profile

The separate profile still requires owner-installed compatible keyword and
streaming ASR assets, an explicit model-license acknowledgment and a local
microphone opt-in. The documented installer below provisions an English
profile, not verified Turkish wake or command recognition. Prefer its
generated configuration instead of obsolete single-model variables:
the runtime reads separate `AURA_SHERPA_KWS_*` and `AURA_SHERPA_ASR_*`
paths. See **Revision 2** for requirements and the opt-in commands.

## Kokoro and playback

Kokoro remains the selected `speech.synthesize` MCP provider (`AURA_TTS_PROVIDER=kokoro`).
The UI queues sentence-sized LLM output in source order through Web Audio;
incoming speech cancels that queue and requests a server-side interrupt. There
is no browser cloud-TTS fallback.

## Measurements and acceptance

`GET /api/speech/health` reports bounded p50/p95 samples for completed STT,
TTS-first-audio, and browser-first-audio stages. They are observations for the
current machine/model, not a 500 ms promise. Run:

```powershell
Set-Location D:\AURA\JAS\core
uv sync --frozen
uv run pytest tests/test_full_duplex_session.py tests/test_sherpa_onnx_provider.py -q
Set-Location ..\aura-ui
npm run build
```

For a real local smoke test, start Core with its existing launcher, visit the
local UI, explicitly start the full-duplex session, then verify health before
and after one wake-word utterance. CI uses mocks and does not prove microphone,
model, GPU, or end-to-end latency behavior.

## Revision 2: real PCM chunks and distinct profiles

Separate English KWS (gigaspeech-3.3M) and English streaming ASR
(zipformer-en-2023-06-26) are mandatory when Nirvana is enabled. The
AudioWorklet streams 1600 Float32 samples at 16kHz every 100ms to
`/api/speech/sessions/pcm`. KWS wake samples never replay to ASR. Audio
has local-only HTTP authentication and explicit microphone permission.

Opt-in installation: `core/scripts/install_nirvana_voice_models.py`.
Kokoro ONNX fp16 + voice assets use upstream-published SHA-256. The two
sherpa archives do NOT publish hashes in their GitHub release API; their
first download uses pinned URLs, byte sizes, safe extraction and records a
first-use SHA-256 receipt (TOFU, not independent integrity). Confirm model
licenses and archive hashes through an independent channel before production.

In the isolated worktree, run:

```powershell
Set-Location D:\AURA\JAS-voice-check\core
uv sync --frozen --group dev
uv pip install --python .\.venv\Scripts\python.exe sherpa-onnx kokoro-onnx sentencepiece
.\.venv\Scripts\python.exe .\scripts\install_nirvana_voice_models.py --accept-model-licenses --destination D:\AURA\voice-models --env-file .\.env.local
uv run --no-sync --frozen pytest -q tests/test_sherpa_onnx_provider.py tests/test_nirvana_voice_pcm.py tests/test_full_duplex_session.py
uv run --no-sync --frozen python scripts/verify_final_lock.py
```

Start the standalone test worktree with its own launcher only after tests
pass, local remote-storage prerequisites are available, and Electron
dependencies are installed. Check `/api/speech/health` for separate KWS/ASR
English, Kokoro `en-us`, and model availability. Say "AURA" followed by a
short English command; this is not yet validated on the owner's microphone.

The Work 913ms figure was one *warm* local Ollama time-to-first-token,
not complete wake/ASR/TTS playback latency or a guaranteed target.
