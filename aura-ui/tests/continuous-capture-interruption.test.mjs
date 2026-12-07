import * as pcmClips from "../src/voice/continuousPcmClip.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { createContinuousVoiceSessions } from "../src/voice/continuousVoiceSession.ts";
import { microphoneErrorTr } from "../src/voice/voiceMessagesTr.ts";
import { CONTINUOUS_RECORDING_MISMATCH_TR, CONTINUOUS_RECORDING_UNAVAILABLE_TR,
  localContinuousRecordingSupport, localRecordingMime } from "../src/voice/localOneWayRecordingSupport.ts";
import { appendReviewedText, stageVoiceReview } from "../src/voice/reviewTranscript.ts";
import { changeLamp, parseLampDesign } from "../src/components/lampDesign.ts";
import { applyLampProject, readLampProject, serializeLampProject } from "../src/components/lampProject.ts";
import { makeCreativeScene } from "../src/components/creativeScenes.ts";
import { exportCreativeGlb } from "../src/components/creativeGlb.ts";
import { prepareLampCameraPath } from "../src/components/lampCameraPath.ts";
import { Box3, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { reviewContourPlate } from "../src/spatial/localContourPlate.ts";
import { startContourRevision } from "../src/spatial/localContourRevision.ts";
import { applyContourSpeech, reviewContourSpeech } from "../src/spatial/contourSpeechReview.ts";
import { createOfflineSceneHandSession } from "../src/spatial/offlineSceneHandSession.ts";
import { createLiveSceneGrab } from "../src/spatial/liveSceneHand.ts";
import { createSceneGestureMotion } from "../src/spatial/sceneGestureMotion.ts";
import { createAstralFrameScheduler } from "../src/components/astralFrameScheduler.ts";
import { CONTINUOUS_CAPTURE_INTERRUPTED_TR, CONTINUOUS_PCM_PAUSED_TR, watchContinuousCapture } from "../src/voice/continuousCaptureLifetime.ts";

const read = file => readFileSync(new URL(file, import.meta.url), "utf8");

test("actual continuous voice and held-pinch lifetimes are independent and fence stale input", async () => {
  const { outputText: code } = ts.transpileModule(
    read("../src/voice/useContinuousAuraVoice.ts").replace("import.meta.env.VITE_AURA_VAD_THRESHOLD", "undefined"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  );
  const { outputText: controlCode } = ts.transpileModule(read("../src/components/ContinuousListenControl.tsx"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } });
  const controlModule = { exports: {} };
  new Function("require", "module", "exports", controlCode)(name => {
    assert.equal(name, "react/jsx-runtime");
    return { jsx: (tag, props) => ({ tag, props }), jsxs: (tag, props) => ({ tag, props }) };
  }, controlModule, controlModule.exports);
  const control = (voice, blocked = false) => controlModule.exports.default({ voice, blocked, idleLabel: "Sürekli dinle" }).props;
  const globals = new Map(["AudioContext", "AudioWorkletNode", "location", "MediaRecorder", "navigator", "requestAnimationFrame", "cancelAnimationFrame", "performance", "SpeechRecognition", "webkitSpeechRecognition", "setTimeout", "clearTimeout"]
    .map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const setGlobal = (key, value) => Object.defineProperty(globalThis, key, { configurable: true, value });
  let current = 0, requests = 0, pending, stopCalls = 0, closes = 0, disconnects = 0, releases = 0;
  let frameId = 0, now = 0, energy = 0, rejectPermission = false, initialTrackState = "live", throwOnStop = false;
  let expectedFormat = "audio/webm", permissionGate;
  let supported = type => type.startsWith("audio/webm"), reportedMime = "audio/webm";
  const hooks = [], recorders = [], tracks = [], callbacks = new Map(), recognized = [], formats = [];
  for (const key of ["SpeechRecognition", "webkitSpeechRecognition"]) {
    Object.defineProperty(globalThis, key, { configurable: true, get() { assert.fail("browser recognition fallback read"); } });
  }
  class Track extends EventTarget {
    readyState = initialTrackState;
    stop() { this.readyState = "ended"; ++releases; }
  }
  class Recorder extends EventTarget {
    state = "inactive";
    mimeType = reportedMime;
    constructor(_stream, options) { super(); recorders.push(this); formats.push(options.mimeType); }
    static isTypeSupported(type) { return supported(type); }
    start() { this.state = "recording"; }
    stop() {
      ++stopCalls;
      this.state = "inactive";
      if (throwOnStop) throw Error("Recorder already disconnected");
      this.dispatchEvent(new Event("stop"));
    }
  }
  setGlobal("navigator", { mediaDevices: {
    async getUserMedia() {
      ++requests;
      if (permissionGate) await permissionGate;
      if (rejectPermission) throw new DOMException("Private browser detail", "NotAllowedError");
      const track = new Track();
      tracks.push(track);
      return { getTracks: () => [track], getAudioTracks: () => [track] };
    },
  } });
  setGlobal("AudioContext", class extends EventTarget {
    createMediaStreamSource() { return { connect() {}, disconnect() { ++disconnects; } }; }
    createAnalyser() { return { fftSize: 0, getFloatTimeDomainData(samples) { samples.fill(energy); } }; }
    async close() { ++closes; }
  });
  setGlobal("MediaRecorder", Recorder);
  setGlobal("requestAnimationFrame", callback => { callbacks.set(++frameId, callback); return frameId; });
  setGlobal("cancelAnimationFrame", id => callbacks.delete(id));
  setGlobal("performance", { now: () => now });
  const fakeReact = {
    useCallback(fn) { return fn; },
    useEffect() {},
    useState(initial) {
      const index = current++;
      if (!(index in hooks)) hooks[index] = typeof initial === "function" ? initial() : initial;
      return [hooks[index], value => { hooks[index] = value; }];
    },
    useRef(value) {
      const index = current++;
      return hooks[index] ??= { current: value };
    },
  };
  const recognitionTimers = new Map();
  let timerSerial = 0;
  const require = name => ({
    react: fakeReact,
    "./continuousPcmClip": pcmClips,
    "./continuousCaptureLifetime": { CONTINUOUS_CAPTURE_INTERRUPTED_TR, CONTINUOUS_PCM_PAUSED_TR, watchContinuousCapture },
    "./continuousVoiceSession": { createContinuousVoiceSessions: () => createContinuousVoiceSessions({
      schedule(run, ms) { assert.equal(ms, 45_000); recognitionTimers.set(++timerSerial, run); return timerSerial; },
      cancel: id => recognitionTimers.delete(id),
    }) },
    "./localOneWayRecordingSupport": { CONTINUOUS_RECORDING_MISMATCH_TR, CONTINUOUS_RECORDING_UNAVAILABLE_TR,
      localContinuousRecordingSupport, localRecordingMime },
    "./voiceMessagesTr": { microphoneErrorTr },
    "./audioSpectrum": { createSpectrumPublisher: () => () => {} },
    "../api/client": { transcribeLocalAudio(blob, signal) {
      assert.ok(blob.size);
      assert.equal(blob.type, expectedFormat);
      return new Promise(resolve => { pending = { signal, resolve, blob }; });
    } },
  })[name] ?? assert.fail("Unexpected hook dependency: " + name);
  try {
    const module = { exports: {} };
    new Function("require", "module", "exports", code)(require, module, module.exports);
    const startingPlate = reviewContourPlate("0; 0\n40; 0\n40; 30\n0; 30", "4").plate;
    const base = startContourRevision(startingPlate);
    let voiceReview = null;
    const render = () => {
      current = 0;
      return module.exports.useContinuousAuraVoice(text => {
        recognized.push(text);
        voiceReview = stageVoiceReview(voiceReview, text, "continuous");
      });
    };
    const runFrame = (time, rms) => {
      now = time;
      energy = rms;
      assert.equal(callbacks.size, 1);
      const [id, callback] = callbacks.entries().next().value;
      callbacks.delete(id);
      callback();
    };

    for (const support of [() => false, type => type === "audio/mp4", () => { throw Error("not available"); }]) {
      supported = support;
      await render().start();
      assert.equal(render().problem, CONTINUOUS_RECORDING_UNAVAILABLE_TR);
      assert.equal(requests, 0);
      assert.deepEqual(recorders, []);
    }
    supported = type => type.startsWith("audio/webm");
    rejectPermission = true;
    await render().start();
    assert.match(render().problem, /Mikrofon izni verilmedi/);
    assert.doesNotMatch(render().problem, /Private browser detail/);
    rejectPermission = false;

    await render().start();
    assert.equal(render().problem, null);
    assert.equal(render().active, true);
    assert.deepEqual(formats, ["audio/webm;codecs=opus"]);
    runFrame(1000, 0.1);
    now = 1300;
    recorders[0].ondataavailable({ data: new Blob([Uint8Array.of(1)]) });
    runFrame(1400, 0.1);
    runFrame(2050, 0);
    assert.equal(render().processing, true);
    assert.equal(pending.signal.aborted, false);
    tracks[0].readyState = "ended";
    throwOnStop = true; // Resource teardown must continue if the recorder has already failed.
    tracks[0].dispatchEvent(new Event("ended"));
    assert.deepEqual([render().active, render().processing, callbacks.size, stopCalls, releases, closes, disconnects],
      [false, false, 0, 1, 1, 1, 1]);
    assert.equal(render().problem, CONTINUOUS_CAPTURE_INTERRUPTED_TR);
    assert.ok(pending.signal.aborted);
    const staleCommand = "Seçili köşeyi X 53 Y 35 milimetreye taşı.";
    pending.resolve({ text: staleCommand });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(recognized, []);
    assert.equal(voiceReview, null);
    assert.deepEqual(base.current.points[2], [4000, 3000]);

    throwOnStop = false;
    await render().start();
    recorders[0].dispatchEvent(new Event("error"));
    tracks[0].dispatchEvent(new Event("ended"));
    assert.equal(render().active, true);
    assert.equal(render().problem, null);
    runFrame(3000, 0.1);
    now = 3300;
    recorders[1].ondataavailable({ data: new Blob([Uint8Array.of(2)]) });
    runFrame(3400, 0.1);
    runFrame(4050, 0);
    const freshCommand = "Seçili köşeyi X 54 Y 36 milimetreye taşı.";
    assert.equal(pending.signal.aborted, false);
    pending.resolve({ text: freshCommand });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(recognized, [freshCommand]);
    assert.deepEqual(voiceReview, { text: freshCommand, source: "continuous" });
    const contour = { base, source: voiceReview, index: 2 };
    const proposal = reviewContourSpeech(contour, contour, voiceReview.text);
    assert.ok(proposal);
    assert.deepEqual(proposal.review.plate.points[2], [5400, 3600]);
    assert.deepEqual(base.current.points[2], [4000, 3000]); // No auto-apply on recognition or preview.
    assert.equal(applyContourSpeech({ ...contour, index: 1 }, proposal), base);
    assert.deepEqual(applyContourSpeech(contour, proposal).current.points[2], [5400, 3600]);
    render().stop();
    assert.equal(render().problem, null); // Explicit stop is not a failure.
    assert.equal(requests, 3); // Device loss never asks for permission or starts another capture.

    await render().start();
    recorders[2].state = "inactive";
    recorders[2].dispatchEvent(new Event("stop"));
    assert.equal(render().active, false);
    assert.equal(render().problem, CONTINUOUS_CAPTURE_INTERRUPTED_TR);
    assert.equal(releases, 3);

    await render().start();
    recorders[3].dispatchEvent(new Event("error"));
    assert.equal(render().active, false);
    assert.equal(render().problem, CONTINUOUS_CAPTURE_INTERRUPTED_TR);
    assert.equal(releases, 4);

    initialTrackState = "ended";
    await render().start();
    assert.equal(render().active, false);
    assert.equal(render().problem, CONTINUOUS_CAPTURE_INTERRUPTED_TR);
    assert.equal(recorders[4].state, "inactive");
    assert.equal(releases, 5);

    initialTrackState = "live";
    reportedMime = "audio/mp4";
    await render().start();
    assert.equal(render().problem, CONTINUOUS_RECORDING_MISMATCH_TR);
    assert.equal(render().active, false);
    assert.equal(recorders[5].state, "inactive");
    assert.equal(releases, 6);
    assert.equal(callbacks.size, 0);

    reportedMime = "audio/webm";
    await render().start();
    assert.equal(render().problem, null);
    runFrame(5000, 0.1);
    now = 5300;
    recorders[6].ondataavailable({ data: new Blob([Uint8Array.of(3)], { type: "audio/webm;codecs=opus" }) });
    runFrame(5400, 0.1);
    runFrame(6050, 0);
    const old = pending;
    assert.equal(old.signal.aborted, false);
    recorders[6].ondataavailable({ data: new Blob([Uint8Array.of(4)], { type: "audio/ogg" }) });
    assert.equal(render().problem, CONTINUOUS_RECORDING_MISMATCH_TR);
    assert.equal(render().active, false);
    assert.equal(render().processing, false);
    assert.equal(old.signal.aborted, true);
    assert.equal(callbacks.size, 0);
    old.resolve({ text: "Bu eski sonuç kullanılmamalı." });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(recognized, [freshCommand]);
    assert.deepEqual(formats, Array(7).fill("audio/webm;codecs=opus"));

    // Canvas/DOM and live microphone remain absent; drive the actual PCM path
    // using fake tracks, AudioContext time and transferable synthetic samples.
    setGlobal("location", { href: "http://127.0.0.1:5173/?auraHud=1" });
    const NativeMock = globalThis.AudioContext;
    const nodes = [], contexts = [];
    let moduleGate, resumeGate, startState = "running", portCloses = 0, nodeDisconnects = 0;
    setGlobal("AudioContext", class extends NativeMock {
      state = startState;
      sampleRate = 16000;
      destination = {};
      constructor() { super(); contexts.push(this); }
      resume() { return resumeGate?.promise ?? Promise.resolve(); }
      changeState(state) { this.state = state; this.dispatchEvent(new Event("statechange")); }
      async close() { await super.close(); this.changeState("closed"); }
      get currentTime() { return now / 1000; }
      get audioWorklet() { return {
        addModule(path) {
          assert.equal(path, "http://127.0.0.1:5173/aura-pcm-worklet.js");
          return moduleGate?.promise ?? Promise.resolve();
        },
      }; }
    });
    setGlobal("AudioWorkletNode", class extends EventTarget {
      constructor(_context, name) {
        super();
        assert.equal(name, "aura-continuous-pcm");
        nodes.push(this);
      }
      port = { onmessage: null, close: () => { ++portCloses; } };
      connect() {}
      disconnect() { ++nodeDisconnects; }
    });
    expectedFormat = "audio/wav";
    supported = () => assert.fail("PCM path should not probe legacy codecs");
    await render().start();
    assert.equal(render().active, true);
    assert.equal(nodes.length, 1);
    const emitBlock = (node, at) => {
      now = at;
      node.port.onmessage({ data: {
        endFrame: at * 16,
        frames: new Float32Array(1600).fill(.25).buffer,
      } });
    };
    runFrame(7000, .1);
    for (let at = 7100; at <= 7400; at += 100) emitBlock(nodes[0], at);
    runFrame(7400, .1);
    for (let at = 7500; at <= 7800; at += 100) emitBlock(nodes[0], at);
    runFrame(8050, 0);
    const wave = pending;
    const wav = new DataView(await wave.blob.arrayBuffer());
    assert.equal(wav.getUint32(24, true), 16000);
    assert.equal(wav.getUint32(40, true), 25600);
    assert.equal(wav.getInt16(44, true), 8192);
    const requestCount = requests;
    nodes[0].dispatchEvent(new Event("processorerror"));
    assert.deepEqual([render().active, render().processing, requests, portCloses, nodeDisconnects],
      [false, false, requestCount, 1, 1]);
    assert.ok(wave.signal.aborted);
    wave.resolve({ text: "Bu eski ses hiçbir öneri oluşturmamalı." });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(recognized, [freshCommand]);
    assert.equal(render().problem, CONTINUOUS_CAPTURE_INTERRUPTED_TR);

    const setupTimers = new Map();
    let setupTimerId = 0;
    setGlobal("setTimeout", (callback, ms) => {
      assert.equal(ms, pcmClips.PCM_SETUP_LIMIT_MS);
      setupTimers.set(++setupTimerId, callback);
      return setupTimerId;
    });
    setGlobal("clearTimeout", id => setupTimers.delete(id));
    const expireSetup = () => {
      assert.equal(setupTimers.size, 1, "there is one deadline for the entire local graph");
      const [id, callback] = setupTimers.entries().next().value;
      setupTimers.delete(id);
      callback();
    };

    let finishSetup;
    moduleGate = { promise: new Promise(resolve => { finishSetup = resolve; }) };
    const requestsBeforeSetup = requests;
    const pendingStart = render().start();
    await Promise.resolve();
    assert.equal(requests, requestsBeforeSetup, "pending worklet module cannot open a microphone or hold a track");
    let startSettled = false;
    void pendingStart.then(() => { startSettled = true; });
    assert.equal(render().starting, true, "preparation is separate from active capture");
    assert.equal(render().active, false);
    assert.deepEqual([control(render(), true).disabled, control(render(), true).children],
      [false, "Dinleme hazırlığını iptal et"]);
    control(render(), true).onClick();
    assert.equal(render().starting, false);
    assert.deepEqual([control(render(), true).disabled, control(render(), true).children], [true, "Sürekli dinle"]);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(startSettled, true, "explicit stop must settle even while worklet load is unresolved");
    await pendingStart;
    assert.equal(setupTimers.size, 0, "explicit stop clears the setup deadline");
    finishSetup();
    await Promise.resolve();
    assert.equal(nodes.length, 1, "late worklet setup does not attach after stop");
    assert.equal(requests, requestsBeforeSetup, "late module resolution never requests permission");

    for (const blockedPhase of ["resume", "worklet"]) {
      let unblock;
      const gate = { promise: new Promise(resolve => { unblock = resolve; }) };
      startState = blockedPhase === "resume" ? "suspended" : "running";
      resumeGate = blockedPhase === "resume" ? gate : null;
      moduleGate = blockedPhase === "worklet" ? gate : null;
      const started = render().start();
      assert.equal(requests, requestsBeforeSetup);
      expireSetup();
      await started;
      assert.deepEqual([render().active, render().starting, render().problem, requests, setupTimers.size],
        [false, false, pcmClips.PCM_SETUP_TIMED_OUT_TR, requestsBeforeSetup, 0]);
      const old = contexts.at(-1);
      assert.equal(old.state, "closed");
      unblock();
      await Promise.resolve();
      assert.equal(requests, requestsBeforeSetup);
      assert.equal(nodes.length, 1);
    }

    moduleGate = null;
    startState = "suspended";
    let resolveResume;
    resumeGate = { promise: new Promise(resolve => { resolveResume = resolve; }) };
    const waitingForResume = render().start();
    assert.equal(requests, requestsBeforeSetup, "resume must not hold a microphone track");
    resolveResume(); // Some hosts resolve without actually establishing a running graph.
    await waitingForResume;
    assert.equal(render().active, false);
    assert.equal(render().problem, CONTINUOUS_PCM_PAUSED_TR);
    assert.equal(requests, requestsBeforeSetup);

    startState = "running";
    resumeGate = null;
    await render().start();
    assert.equal(nodes.length, 2);
    const currentContext = contexts.at(-1);
    contexts[0].changeState("interrupted");
    assert.equal(render().active, true, "old audio context cannot stop the replacement");
    // Model observations feed the production parser, grab consumer and draw
    // scheduler. This uses the same clock as the voice hook, no camera/device.
    let queuedDraw = null, handYaw = 0, handSelections = 0, framesClosed = 0, visibleScene = true;
    const motion = createSceneGestureMotion(change => {
      handYaw += change.yaw;
      if (change.selection) handSelections++;
    });
    const scene = createAstralFrameScheduler({
      request: callback => { queuedDraw = callback; return now; },
      cancel: () => { queuedDraw = null; },
      hidden: () => !visibleScene,
      staticFrame: () => !motion.pending(),
    }, time => motion.advance(time));
    const grab = createLiveSceneGrab(change => {
      if (motion.observe(change, now)) scene.invalidate();
    }, cursor => { if (!cursor?.grabbed) motion.reset(); });
    const observation = center => {
      const points = Array.from({ length: 21 }, () => [center, .5]);
      points[4] = [center - .015, .5];
      points[8] = [center + .015, .5];
      return { schema: "aura.offline-hand-observations.v1", hands: [{ confidence: .96, points }] };
    };
    let lateHand;
    const hand = createOfflineSceneHandSession({
      allowed: () => visibleScene,
      clock: () => now,
      detect: async frame => frame.result,
      publish: hands => grab.consume(hands),
    });
    assert.equal(hand.start(), true);
    const handSample = (at, center) => {
      now = at;
      return hand.submit({
        close: () => { framesClosed++; },
        result: center === undefined ? new Promise(resolve => { lateHand = resolve; }) : observation(center),
      }, at);
    };
    const drawHand = at => {
      now = at;
      const draw = queuedDraw;
      queuedDraw = null;
      assert.ok(draw);
      draw(at);
    };
    for (const at of [7900, 8000, 8100]) assert.equal(await handSample(at, .5), true);
    assert.equal(handSelections, 1);
    runFrame(8100, .1);
    for (let at = 8200; at <= 8500; at += 100) {
      emitBlock(nodes[1], at);
      assert.equal(await handSample(at, .5), true);
    }
    runFrame(8500, .1);
    for (let at = 8600; at <= 8900; at += 100) {
      emitBlock(nodes[1], at);
      assert.equal(await handSample(at, .5), true);
    }
    assert.equal(await handSample(9100, .5032), true);
    drawHand(9120);
    runFrame(9150, 0);
    assert.equal(render().processing, true);
    const interruptedRequest = pending;
    const yawBeforeSuspend = handYaw;
    voiceReview = null;
    const tracksBeforeSuspend = releases;
    currentContext.changeState("suspended");
    assert.deepEqual([render().active, render().processing, render().problem, releases, callbacks.size],
      [false, false, CONTINUOUS_PCM_PAUSED_TR, tracksBeforeSuspend + 1, 0]);
    assert.ok(interruptedRequest.signal.aborted);
    assert.equal(await handSample(9200, .54), true);
    drawHand(9220);
    assert.ok(handYaw > yawBeforeSuspend + .02, "only voice lost access; the held scene still responds");
    assert.equal(handSelections, 1, "voice suspension must not re-arm hand selection");
    interruptedRequest.resolve({ text: "Seçili köşeyi X 53 Y 36 milimetreye taşı." });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(recognized, [freshCommand]);
    assert.equal(voiceReview, null);
    currentContext.changeState("running");
    assert.equal(render().active, false, "an old graph resuming must not re-open audio");

    await render().start();
    assert.equal(nodes.length, 3);
    runFrame(10000, .1);
    for (let at = 10100; at <= 10400; at += 100) emitBlock(nodes[2], at);
    runFrame(10400, .1);
    for (let at = 10500; at <= 10800; at += 100) emitBlock(nodes[2], at);
    runFrame(11050, 0);
    const latestRequest = pending;
    for (const at of [11100, 11200, 11300]) assert.equal(await handSample(at, .5), true);
    assert.equal(handSelections, 2, "stale camera gap needs its own fresh pinch");
    const oldFrame = handSample(11400, undefined);
    const beforeClose = handYaw;
    const closedBefore = framesClosed;
    visibleScene = false;
    hand.stop();
    scene.dispose();
    lateHand(observation(.65));
    assert.equal(await oldFrame, false);
    assert.equal(framesClosed, closedBefore + 1);
    assert.equal(queuedDraw, null);
    assert.equal(handYaw, beforeClose);
    assert.equal(latestRequest.signal.aborted, false, "closing the old scene does not stop independent voice review");
    const latestCommand = "Seçili köşeyi X 55 Y 37 milimetreye taşı.";
    latestRequest.resolve({ text: latestCommand });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(recognized, [freshCommand, latestCommand]);
    assert.deepEqual(voiceReview, { text: latestCommand, source: "continuous" });
    const reopenedContour = { base, source: voiceReview, index: 2 };
    const dismissedScope = { ...reopenedContour, source: null };
    const reopenedProposal = reviewContourSpeech(reopenedContour, reopenedContour, voiceReview.text);
    assert.ok(reopenedProposal);
    assert.equal(applyContourSpeech(dismissedScope, reopenedProposal), base);
    assert.deepEqual(base.current.points[2], [4000, 3000]);
    assert.deepEqual(applyContourSpeech(reopenedContour, reopenedProposal).current.points[2], [5500, 3700]);
    assert.deepEqual(base.current.points[2], [4000, 3000]);
    // Continue on the same local WAV hook with a newly opened, independent lamp.
    // The correction is a draft handoff, not a capture-triggered scene mutation.
    voiceReview = null;
    const initialLamp = changeLamp(null, parseLampDesign("Bir mavi masa lambası tasarla"));
    runFrame(12000, .1);
    for (let at = 12100; at <= 12400; at += 100) emitBlock(nodes[2], at);
    runFrame(12400, .1);
    for (let at = 12500; at <= 12800; at += 100) emitBlock(nodes[2], at);
    runFrame(13050, 0);
    const rawLamp = "Gövde çubuğunun uzunluğunu 1,04 model birimi yap";
    const correctedLamp = "Gövde çubuğunun uzunluğunu 1,40 model birimi yap";
    assert.equal(pending.blob.type, "audio/wav");
    pending.resolve({ text: rawLamp });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(voiceReview, { text: rawLamp, source: "continuous" });
    assert.equal(initialLamp.current.bodyLength, undefined);
    const lampDraft = appendReviewedText("", { ...voiceReview, text: correctedLamp }.text);
    assert.equal(lampDraft, correctedLamp);
    assert.equal(initialLamp.current.bodyLength, undefined, "placing text in a draft cannot apply it");
    assert.equal(changeLamp(initialLamp, parseLampDesign(rawLamp)), initialLamp);

    const editedLamp = changeLamp(initialLamp, parseLampDesign(lampDraft));
    assert.deepEqual(editedLamp, changeLamp(initialLamp, parseLampDesign(correctedLamp)));
    const projectBytes = serializeLampProject(editedLamp.current);
    const file = new File([projectBytes], "aura-masa-lambasi.json", { type: "application/json" });
    const preview = await readLampProject(file);
    assert.equal(preview.kind, "ready");
    assert.equal(initialLamp.current.bodyLength, undefined, "project validation itself is only a preview");
    const competingLamp = changeLamp(initialLamp, parseLampDesign("Rengini kırmızı yap"));
    assert.notEqual(competingLamp, initialLamp);
    assert.equal(applyLampProject(competingLamp, initialLamp, preview.design), competingLamp);
    const reopenedLamp = applyLampProject(initialLamp, initialLamp, preview.design);
    assert.deepEqual(reopenedLamp.current, editedLamp.current);
    const undoLamp = changeLamp(reopenedLamp, parseLampDesign("Geri al"));
    assert.deepEqual(undoLamp.current, initialLamp.current);

    const typed = lamp => ({ design: lamp.current, modelId: "lamp-v1" });
    const cameraPath = prepareLampCameraPath(typed(reopenedLamp));
    assert.notDeepEqual(cameraPath.preview(0), cameraPath.preview(1500));
    const priorReader = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      for (const [lamp, expected] of [[reopenedLamp, 1.4], [undoLamp, 1.24]]) {
        const sceneBytes = await exportCreativeGlb(makeCreativeScene("lamp-v1", "Eski etiket", undefined, undefined, typed(lamp)));
        const { scene: readScene } = await new GLTFLoader().parseAsync(sceneBytes, "");
        const stems = [];
        readScene.traverse(node => { if (node.userData?.lampElementId === "lamba-govde-cubuk") stems.push(node); });
        assert.equal(stems.length, 1);
        readScene.updateMatrixWorld(true);
        assert.ok(Math.abs(new Box3().setFromObject(stems[0], true).getSize(new Vector3()).y - expected) < 1e-6);
      }
    } finally {
      if (priorReader === undefined) delete globalThis.FileReader;
      else globalThis.FileReader = priorReader;
    }
    // An explicit skip drops only the current recognition, not this live local capture.
    const skipControl = () => controlModule.exports.ContinuousRecognitionSkip({ voice: render() });
    assert.equal(skipControl(), null);
    const alreadyRecognized = [...recognized];
    const priorCapture = [requests, releases, portCloses, nodeDisconnects];
    runFrame(14000, .1);
    for (let at = 14100; at <= 14400; at += 100) emitBlock(nodes[2], at);
    runFrame(14400, .1);
    for (let at = 14500; at <= 14800; at += 100) emitBlock(nodes[2], at);
    runFrame(15050, 0);
    const skipped = pending;
    const skip = skipControl().props;
    assert.equal(skip.children, "Bu ses parçasını atla");
    assert.equal(skip.type, "button");
    skip.onClick();
    assert.equal(skipped.signal.aborted, true);
    assert.deepEqual([render().active, render().processing], [true, false]);
    assert.match(render().message, /Ses parçası atlandı/);
    assert.equal(skipControl(), null);
    assert.deepEqual([requests, releases, portCloses, nodeDisconnects], priorCapture);

    // Noise or speech already in progress cannot immediately replace the skipped clip.
    runFrame(15200, .1);
    runFrame(15800, .1);
    runFrame(16400, .1);
    runFrame(16600, 0);
    assert.equal(pending, skipped);
    runFrame(17050, 0);
    assert.match(render().message, /Yeni konuşma parçası bekleniyor/);

    runFrame(17500, .1);
    for (let at = 17600; at <= 17900; at += 100) emitBlock(nodes[2], at);
    runFrame(17900, .1);
    for (let at = 18000; at <= 18300; at += 100) emitBlock(nodes[2], at);
    runFrame(18550, 0);
    const following = pending;
    assert.notEqual(following, skipped);
    assert.notEqual(skipControl(), null);
    skip.onClick(); // A stale event cannot cancel a different part.
    assert.equal(following.signal.aborted, false);
    skipped.resolve({ text: "Atlanan eski parça yazılmamalı." });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(recognized, alreadyRecognized);
    assert.equal(render().processing, true);
    following.resolve({ text: "Yeni Türkçe parça." });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(recognized, [...alreadyRecognized, "Yeni Türkçe parça."]);
    assert.equal(render().processing, false);
    assert.equal(skipControl(), null);
    runFrame(19000, .1);
    for (let at = 19100; at <= 19400; at += 100) emitBlock(nodes[2], at);
    runFrame(19400, .1);
    for (let at = 19500; at <= 19800; at += 100) emitBlock(nodes[2], at);
    runFrame(20050, 0);
    const expired = pending;
    assert.notEqual(expired, following);
    assert.equal(recognitionTimers.size, 1);
    recognitionTimers.values().next().value();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(expired.signal.aborted, true);
    assert.equal(recognitionTimers.size, 0);
    assert.match(render().message, /Yerel ses tanıma zaman aşımına uğradı/);
    assert.deepEqual([render().active, render().processing, skipControl()], [true, false, null]);
    assert.deepEqual([requests, releases, portCloses, nodeDisconnects], priorCapture);
    expired.resolve({ text: "Zaman aşımından sonraki eski ses." });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(recognized, [...alreadyRecognized, "Yeni Türkçe parça."]);
    assert.equal(recorders.length, 7); // No old or browser recording path for worklet sessions.
    render().stop();
    assert.deepEqual([portCloses, nodeDisconnects, setupTimers.size], [3, 3, 0]);

    // While the browser permission prompt is pending, the real button cancels
    // this local session. It cannot revoke/dismiss the browser prompt itself.
    let grant;
    permissionGate = new Promise(resolve => { grant = resolve; });
    const requestedBeforeGrant = requests;
    const tracksBeforeGrant = releases;
    const permissionStart = render().start();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual([requests, render().active, render().starting], [requestedBeforeGrant + 1, false, true]);
    control(render()).onClick();
    assert.deepEqual([render().active, render().starting], [false, false]);
    grant();
    await permissionStart;
    permissionGate = undefined;
    assert.equal(releases, tracksBeforeGrant + 1, "late permission stops every granted track");
    assert.equal(nodes.length, 3, "late permission cannot wire another worklet");
    assert.equal(callbacks.size, 0);
    assert.equal(render().problem, null);
  } finally {
    for (const [key, descriptor] of globals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});

test("app and native HUD expose voice interruption even after active listening is off", () => {
  for (const [file, binding] of [["App.tsx", "continuousVoice"], ["HudOverlay.tsx", "wake"]]) {
    const source = read("../src/" + file);
    assert.ok(source.includes(binding + ".problem && <"));
    assert.ok(source.includes('role="status">{' + binding + '.problem}'));
  }
  assert.match(read("../src/HudOverlay.tsx"), /<ContinuousListenControl voice=\{wake\} idleLabel="“Hey AURA” dinlemesini aç"/);
  assert.match(read("../src/App.tsx"), /<ContinuousRecognitionSkip className="astral-pill" voice=\{continuousVoice\}/);
  assert.match(read("../src/App.tsx"), /continuousMicBusy = continuousVoice.active \|\| continuousVoice.starting/);
  assert.match(read("../src/App.tsx"), /useContinuousAuraVoice\(\(directive\) => stageTranscript\(directive, "continuous"\)\)/);
  assert.match(read("../src/App.tsx"), /contourVoiceSource=\{voiceReview\}/);
  assert.match(read("../src/components/LocalContourPlate.tsx"), /studioVisible && voiceSource && revision\.current && <ContourSpeechReview/);
});
