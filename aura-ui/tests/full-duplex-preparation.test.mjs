import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as actualErrors from "../src/voice/voiceMessagesTr.ts";

const jsx = (type, props) => ({ type, props });
const jsxRuntime = { jsx, jsxs: jsx, Fragment: Symbol("Fragment") };
const pause = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
  let resolve, reject;
  const promise = new Promise((ok, no) => { resolve = ok; reject = no; });
  return { promise, resolve, reject };
}
function load(path, imports, bindings) {
  const full = readFileSync(new URL(path, import.meta.url), "utf8").replace(/import\.meta\.env/gu, "testEnv");
  const { outputText } = ts.transpileModule(full, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const result = { exports: {} };
  new Function("require", "module", "exports", ...Object.keys(bindings), outputText)
    (name => { assert.ok(Object.hasOwn(imports, name), name); return imports[name]; },
      result, result.exports, ...Object.values(bindings));
  return result.exports;
}
function hooks() {
  const slots = [], effects = [];
  let i = 0, e = 0;
  const react = {
    useCallback: fn => fn,
    useEffect(effect) { effects[e++] = effect; },
    useState(initial) { const j = i++; if (!(j in slots)) slots[j] = initial; return [slots[j], next => {
      slots[j] = typeof next === "function" ? next(slots[j]) : next;
    }]; },
    useRef(initial) { const j = i++; return slots[j] ??= { current: initial }; },
  };
  return { react, effects, render(fn) { i = e = 0; return fn(); } };
}
function find(node, condition) {
  if (Array.isArray(node)) {
    for (const child of node) {
      const match = find(child, condition);
      if (match) return match;
    }
  } else if (node?.props) {
    if (condition(node)) return node;
    return find(node.props.children, condition);
  }
  return null;
}
const health = { local_conversation_available: true, full_duplex_available: true,
  sherpa_onnx: { enabled: false, available: false } };
function fixture() {
  const life = hooks(), ui = hooks();
  const readiness = [], posts = [], grants = [], deletions = [], openedContexts = [], worklets = [];
  const onTranscript = () => assert.fail("Startup cannot dispatch captured text");
  let nextId = 0;
  const readHealth = () => { const task = deferred(); readiness.push(task); return task.promise; };
  const actual = load("../src/voice/useFullDuplexAura.ts", {
    react: life.react, "./voiceMessagesTr": actualErrors,
    "./speechRequestTracker": { createSpeechRequestTracker: () => ({ clear() {} }) },
    "./voiceOutputGate": { createVoiceOutputGate: () => ({ enabled: () => true }) },
    "./localVoiceTurnAcceptance": {}, "./transcriptWake": {}, "./conversationCaptureTiming": {},
    "./audioSpectrum": { createSpectrumPublisher: () => () => {} }, "../api/client": { getVoiceReadiness: readHealth },
    "./speechPresentation": {}, "./orderedAudioPlayback": {}, "./eventAnnouncements": {},
  }, {
    testEnv: {},
    navigator: { mediaDevices: { getUserMedia() { const task = deferred(); grants.push(task); return task.promise; } } },
    MediaRecorder: class Recorder {},
    AudioContext: class Context {
      sampleRate; closed = 0;
      constructor(options = {}) { this.sampleRate = options.sampleRate ?? 48000; openedContexts.push(this); }
      createMediaStreamSource() { return { connect() {} }; }
      createAnalyser() { return { fftSize: 0 }; }
      audioWorklet = { addModule() { const task = deferred(); worklets.push(task); return task.promise; } };
      async close() { this.closed++; }
    },
    AudioWorkletNode: class { constructor() { assert.fail("Invalidated startup cannot install worklet"); } },
    window: { dispatchEvent() {} },
    crypto: { randomUUID: () => "speech-" + ++nextId },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    fetch(url, options) {
      assert.equal(options.credentials, "same-origin");
      if (options.method === "DELETE") { deletions.push(url); return Promise.resolve({ ok: true }); }
      assert.equal(url, "/api/speech/sessions");
      const data = JSON.parse(options.body), task = deferred();
      assert.equal(data.confirmed, true);
      posts.push({ ...task, id: data.session_id });
      return task.promise;
    },
  });
  const panel = load("../src/FullDuplexPanel.tsx", { react: ui.react, "react/jsx-runtime": jsxRuntime,
    "./api/client": { getVoiceReadiness: readHealth }, "./components/LocalTtsBenchmark": { default: () => null },
  }, { testEnv: {}, window: { confirm() { assert.fail("Cancellation cannot request new permission"); } } });
  const render = () => life.render(() => actual.useFullDuplexAura(onTranscript));
  const panelTree = voice => ui.render(() => panel.default({ voice, goal: "", conversationStartBlocked: true }));
  return { render, panelTree, readiness, posts, grants, deletions, openedContexts, worklets, life };
}
const accept = { ok: true, json: async () => ({}) };
const stream = () => { const result = { stopped: 0 }; return Object.assign(result,
  { getTracks: () => [{ stop() { result.stopped++; } }] }); };

test("production full-duplex cancel skips delayed readiness and cleans only its own late Core session", async () => {
  const f = fixture();
  const old = f.render().start();
  const preparing = f.render();
  assert.equal(preparing.starting, true);
  const cancel = find(f.panelTree(preparing), node => node.type === "button" &&
    node.props.children === "Ses oturumu hazırlığını iptal et");
  assert.ok(cancel);
  cancel.props.onClick();
  assert.equal(f.render().starting, false);
  f.readiness[0].resolve(health);
  await old;
  assert.equal(f.posts.length, 0);
  assert.equal(f.grants.length, 0);

  const late = f.render().start();
  f.readiness[1].resolve(health);
  await pause();
  assert.equal(f.posts[0].id, "speech-1");
  f.render().cancelStart();
  assert.deepEqual(f.deletions, [], "must not delete before create transaction settles");
  const fresh = f.render().start();
  f.readiness[2].resolve(health);
  await pause();
  assert.equal(f.posts[1].id, "speech-2");
  f.posts[0].resolve(accept);
  await late;
  assert.deepEqual(f.deletions, ["/api/speech/sessions/speech-1"]);
  assert.equal(f.grants.length, 0);
  assert.equal(f.render().starting, true, "an old completion cannot clear a new preparation");
  f.posts[1].resolve(accept);
  await pause();
  f.render().cancelStart();
  const lateTrack = stream();
  f.grants[0].resolve(lateTrack);
  await fresh;
  assert.equal(lateTrack.stopped, 1);
  assert.equal(f.openedContexts.length, 0);
  assert.deepEqual(f.deletions, ["/api/speech/sessions/speech-1", "/api/speech/sessions/speech-2"]);
  assert.match(f.render().message, /iptal edildi.*gönderilmedi/);
});

test("cancel while AudioWorklet loads releases opened local resources without publishing the session", async () => {
  const f = fixture();
  const starting = f.render().start("sherpa");
  f.readiness[0].resolve({ ...health, sherpa_onnx: { enabled: true, available: true } });
  await pause();
  f.posts[0].resolve(accept);
  await pause();
  const track = stream();
  f.grants[0].resolve(track);
  await pause();
  assert.equal(f.worklets.length, 1);
  f.render().cancelStart();
  assert.equal(track.stopped, 1);
  assert.equal(f.openedContexts[0].closed, 1);
  assert.equal(f.render().active, false);
  f.worklets[0].resolve();
  await starting;
  assert.equal(f.openedContexts[0].closed, 1);
  assert.deepEqual(f.deletions, ["/api/speech/sessions/speech-1"]);
});

test("a startup failure never prints raw browser data and stale errors cannot replace cancellation", async () => {
  const f = fixture();
  const first = f.render().start();
  f.readiness[0].reject(new Error("PATH_ZEKI_INGILIZCE"));
  await first;
  assert.match(f.render().message, /Yerel ses oturumu açılamadı/);
  assert.doesNotMatch(f.render().message, /PATH_ZEKI_INGILIZCE/);
  const next = f.render().start();
  f.readiness[1].resolve(health);
  await pause();
  f.posts[0].resolve(accept);
  await pause();
  f.render().cancelStart();
  f.grants[0].reject(new DOMException("Internal device threat", "NotAllowedError"));
  await next;
  assert.match(f.render().message, /iptal edildi/);
  assert.doesNotMatch(f.render().message, /Internal device threat/);
});

test("an explicitly restarted fresh non-streaming session starts normally and can still be stopped", async () => {
  const f = fixture();
  const task = f.render().start();
  f.readiness[0].resolve(health);
  await pause();
  f.posts[0].resolve(accept);
  await pause();
  const track = stream();
  f.grants[0].resolve(track);
  await task;
  const active = f.render();
  assert.equal(active.active, true);
  assert.equal(active.starting, false);
  assert.equal(active.sessionId, "speech-1");
  assert.equal(track.stopped, 0);
  assert.deepEqual(f.deletions, []);
  await active.stop();
  assert.equal(track.stopped, 1);
  assert.deepEqual(f.deletions, ["/api/speech/sessions/speech-1"]);
  assert.equal(f.render().active, false);
});
