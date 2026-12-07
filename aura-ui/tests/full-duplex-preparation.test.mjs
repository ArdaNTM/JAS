import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as turns from "../src/voice/localVoiceTurnAcceptance.ts";
import * as timing from "../src/voice/conversationCaptureTiming.ts";
import * as actualErrors from "../src/voice/voiceMessagesTr.ts";
import * as drawerKeys from "../src/components/drawerTabKey.ts";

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
    useContext(context) { return context; },
    useLayoutEffect(effect) { effect(); },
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
function fixture({ allowPcm = false, allowRecording = false, delayedClose = false } = {}) {
  const life = hooks(), ui = hooks();
  const readiness = [], posts = [], grants = [], deletions = [], openedContexts = [], worklets = [];
  const pcmRequests = [], pcmNodes = [], seen = [], audioRequests = [], recorderInstances = [], interrupts = [];
  const contextCloses = [], pendingDeletes = [], speechStates = [];
  let tick = null, now = 0, energy = 0;
  const onTranscript = (text, conversation) => {
    assert.ok(allowPcm || allowRecording, "Startup cannot dispatch captured text");
    seen.push({ text, conversation });
  };
  let nextId = 0;
  const readHealth = () => { const task = deferred(); readiness.push(task); return task.promise; };
  const actual = load("../src/voice/useFullDuplexAura.ts", {
    react: life.react, "./voiceMessagesTr": actualErrors,
    "./speechRequestTracker": { createSpeechRequestTracker: () => ({ clear() {} }) },
    "./voiceOutputGate": { createVoiceOutputGate: () => ({ enabled: () => true }) },
    "./localVoiceTurnAcceptance": turns, "./transcriptWake": {}, "./conversationCaptureTiming": timing,
    "./audioSpectrum": { createSpectrumPublisher: () => () => {} }, "../api/client": { getVoiceReadiness: readHealth },
    "./speechPresentation": {}, "./orderedAudioPlayback": {}, "./eventAnnouncements": {},
  }, {
    testEnv: {},
    navigator: { mediaDevices: { getUserMedia() { const task = deferred(); grants.push(task); return task.promise; } } },
    MediaRecorder: class Recorder {
      mimeType = "audio/webm"; state = "inactive";
      constructor() { assert.ok(allowRecording); recorderInstances.push(this); }
      start() { this.state = "recording"; }
      stop() { this.state = "inactive"; this.onstop?.(); }
      data(bytes) { this.ondataavailable?.({ data: new Blob([new Uint8Array(bytes)]) }); }
    },
    AudioContext: class Context {
      sampleRate; closed = 0;
      constructor(options = {}) { this.sampleRate = options.sampleRate ?? 48000; openedContexts.push(this); }
      createMediaStreamSource() { return { connect() {} }; }
      createAnalyser() { return { fftSize: 0, getFloatTimeDomainData(samples) { samples.fill(energy); } }; }
      createGain() { return { gain: { value: 1 }, connect() {}, disconnect() {} }; }
      audioWorklet = { addModule() { const task = deferred(); worklets.push(task); return task.promise; } };
      async close() {
        this.closed++;
        if (delayedClose) {
          const task = deferred();
          contextCloses.push({ ...task, context: this });
          return task.promise;
        }
      }
    },
    AudioWorkletNode: class {
      constructor() {
        assert.ok(allowPcm, "Invalidated startup cannot install worklet");
        this.port = { close() {} };
        pcmNodes.push(this);
      }
      connect() {} disconnect() {}
    },
    window: { dispatchEvent() {} },
    crypto: { randomUUID: () => "speech-" + ++nextId },
    performance: { now() { return now; } },
    requestAnimationFrame: callback => { tick = callback; return 1; },
    cancelAnimationFrame: () => { tick = null; },
    fetch(url, options) {
      assert.equal(options.credentials, "same-origin");
      if (options.method === "DELETE") {
        deletions.push(url);
        if (!delayedClose) return Promise.resolve({ ok: true });
        const task = deferred();
        pendingDeletes.push({ ...task, url });
        return task.promise;
      }
      const data = JSON.parse(options.body), task = deferred();
      if (url === "/api/speech/sessions/pcm") {
        assert.ok(allowPcm);
        pcmRequests.push({ ...task, data, signal: options.signal });
        return task.promise;
      }
      if (url === "/api/speech/sessions/audio") {
        assert.ok(allowRecording);
        audioRequests.push({ ...task, data, signal: options.signal });
        return task.promise;
      }
      if (url === "/api/speech/sessions/interrupt") {
        assert.ok(allowRecording);
        interrupts.push(data);
        return Promise.resolve(accept);
      }
      assert.equal(url, "/api/speech/sessions");
      assert.equal(data.confirmed, true);
      posts.push({ ...task, id: data.session_id });
      return task.promise;
    },
  });
  const panel = load("../src/FullDuplexPanel.tsx", { react: ui.react, "react/jsx-runtime": jsxRuntime,
    "./api/client": { getVoiceReadiness: readHealth }, "./components/LocalTtsBenchmark": { default: () => null },
    "./components/drawerVoiceVisibility": { DrawerVoiceVisibility: true },
  }, { testEnv: {}, window: { confirm() { assert.fail("Cancellation cannot request new permission"); } } });
  const render = () => life.render(() => actual.useFullDuplexAura(onTranscript, state => speechStates.push(state)));
  const panelTree = voice => ui.render(() => panel.default({ voice, goal: "", conversationStartBlocked: true }));
  return { render, panelTree, readiness, posts, grants, deletions, openedContexts, worklets, life, pcmRequests, pcmNodes, seen, audioRequests, recorderInstances, interrupts, contextCloses, pendingDeletes, speechStates,
    frame(time, value) { assert.ok(tick); now = time; energy = value; tick(); },
  };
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

test("the actual drawer cancels pending voice when navigating away, but keyboard focus alone or an active session stays safe", async () => {
  const f = fixture();
  const ui = hooks();
  const stub = { default: () => null };
  const Drawer = load("../src/components/SystemDrawer.tsx", { react: ui.react, "react/jsx-runtime": jsxRuntime,
    "./drawerImageVisibility": { DrawerImageVisibility: { Provider: Symbol() } },
    "./drawerVoiceVisibility": { DrawerVoiceVisibility: { Provider: Symbol() } },
    "./DeferredImageStudioBoundary": stub, "./AstralAttestorHealth": stub, "./DrawerPlacementControl": stub,
    "./drawerTabKey": drawerKeys,
    "../api/client": {},
  }, { testEnv: {} }).default;
  // Execute the production App navigation functions, binding only their local setters and real cancellation.
  const source = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const ast = ts.createSourceFile("App.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const functions = [];
  function visit(node) {
    if (ts.isFunctionDeclaration(node) && node.name?.text === "showDrawer") functions.push(node.getText(ast));
    if (ts.isVariableStatement(node) && node.declarationList.declarations.some(decl => decl.name.getText(ast) === "closeDrawer")) {
      functions.push(node.getText(ast));
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  assert.equal(functions.length, 2);
  const through = ts.transpileModule(functions.join("\n"), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  let open = true, requested = "voice";
  const navigation = new Function("cancelDuplexPreparation", "useCallback", "setDrawerSection", "setDrawer",
    "setShelfVoiceInput", "setPrimitiveVoiceInput", "setPrimitiveVoicePart",
    through + "\nreturn { showDrawer, closeDrawer };")(() => f.render().cancelStart(), fn => fn,
      value => { requested = value; }, value => { open = value; }, () => {}, () => {}, () => {});
  const renderDrawer = () => ui.render(() => Drawer({
    open, startSection: requested, sections: { voice: "Sohbet ve ses", documents: "Belgeler" },
    onClose: navigation.closeDrawer, onLeaveVoice: f.render().cancelStart,
  }));
  const first = f.render().start();
  const tree = renderDrawer();
  const docs = find(tree, node => node.props.id === "aura-drawer-tab-documents");
  const voice = find(tree, node => node.props.id === "aura-drawer-tab-voice");
  const key = { key: "ArrowRight", preventDefault() {} };
  voice.props.onKeyDown(key);
  assert.equal(f.render().starting, true, "roving focus isn't tab activation");
  voice.props.onClick();
  assert.equal(f.render().starting, true);
  docs.props.onClick();
  assert.equal(f.render().starting, false);
  f.readiness[0].resolve(health);
  await first;
  assert.equal(f.posts.length, 0);

  const second = f.render().start();
  let escaped = false;
  renderDrawer().props.onCancel({ preventDefault() { escaped = true; } });
  assert.equal(escaped, true);
  assert.equal(open, false);
  assert.equal(f.render().starting, false);
  f.readiness[1].resolve(health);
  await second;
  assert.equal(f.posts.length, 0);

  navigation.showDrawer("voice");
  const third = f.render().start();
  navigation.showDrawer("documents");
  assert.equal(requested, "documents");
  assert.equal(f.render().starting, false);
  f.readiness[2].resolve(health);
  await third;
  assert.equal(f.posts.length, 0);

  navigation.showDrawer("voice");
  const active = f.render().start();
  f.readiness[3].resolve(health);
  await pause();
  f.posts[0].resolve(accept);
  await pause();
  const track = stream();
  f.grants[0].resolve(track);
  await active;
  navigation.closeDrawer();
  assert.equal(f.render().active, true);
  assert.equal(f.render().conversationActive, false);
  assert.equal(track.stopped, 0);
  assert.deepEqual(f.deletions, []);
  assert.match(source, /fullDuplex\.active\s+\? <>[\s\S]*?Mikrofon açık · Ses metni inceleme modu[\s\S]*?fullDuplex\.stop\(\)\}>Mikrofonu kapat/);
  await f.render().stop();
  assert.equal(track.stopped, 1);
});

test("an unresolved stopped PCM stream does not block or overwrite freshly restarted Turkish listening", async () => {
  const f = fixture({ allowPcm: true });
  const enable = async index => {
    const turn = f.render().start("sherpa");
    f.readiness[index].resolve({ ...health, sherpa_onnx: { enabled: true, available: true } });
    await pause();
    f.posts[index].resolve(accept);
    await pause();
    f.grants[index].resolve(stream());
    await pause();
    f.worklets[index].resolve();
    await turn;
    assert.equal(f.render().active, true);
    return f.pcmNodes[index].port.onmessage;
  };
  const emit = (callback, n) => callback({ data: new Uint8Array([n]).buffer });

  const previous = await enable(0);
  // Fill the old bound and queue a local end marker behind the deliberately stalled first frame.
  f.frame(100, 0.1);
  for (let i = 0; i < 12; i++) emit(previous, i);
  f.frame(1000, 0);
  await pause();
  const old = f.pcmRequests[0];
  assert.deepEqual(old.data, { session_id: "speech-1", pcm_base64: "AA==", end: false });
  assert.equal(f.pcmRequests.length, 1);
  await f.render().stop();
  assert.equal(old.signal.aborted, true);
  assert.deepEqual(f.deletions, ["/api/speech/sessions/speech-1"]);

  const fresh = await enable(1);
  f.frame(1100, 0.1);
  emit(previous, 99); // Queued event from a detached worklet cannot reserve capacity.
  emit(fresh, 42);
  emit(fresh, 43);
  f.frame(2000, 0);
  await pause();
  assert.equal(f.pcmRequests.length, 2, "fresh frame must dispatch without awaiting the old promise");
  const newFirst = f.pcmRequests[1];
  assert.deepEqual(newFirst.data, { session_id: "speech-2", pcm_base64: "Kg==", end: false });
  assert.notEqual(newFirst.signal, old.signal);
  const recentStatus = f.render().message;
  old.reject(new Error("deliberately late old transport failure"));
  await pause();
  assert.equal(f.render().message, recentStatus);
  assert.equal(f.pcmRequests.length, 2, "old queued frames and end never enter the new session");
  newFirst.resolve({ ok: true, json: async () => ({ wake_detected: false }) });
  await pause();
  assert.deepEqual(f.pcmRequests[2].data, { session_id: "speech-2", pcm_base64: "Kw==", end: false });
  f.pcmRequests[2].resolve({ ok: true, json: async () => ({ wake_detected: false }) });
  await pause();
  assert.deepEqual(f.pcmRequests[3].data, { session_id: "speech-2", pcm_base64: "", end: true });
  assert.equal(f.pcmRequests[3].signal, newFirst.signal);
  f.pcmRequests[3].resolve({ ok: true, json: async () => ({ transcript: "Bugün ajandayı aç." }) });
  await pause();
  assert.deepEqual(f.seen, [{ text: "Bugün ajandayı aç.", conversation: false }]);
  assert.match(f.render().message, /HENÜZ GÖNDERİLMEDİ/);
  await f.render().stop();
  assert.equal(newFirst.signal.aborted, true);
});

test("Kes ve dinle cancels only the prior browser speech turn and accepts a fresh one in the same live session", async () => {
  const f = fixture({ allowRecording: true });
  const task = f.render().start(false, true);
  f.readiness[0].resolve(health);
  await pause();
  f.posts[0].resolve(accept);
  await pause();
  const track = stream();
  f.grants[0].resolve(track);
  await task;
  const before = f.render();
  assert.equal(before.conversationActive, true);
  assert.equal(before.sessionId, "speech-1");

  f.frame(100, 0.1);
  f.recorderInstances[0].data([10]);
  f.frame(1000, 0);
  await pause();
  const old = f.audioRequests[0];
  assert.deepEqual(old.data, { session_id: "speech-1", audio_base64: "Cg==", confirmed: true });
  assert.equal(f.render().busy, true);
  await f.render().interruptAndListen();
  assert.equal(old.signal.aborted, true);
  assert.deepEqual(f.interrupts, [{ session_id: "speech-1", confirmed: true }]);
  assert.equal(f.render().sessionId, "speech-1");
  assert.equal(f.render().conversationActive, true);
  assert.equal(f.render().busy, false);
  assert.equal(track.stopped, 0);
  assert.match(f.render().message, /sıradaki cümleni söyle/);

  f.frame(1250, 0.1);
  assert.equal(f.recorderInstances.length, 1, "keep the existing echo guard");
  f.frame(1400, 0.1);
  f.recorderInstances[1].data([11]);
  f.frame(2300, 0);
  await pause();
  assert.equal(f.audioRequests.length, 2, "fresh utterance need not wait for an old browser request");
  const fresh = f.audioRequests[1];
  assert.deepEqual(fresh.data, { session_id: "speech-1", audio_base64: "Cw==", confirmed: true });
  assert.notEqual(fresh.signal, old.signal);
  old.resolve({ ok: true, json: async () => ({ transcript: "Eski sonuç sohbete düşmemeli." }) });
  await pause();
  assert.deepEqual(f.seen, [], "late old transcript must not dispatch even after quiet time");
  assert.equal(f.render().busy, true, "stale finally must not clear current request");
  fresh.resolve({ ok: true, json: async () => ({ transcript: "Bu yeni Türkçe cümle." }) });
  await pause();
  assert.deepEqual(f.seen, [{ text: "Bu yeni Türkçe cümle.", conversation: true }]);
  assert.equal(f.render().busy, false);
  assert.ok(f.render().captureTiming);
  await f.render().stop();
  assert.equal(track.stopped, 1);
});

test("closing the active mic releases immediately; an old context or Core close cannot change a newly started voice session", async () => {
  const f = fixture({ delayedClose: true });
  const enable = async index => {
    const task = f.render().start(false, true);
    f.readiness[index].resolve(health);
    await pause();
    f.posts[index].resolve(accept);
    await pause();
    const track = stream();
    f.grants[index].resolve(track);
    await task;
    return track;
  };

  const oldTrack = await enable(0);
  const oldStop = f.render().stop();
  const closed = f.render();
  assert.equal(closed.active, false);
  assert.equal(closed.sessionId, null);
  assert.equal(oldTrack.stopped, 1);
  assert.deepEqual(f.speechStates, ["listening", "idle"]);
  assert.match(closed.message, /Mikrofon bu cihazda kapatıldı. Yerel oturum kapanıyor/);
  assert.equal(f.contextCloses[0].context, f.openedContexts[0]);
  assert.equal(f.pendingDeletes[0].url, "/api/speech/sessions/speech-1");
  await f.render().stop();
  assert.equal(f.pendingDeletes.length, 1, "an already detached session cannot be closed again");

  const newTrack = await enable(1);
  const listening = f.render().message;
  f.contextCloses[0].resolve();
  f.pendingDeletes[0].resolve({ ok: true });
  await oldStop;
  assert.equal(f.render().message, listening);
  assert.equal(f.render().active, true);
  assert.equal(f.render().sessionId, "speech-2");
  assert.deepEqual(f.speechStates, ["listening", "idle", "listening"]);
  assert.equal(newTrack.stopped, 0);
  assert.equal(f.openedContexts[1].closed, 0);

  const freshStop = f.render().stop();
  assert.equal(newTrack.stopped, 1);
  assert.equal(f.contextCloses[1].context, f.openedContexts[1]);
  assert.equal(f.pendingDeletes[1].url, "/api/speech/sessions/speech-2");
  f.pendingDeletes[1].resolve({ ok: false, status: 503 });
  await freshStop; // Core settlement is not held behind the audio context.
  assert.match(f.render().message, /Mikrofon bu cihazda kapatıldı. Yerel oturumun kapandığı doğrulanamadı/);
  f.contextCloses[1].resolve();
  assert.equal(f.render().active, false);
});
