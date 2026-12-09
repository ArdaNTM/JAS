import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as support from "../src/voice/localOneWayRecordingSupport.ts";
import * as captureGate from "../src/voice/oneWayCaptureGate.ts";
import * as acousticReceipt from "../src/voice/acousticTimingReceipt.ts";
import * as timing from "../src/voice/singleTranscriptTiming.ts";
import * as jobs from "../src/voice/singleTranscriptJob.ts";
import * as turns from "../src/voice/localVoiceTurnAcceptance.ts";
import * as messages from "../src/voice/voiceMessagesTr.ts";
import { createOfflineSceneHandSession } from "../src/spatial/offlineSceneHandSession.ts";
import { createSceneGestureMotion } from "../src/spatial/sceneGestureMotion.ts";
import { createLiveSceneGrab } from "../src/spatial/liveSceneHand.ts";
import { createAstralFrameScheduler } from "../src/components/astralFrameScheduler.ts";
import { appendReviewedText, stageVoiceReview } from "../src/voice/reviewTranscript.ts";
import { makeCreativeScene } from "../src/components/creativeScenes.ts";
import { exportCreativeGlb } from "../src/components/creativeGlb.ts";
import * as desk from "../src/components/officeDeskRevision.ts";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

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
test("cancelled microphone grant cannot disturb live scene input or the reviewed desk edit from a fresh Turkish recording", async () => {
  const globals = new Map(["navigator", "MediaRecorder", "FileReader"].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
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
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
  };
  let revision = { ...desk.ORIGINAL_DESK };
  async function exportedDeskX() {
    const bytes = await exportCreativeGlb(makeCreativeScene(
      "room-v1", "Modern çalışma odası", undefined, undefined, undefined, revision.side));
    const { scene } = await new GLTFLoader().parseAsync(bytes, "");
    scene.updateMatrixWorld(true);
    let anchor;
    scene.traverse(node => { if (node.userData?.roomDeskId === desk.ROOM_DESK_ID) anchor = node; });
    assert.ok(anchor);
    return anchor.children.find(node => node.isMesh).matrixWorld.elements[12];
  }

  let time = 0, x = .5, y = .5, yaw = 0, pitch = 0, selection = 0, draw, frames = 0;
  const motion = createSceneGestureMotion(delta => {
    if (delta.selection) selection++;
    else { yaw += delta.yaw; pitch += delta.pitch; }
  });
  const sceneDraw = createAstralFrameScheduler({
    request: callback => { draw = callback; return ++frames; },
    cancel: () => { draw = null; }, hidden: () => false, staticFrame: () => !motion.pending(),
  }, now => motion.advance(now));
  const grab = createLiveSceneGrab(delta => {
    if (motion.observe(delta, time)) sceneDraw.invalidate();
  }, cursor => { if (!cursor?.grabbed) motion.reset(); });
  const detector = createOfflineSceneHandSession({
    allowed: () => true, clock: () => time, cadence: "adaptive-local",
    detect: async () => {
      const points = Array.from({ length: 21 }, () => [x, y]);
      points[4] = [x - .015, y]; points[8] = [x + .015, y];
      return { schema: "aura.offline-hand-observations.v1", hands: [{ confidence: .96, points }] };
    },
    publish: hands => grab.consume(hands),
  });
  const take = async (now, nextX = .5, nextY = .5) => {
    time = now; x = nextX; y = nextY;
    assert.equal(await detector.submit({ close() {} }, now), true);
  };
  const frame = now => { const callback = draw; draw = null; callback?.(now); };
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
        requests++; assert.equal(await blob.text(), "yerel örnek"); return { text: "Masayı pencerenin soluna alt." };
      } },
    });
    const Control = load("../src/components/OneWayRecordControl.tsx", { "react/jsx-runtime": { jsx } }).default;
    const render = (blocked = false) => {
      cursor = 0;
      const voice = useAuraVoice(text => seen.push(text));
      return { voice, button: Control({ voice, blocked, idleLabel: "Mikrofon", stopLabel: "Durdur" }).props };
    };
    const initialX = await exportedDeskX();
    assert.equal(detector.start(), true);
    for (const t of [0, 55, 110]) await take(t);
    assert.equal(selection, 1);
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
    await take(165, .512, .505);
    frame(181);
    assert.ok(Math.abs(Math.hypot(yaw, pitch) - .012) < 1e-10);
    const stale = stream();
    pending[0](stale);
    await flush();
    assert.equal(stale.track.stops, 1);
    assert.equal(newer.track.stops, 0);
    frame(197); frame(213);
    assert.ok(Math.abs(Math.hypot(yaw, pitch) - .03) < 1e-10);
    assert.equal(draw, null);
    assert.equal(await exportedDeskX(), initialX);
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
    assert.deepEqual(seen, ["Masayı pencerenin soluna alt."]);
    const spoken = stageVoiceReview(null, seen[0], "microphone");
    assert.equal(desk.parseDeskPlacementIntent(spoken.text), null);
    const reviewed = appendReviewedText("", "Masayı pencerenin soluna al.");
    const plan = desk.reviewDeskPlacement(revision, desk.parseDeskPlacementIntent(reviewed));
    assert.ok(plan);
    assert.equal(await exportedDeskX(), initialX);
    revision = desk.applyDeskPlacement(revision, plan);
    const movedX = await exportedDeskX();
    assert.ok(Math.abs(movedX - initialX + 1.09) < 1e-6);
    revision = desk.undoDeskPlacement(revision);
    assert.equal(await exportedDeskX(), initialX);
    assert.ok(Math.abs(Math.hypot(yaw, pitch) - .03) < 1e-10);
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
    "react/jsx-runtime": { jsx, jsxs: jsx }, react: { useState: initial => [initial, () => {}], useEffect: effect => effect() },
    "./api/client": {}, "./components/LocalTtsBenchmark": { default() {} },
    "./components/LiveVoiceDiagnostics": { default() {} },
    "./components/LocalAcousticComparison": { default() {} },
    "./voice/acousticTimingReceipt": acousticReceipt,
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
