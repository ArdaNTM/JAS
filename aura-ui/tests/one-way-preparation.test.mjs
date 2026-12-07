import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as support from "../src/voice/localOneWayRecordingSupport.ts";
import * as captureGate from "../src/voice/oneWayCaptureGate.ts";
import * as timing from "../src/voice/singleTranscriptTiming.ts";
import * as jobs from "../src/voice/singleTranscriptJob.ts";
import * as turns from "../src/voice/localVoiceTurnAcceptance.ts";
import * as messages from "../src/voice/voiceMessagesTr.ts";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const flush = () => new Promise(resolve => setImmediate(resolve));
function load(path, imports) {
  const { outputText } = ts.transpileModule(read(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const module = { exports: {} };
  new Function("require", "module", "exports", outputText)(name => {
    assert.ok(name in imports, name);
    return imports[name];
  }, module, module.exports);
  return module.exports;
}
test("actual one-way button cancels during permission and before recorder start; stale grants do not touch newer recording", async () => {
  const globals = new Map(["navigator", "MediaRecorder"].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const pending = [], recorders = [], seen = [];
  class Recorder {
    static isTypeSupported(type) { return type.startsWith("audio/webm"); }
    constructor(_stream, options) { this.mimeType = options.mimeType; recorders.push(this); }
    start() { this.state = "recording"; }
    stop() { this.state = "inactive"; this.onstop?.(); }
  }
  const slots = [];
  let cursor = 0, requests = 0;
  function slot(init) {
    const index = cursor++;
    if (!(index in slots)) slots[index] = typeof init === "function" ? init() : init;
    return index;
  }
  const jsx = (type, props) => ({ type, props });
  const react = {
    useCallback: fn => fn,
    useEffect() {},
    useState(init) { const i = slot(init); return [slots[i], value => { slots[i] = value; }]; },
    useRef(init) { return slots[slot(() => ({ current: init }))]; },
  };
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { mediaDevices: {
    getUserMedia(options) {
      assert.deepEqual(options, { audio: true });
      return new Promise(resolve => pending.push(resolve));
    },
  } } });
  globalThis.MediaRecorder = Recorder;
  const stream = () => {
    const track = { stops: 0, stop() { this.stops++; } };
    return { track, getTracks() { return [track]; } };
  };
  try {
    const { useAuraVoice } = load("../src/voice/useAuraVoice.ts", {
      react, "./localOneWayRecordingSupport": support, "./oneWayCaptureGate": captureGate,
      "./localVoiceTurnAcceptance": turns, "./voiceMessagesTr": messages, "./singleTranscriptTiming": timing,
      "./singleTranscriptJob": jobs, "./audioSpectrum": {},
      "../api/client": { async transcribeLocalAudio(blob) {
        requests++; assert.equal(await blob.text(), "yerel örnek"); return { text: "Çığ düştü, 42." };
      } },
    });
    const Control = load("../src/components/OneWayRecordControl.tsx", { "react/jsx-runtime": { jsx } }).default;
    const render = (blocked = false) => {
      cursor = 0;
      const voice = useAuraVoice(text => seen.push(text));
      return { voice, button: Control({ voice, blocked, idleLabel: "Mikrofon", stopLabel: "Durdur" }).props };
    };
    render().button.onClick();
    assert.equal(render().voice.state, "starting");
    assert.equal(render(true).button.disabled, false);
    assert.equal(render(true).button.children, "Mikrofon açılışını iptal et");
    render(true).button.onClick();
    assert.equal(render().voice.state, "idle");
    assert.match(render().voice.message, /Kayıt gönderilmedi/);

    render().button.onClick();
    const newer = stream();
    pending[1](newer);
    await flush();
    assert.equal(recorders.length, 1);
    const stale = stream();
    pending[0](stale);
    await flush();
    assert.equal(stale.track.stops, 1);
    assert.equal(newer.track.stops, 0);
    const lateStart = recorders[0].onstart;
    render().button.onClick();
    lateStart();
    assert.equal(render().voice.state, "idle");
    assert.equal(newer.track.stops, 1);
    assert.equal(recorders[0].state, "inactive");
    assert.deepEqual(seen, []);
    assert.equal(requests, 0);

    render().button.onClick();
    const fresh = stream();
    pending[2](fresh);
    await flush();
    const recorder = recorders[1];
    recorder.onstart();
    assert.equal(render().button.children, "Durdur");
    recorder.ondataavailable({ data: new Blob(["yerel örnek"], { type: "audio/webm" }) });
    render().button.onClick();
    await flush();
    assert.equal(requests, 1);
    assert.deepEqual(seen, ["Çığ düştü, 42."]);
    assert.equal(fresh.track.stops, 1);
  } finally {
    for (const [key, descriptor] of globals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});

test("production full-duplex review and chat buttons both respect one-way audio reservation", () => {
  const jsx = (type, props) => ({ type, props });
  const FullDuplex = load("../src/FullDuplexPanel.tsx", {
    "react/jsx-runtime": { jsx, jsxs: jsx }, react: { useState: initial => [initial, () => {}] },
    "./api/client": {}, "./components/LocalTtsBenchmark": { default() {} },
  }).default;
  const starts = [];
  const voice = { eventConnected: true, active: false, starting: false, notices: [], start(...args) { starts.push(args); } };
  function find(node, label) {
    if (!node || typeof node !== "object") return;
    if (node.type === "button" && node.props.children === label) return node.props;
    for (const child of [node.props?.children].flat()) {
      const match = find(child, label);
      if (match) return match;
    }
  }
  const blocked = FullDuplex({ voice, goal: "", conversationStartBlocked: true });
  const review = "SES METNİNİ İNCELEME MODUNDA BAŞLAT";
  assert.equal(find(blocked, review).disabled, true);
  find(blocked, review).onClick();
  assert.equal(find(blocked, "Karşılıklı sohbet başlat").disabled, true);
  find(blocked, "Karşılıklı sohbet başlat").onClick();
  assert.deepEqual(starts, []);
  const ready = FullDuplex({ voice, goal: "" });
  assert.equal(Boolean(find(ready, review).disabled), false);
  find(ready, review).onClick();
  assert.deepEqual(starts, [[false]]);
  const app = read("../src/App.tsx");
  assert.match(app, /micCapturing = voice.state === "recording" \|\| voice.state === "starting"/);
  assert.match(app, /duplexMicBusy = fullDuplex.active \|\| fullDuplex.starting/);
  assert.match(app, /canReplay = speechEnabled && !blocked && !micCapturing && !duplexMicBusy && !continuousMicBusy/);
  assert.match(app, /conversationStartBlocked=\{blocked \|\| micCapturing \|\| continuousMicBusy\}/);
});
