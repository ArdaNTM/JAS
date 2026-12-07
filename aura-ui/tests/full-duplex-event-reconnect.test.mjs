import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { createSpeechRequestTracker } from "../src/voice/speechRequestTracker.ts";
import { awaitLocalReplyAcknowledgement, LOCAL_REPLY_ACK_DEADLINE_MS } from "../src/voice/localReplyDispatch.ts";
import { createVoiceOutputGate } from "../src/voice/voiceOutputGate.ts";

const hookSource = readFileSync(new URL("../src/voice/useFullDuplexAura.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(hookSource.replaceAll(/import\.meta\.env\.[A-Z0-9_]+/g, "undefined"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};
const accepted = body => ({ ok: true, json: async () => ({ speech_request_id: body.speech_request_id }) });
const flush = () => new Promise(resolve => setImmediate(resolve));

function mountVoice() {
  let hookIndex = 0, stream, micStarts = 0, micStops = 0, captureCloses = 0, cancels = 0, pendingPost;
  let nextId = 0, committed = false;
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
    createMediaStreamSource() { return { connect() {} }; }
    createAnalyser() { return {}; }
    async close() { captureCloses++; }
  }
  class OrderedAudioPlayback {
    enqueue(_audio, scheduled, _rate, options) {
      const completion = deferred();
      buffers.push({ scheduled, eligible: options.shouldStart, resolve: completion.resolve });
      return completion.promise;
    }
    cancel() { cancels++; }
    async close() {}
  }
  const modules = {
    react, "./localReplyDispatch": { awaitLocalReplyAcknowledgement }, "./speechRequestTracker": { createSpeechRequestTracker }, "./voiceOutputGate": { createVoiceOutputGate },
    "./audioSpectrum": { createSpectrumPublisher: () => () => {} }, "./orderedAudioPlayback": { OrderedAudioPlayback },
    "../api/client": { getVoiceReadiness: async () => ({ sherpa_onnx: { enabled: false, available: false }, full_duplex_available: true }) },
  };
  const require = path => modules[path] ?? {};
  const request = async (path, init) => {
    const body = init.body && JSON.parse(init.body);
    requests.push({ path, method: init.method, body, signal: init.signal });
    if (path.endsWith("/speak") && pendingPost) {
      const pending = pendingPost;
      pendingPost = undefined;
      await pending.promise;
    }
    return accepted(body ?? {});
  };
  const navigator = { mediaDevices: { async getUserMedia() {
    micStarts++;
    return { getTracks: () => [{ stop() { micStops++; } }] };
  } } };
  const crypto = { randomUUID: () => "00000000-0000-0000-0000-" + String(++nextId).padStart(12, "0") };
  const module = { exports: {} };
  new Function("require", "module", "exports", "navigator", "EventSource", "AudioContext", "MediaRecorder", "fetch",
    "crypto", "requestAnimationFrame", "cancelAnimationFrame", outputText)(
    require, module, module.exports, navigator, EventSource, AudioContext, class MediaRecorder {}, request,
    crypto, () => 1, () => {},
  );
  function render() {
    hookIndex = 0;
    const hooks = module.exports.useFullDuplexAura(() => assert.fail("unexpected recognition"), state => states.push(state));
    if (!committed) {
      committed = true;
      for (const effect of effects) cleanups.push(effect());
    }
    return hooks;
  }
  render();
  return {
    render, stream, requests, buffers, states,
    holdNextPost() { pendingPost = deferred(); return pendingPost; },
    capture: () => [micStarts, micStops, captureCloses],
    cancelCount: () => cancels,
    dispose: () => { for (const cleanup of cleanups) cleanup?.(); },
    event(body, event = "SpeechAudioReady") {
      stream.onmessage({ data: JSON.stringify({ event, data: { ...body, audio_base64: "YQ==" } }) });
    },
    speaks: () => requests.filter(entry => entry.path === "/api/speech/sessions/speak"),
  };
}

test("actual local voice hook discards queued and waiting audio on transport loss and accepts only new synthesis after reconnect", async () => {
  const ui = mountVoice();
  ui.stream.onerror();
  assert.match(ui.render().message, /yerel olay akışına bağlanılamadı/u);
  ui.stream.onopen();
  assert.match(ui.render().message, /Ses oturumunu başlatabilirsin/u);
  await ui.render().start();
  const id = ui.render().sessionId;
  assert.ok(id);
  assert.deepEqual(ui.capture(), [1, 0, 0]);

  assert.equal(await ui.render().speak("Tarayıcıdaki ses"), true);
  ui.event(ui.speaks()[0].body);
  assert.equal(ui.buffers.length, 1);
  assert.equal(ui.buffers[0].eligible(), true);
  ui.buffers[0].scheduled({ acceptedAtMs: 1 });
  await flush();
  assert.equal(ui.render().speaking, true);

  const delayed = ui.holdNextPost();
  const old = ui.render().speak("Sentezi henüz bitmeyen ses");
  const waiting = ui.speaks()[1].body;
  ui.stream.onerror();
  ui.stream.onerror(); // Browser retry events must not stop the player again.
  assert.equal(ui.cancelCount(), 1);
  assert.equal(ui.render().eventConnected, false);
  assert.equal(ui.render().speaking, false);
  assert.equal(ui.render().browserAudioScheduling, null);
  assert.match(ui.render().message, /Bekleyen sesler iptal edildi; mikrofon oturumu açık/u);
  assert.equal(ui.buffers[0].eligible(), false);
  assert.equal(await ui.render().speak("Bağlantı yokken"), false);
  assert.equal(ui.speaks().length, 2);
  ui.event(waiting);
  assert.equal(ui.buffers.length, 1);
  assert.deepEqual(ui.capture(), [1, 0, 0]);
  assert.equal(ui.render().sessionId, id);
  assert.equal(ui.requests.some(entry => entry.path.endsWith("/interrupt") || entry.method === "DELETE"), false);

  ui.stream.onopen();
  assert.equal(ui.render().eventConnected, true);
  assert.match(ui.render().message, /yeniden kuruldu.*tekrar oynatılmaz/u);
  assert.equal(ui.speaks()[1].signal.aborted, true);
  assert.equal(await old, false, "disconnect settles even if fetch never responds");
  delayed.resolve();
  ui.event(waiting);
  ui.buffers[0].resolve();
  await flush();
  assert.equal(ui.buffers.length, 1);
  assert.equal(ui.render().speaking, false);
  assert.equal(await ui.render().speak("Bağlantıdan sonraki yeni ses"), true);
  ui.event(ui.speaks()[2].body);
  assert.equal(ui.buffers.length, 2);
  assert.equal(ui.buffers[1].eligible(), true);
  ui.buffers[1].resolve();
  await flush();

  assert.deepEqual(ui.capture(), [1, 0, 0]);
  ui.dispose();
  ui.stream.onopen();
  ui.stream.onerror();
  assert.equal(ui.stream.closed, true);
  assert.equal(ui.render().eventConnected, false);
});

test("local conversational synthesis retires one late reply without restarting the microphone", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const ui = mountVoice();
  ui.stream.onopen();
  await ui.render().start();
  const sessionId = ui.render().sessionId;
  const delayed = ui.holdNextPost();
  let requestsAtDispatch = 0;
  const speaking = ui.render().speak("Geciken Türkçe yanıt", () => { requestsAtDispatch = ui.speaks().length; });
  assert.equal(requestsAtDispatch, 1, "timing starts only after actual fetch dispatch");
  const retired = ui.speaks()[0];
  const outcome = assert.rejects(speaking, /Yerel ses isteğine zamanında yanıt alınamadı.*Yanıt metni açık kalır/u);
  t.mock.timers.tick(LOCAL_REPLY_ACK_DEADLINE_MS - 1);
  assert.equal(retired.signal.aborted, false);
  t.mock.timers.tick(1);
  assert.equal(retired.signal.aborted, true);
  ui.event(retired.body);
  assert.equal(ui.buffers.length, 0, "delayed audio event is fenced before the awaiting catch resumes");
  await outcome;
  assert.equal(ui.render().sessionId, sessionId);
  assert.deepEqual(ui.capture(), [1, 0, 0]);

  assert.equal(await ui.render().speak("Sıradaki Türkçe yanıt"), true);
  const next = ui.speaks()[1];
  assert.equal(next.body.session_id, sessionId);
  assert.notEqual(next.body.speech_request_id, retired.body.speech_request_id);
  ui.event(next.body);
  assert.equal(ui.buffers.length, 1);
  assert.equal(ui.buffers[0].eligible(), true);
  delayed.resolve();
  ui.event(retired.body);
  ui.buffers[0].resolve();
  await flush();
  assert.equal(ui.buffers.length, 1);
  assert.equal(ui.speaks().length, 2, "there is no automatic resubmission");
  ui.dispose();
});
