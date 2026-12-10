import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
// Node's EventTarget-compatible runtimes provide CustomEvent for the scoped cut.

import * as acousticPcmTransport from "../src/voice/acousticPcmTransport.ts";
import { voiceComposerShortcut } from "../src/voice/voiceComposerShortcut.ts";
import { transcriptWake } from "../src/voice/transcriptWake.ts";
import * as headsetConversation from "../src/voice/headsetConversation.ts";
import { createReplyAudioDelivery } from "../src/voice/replyAudioDelivery.ts";
import { createReplyContextClaims } from "../src/voice/replyContextClaims.ts";
import { createSpeechRequestTracker } from "../src/voice/speechRequestTracker.ts";
import { createReplyTicketLifecycle } from "../src/voice/replyTicketLifecycle.ts";
import { awaitLocalReplyAcknowledgement } from "../src/voice/localReplyDispatch.ts";
import { hasLocalTurnEnd, readLocalVoiceTurn } from "../src/voice/localVoiceTurnAcceptance.ts";
import { createVoiceOutputGate } from "../src/voice/voiceOutputGate.ts";
import { conversationCaptureTiming } from "../src/voice/conversationCaptureTiming.ts";

import { measuredWorkletMessageAge } from "../src/voice/conversationReplyTiming.ts";

const hookSource = readFileSync(new URL("../src/voice/useFullDuplexAura.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(hookSource.replaceAll(/import\.meta\.env\.[A-Z0-9_]+/g, "undefined"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
};
const accepted = body => ({ ok: true, json: async () => ({ speech_request_id: body.speech_request_id }) });
export const flush = () => new Promise(resolve => setImmediate(resolve));

export function mountVoice({ clock = performance, captureClock, BlobType = Blob, sherpa = false, localConversation = false, acousticConversation = false, acousticAcknowledged = true, acousticStartReady, echoCancellation = false, trackInitiallyEnded = false, location = "http://127.0.0.1:5195", onTranscript = () => assert.fail("unexpected recognition"), openAddressedComposer } = {}) {
  let hookIndex = 0, stream, micStarts = 0, micStops = 0, captureCloses = 0, cancels = 0, pendingPost, pendingReadiness, pendingStartPost, pendingMedia, pendingWorklet, pendingRecognition, pendingPcm, pendingOutput, pendingCaptureClose;
  let nextId = 0, committed = false, callback, rms = 0;
  const capturedStreams = [], recorderStreams = [], recorders = [], worklets = [], gains = [];
  const players = [];
  const values = [], effects = [], cleanups = [], requests = [], buffers = [], states = [];
  const react = {
    useCallback(fn) { return fn; },
    useEffect(effect) { if (!committed) effects.push(effect); },
    useState(initial) {
      const index = hookIndex++;
      if (!(index in values)) values[index] = typeof initial === "function" ? initial() : initial;
      return [values[index], value => { values[index] = typeof value === "function" ? value(values[index]) : value; }];
    },
    useRef(initial) { return values[hookIndex++] ??= { current: initial }; },
  };
  class EventSource {
    constructor(url, options) {
      assert.equal(url, "/api/events/stream");
      assert.deepEqual(options, { withCredentials: true });
      stream = this;
    }
    close() { this.closed = true; }
  }
  class AudioContext {
    constructor(options) {
      this.sampleRate = options?.sampleRate;
      this.audioWorklet = { async addModule(url) {
        assert.equal(url, "/aura-pcm-worklet.js");
        const wait = pendingWorklet; pendingWorklet = undefined;
        await wait?.promise;
      } };
    }
    get currentTime() { return captureClock?.currentTime; }
    get state() { return captureClock?.state; }
    createMediaStreamSource() { return { connect() {} }; }
    createAnalyser() { return { getFloatTimeDomainData(samples) { samples.fill(rms); } }; }
    createGain() {
      const gain = { gain: { value: 1 }, released: false, connect() {}, disconnect() { this.released = true; } };
      gains.push(gain);
      return gain;
    }
    async close() {
      captureCloses++;
      const hold = pendingCaptureClose;
      pendingCaptureClose = undefined;
      await hold?.promise;
    }
  }
  class AudioWorkletNode {
    constructor(_context, name) {
      assert.equal(name, "aura-pcm-processor");
      this.port = { closed: false, close() { this.closed = true; } };
      this.released = false;
      worklets.push(this);
    }
    connect() {}
    disconnect() { this.released = true; }
  }
  class DigitalSilenceReply extends Error {}
  class OrderedAudioPlayback {
    constructor() { players.push(this); this.prepares = 0; this.closes = 0; }
    async prepare() {
      this.prepares++;
      const wait = pendingOutput;
      pendingOutput = undefined;
      await wait?.promise;
    }
    enqueue(_audio, scheduled, _rate, options) {
      const completion = deferred();
      buffers.push({ player: this, scheduled, eligible: options.shouldStart, prefetchNextReply: options.prefetchNextReply,
        resolve: completion.resolve, reject: completion.reject });
      return completion.promise;
    }
    cancel() { cancels++; }
    async close() { this.closes++; }
  }
  const readiness = { sherpa_onnx: { enabled: sherpa, available: sherpa, ...(acousticConversation ? { asr_language: "tr-TR", wake_phrase: "Hey AURA" } : {}) }, full_duplex_available: true, local_conversation_available: localConversation, local_acoustic_conversation_available: acousticConversation };
  const modules = {
    "./acousticPcmTransport": acousticPcmTransport,
    "./replyAudioDelivery": { createReplyAudioDelivery },
    "./replyContextClaims": { createReplyContextClaims },
    "./headsetConversation": headsetConversation, "./transcriptWake": { transcriptWake }, "./voiceComposerShortcut": { voiceComposerShortcut }, react, "./localReplyDispatch": { awaitLocalReplyAcknowledgement }, "./speechRequestTracker": { createSpeechRequestTracker }, "./replyTicketLifecycle": { createReplyTicketLifecycle }, "./voiceOutputGate": { createVoiceOutputGate },
    "./conversationCaptureTiming": { conversationCaptureTiming }, "./conversationReplyTiming": { measuredWorkletMessageAge }, "./localVoiceTurnAcceptance": { hasLocalTurnEnd, readLocalVoiceTurn }, "./audioSpectrum": { createSpectrumPublisher: () => () => {} }, "./orderedAudioPlayback": { DigitalSilenceReply, OrderedAudioPlayback },
    "../api/client": { getVoiceReadiness: async () => { const wait = pendingReadiness; pendingReadiness = undefined; await wait?.promise; return readiness; } },
  };
  const require = path => modules[path] ?? {};
  const request = async (path, init) => {
    const body = init.body && JSON.parse(init.body);
    requests.push({ path, method: init.method, body, signal: init.signal });
    if (init.method === "DELETE" && path.startsWith("/api/speech/sessions/")) {
      const sessionId = decodeURIComponent(path.slice("/api/speech/sessions/".length));
      return { ok: true, status: 200, json: async () => ({ session_id: sessionId, state: "idle" }) };
    }
    if (path === "/api/speech/sessions" && pendingStartPost) {
      const wait = pendingStartPost;
      pendingStartPost = undefined;
      await wait.promise;
    }
    if (path === "/api/speech/sessions" && body?.acoustic_chat) {
      return { ok: true, json: async () => ({ session_id: body.session_id, acoustic_chat: acousticAcknowledged,
        ...(acousticStartReady === undefined ? {} : { acoustic_start_ready: acousticStartReady, state: "listening", pcm_batch_max: 3 }) }) };
    }
    if (path.endsWith("/pcm") && body?.discard) {
      return { ok: true, json: async () => ({ session_id: body.session_id, discarded: true }) };
    }
    if (path.endsWith("/pcm")) {
      const wait = pendingPcm; pendingPcm = undefined;
      const result = await wait?.promise;
      return { ok: true, json: async () => ({
        session_id: body.session_id, complete: body.end, wake_detected: false, listening: false, transcript: "",
        ...result, transcript: body.end ? result?.transcript ?? "" : "",
      }) };
    }
    if (path.endsWith("/audio") && pendingRecognition) {
      const wait = pendingRecognition; pendingRecognition = undefined;
      const transcript = await wait.promise;
      return { ok: true, json: async () => ({ transcript }) };
    }
    if (path.endsWith("/speak") && pendingPost) {
      const pending = pendingPost;
      pendingPost = undefined;
      await pending.promise;
    }
    return accepted(body ?? {});
  };
  const navigator = { mediaDevices: { async getUserMedia() {
    micStarts++;
    const wait = pendingMedia; pendingMedia = undefined;
    await wait?.promise;
    const track = {
      readyState: trackInitiallyEnded ? "ended" : "live",
      stop() { micStops++; this.readyState = "ended"; },
      getSettings: () => ({ echoCancellation }),
    };
    const captured = { getTracks: () => [track], getAudioTracks: () => [track] };
    capturedStreams.push(captured);
    return captured;
  } } };
  class MediaRecorder {
    constructor(stream) { recorderStreams.push(stream); recorders.push(this); this.state = "inactive"; }
    start() { this.state = "recording"; }
    stop() { this.state = "inactive"; this.onstop?.(); }
  }
  const crypto = { randomUUID: () => "00000000-0000-0000-0000-" + String(++nextId).padStart(12, "0") };
  const module = { exports: {} };
  new Function("require", "module", "exports", "navigator", "EventSource", "AudioContext", "MediaRecorder", "AudioWorkletNode", "fetch",
    "crypto", "window", "requestAnimationFrame", "cancelAnimationFrame", "performance", "Blob", outputText)(
    require, module, module.exports, navigator, EventSource, AudioContext, MediaRecorder, AudioWorkletNode, request,
    crypto, globalThis.window ?? { dispatchEvent() {}, location: { href: location } }, next => { callback = next; return 1; }, () => {}, clock, BlobType,
  );
  function render() {
    hookIndex = 0;
    const hooks = module.exports.useFullDuplexAura(onTranscript, state => states.push(state), openAddressedComposer);
    if (!committed) {
      committed = true;
      for (const effect of effects) cleanups.push(effect());
    }
    return hooks;
  }
  render();
  return {
    render, stream, requests, buffers, states, capturedStreams, recorderStreams, recorders, worklets, gains,
    microphoneFrame(energy) { rms = energy; callback(); },
    holdCaptureClose() { pendingCaptureClose = deferred(); return pendingCaptureClose; },
    holdPcm() { pendingPcm = deferred(); return pendingPcm; },
    holdRecognition() { pendingRecognition = deferred(); return pendingRecognition; },
    holdWorklet() { pendingWorklet = deferred(); return pendingWorklet; },
    players,
    holdOutput() { pendingOutput = deferred(); return pendingOutput; },
    holdReadiness() { pendingReadiness = deferred(); return pendingReadiness; },
    holdStartPost() { pendingStartPost = deferred(); return pendingStartPost; },
    holdMedia() { pendingMedia = deferred(); return pendingMedia; },
    holdNextPost() { pendingPost = deferred(); return pendingPost; },
    capture: () => [micStarts, micStops, captureCloses],
    cancelCount: () => cancels,
    dispose: () => { for (const cleanup of cleanups) cleanup?.(); },
    rawEvent(data) { stream.onmessage({ data }); },
    event(body, event = "SpeechAudioReady") {
      stream.onmessage({ data: JSON.stringify({ event, data: { audio_base64: "YQ==", ...body } }) });
    },
    speaks: () => requests.filter(entry => entry.path === "/api/speech/sessions/speak"),
  };
}
