import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { createContinuousVoiceSessions } from "../src/voice/continuousVoiceSession.ts";
import { microphoneErrorTr } from "../src/voice/voiceMessagesTr.ts";
import { CONTINUOUS_CAPTURE_INTERRUPTED_TR, watchContinuousCapture } from "../src/voice/continuousCaptureLifetime.ts";

const read = file => readFileSync(new URL(file, import.meta.url), "utf8");

test("actual continuous voice hook releases the microphone on unexpected stop and ignores old capture events", async () => {
  const { outputText: code } = ts.transpileModule(
    read("../src/voice/useContinuousAuraVoice.ts").replace("import.meta.env.VITE_AURA_VAD_THRESHOLD", "undefined"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  );
  const globals = new Map(["AudioContext", "MediaRecorder", "navigator", "requestAnimationFrame", "cancelAnimationFrame", "performance"]
    .map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const setGlobal = (key, value) => Object.defineProperty(globalThis, key, { configurable: true, value });
  let current = 0, requests = 0, pending, stopCalls = 0, closes = 0, disconnects = 0, releases = 0;
  let frameId = 0, now = 0, energy = 0, rejectPermission = false, initialTrackState = "live", throwOnStop = false;
  const hooks = [], recorders = [], tracks = [], callbacks = new Map(), recognized = [];
  class Track extends EventTarget {
    readyState = initialTrackState;
    stop() { this.readyState = "ended"; ++releases; }
  }
  class Recorder extends EventTarget {
    state = "inactive";
    mimeType = "audio/webm";
    constructor() { super(); recorders.push(this); }
    static isTypeSupported(type) { return type.startsWith("audio/webm"); }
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
      if (rejectPermission) throw new DOMException("Private browser detail", "NotAllowedError");
      const track = new Track();
      tracks.push(track);
      return { getTracks: () => [track], getAudioTracks: () => [track] };
    },
  } });
  setGlobal("AudioContext", class {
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
  const require = name => ({
    react: fakeReact,
    "./continuousCaptureLifetime": { CONTINUOUS_CAPTURE_INTERRUPTED_TR, watchContinuousCapture },
    "./continuousVoiceSession": { createContinuousVoiceSessions },
    "./voiceMessagesTr": { microphoneErrorTr },
    "./audioSpectrum": { createSpectrumPublisher: () => () => {} },
    "../api/client": { transcribeLocalAudio(blob, signal) {
      assert.ok(blob.size);
      return new Promise(resolve => { pending = { signal, resolve }; });
    } },
  })[name] ?? assert.fail("Unexpected hook dependency: " + name);
  try {
    const module = { exports: {} };
    new Function("require", "module", "exports", code)(require, module, module.exports);
    const render = () => { current = 0; return module.exports.useContinuousAuraVoice(text => recognized.push(text)); };
    const runFrame = (time, rms) => {
      now = time;
      energy = rms;
      assert.equal(callbacks.size, 1);
      const [id, callback] = callbacks.entries().next().value;
      callbacks.delete(id);
      callback();
    };

    rejectPermission = true;
    await render().start();
    assert.match(render().problem, /Mikrofon izni verilmedi/);
    assert.doesNotMatch(render().problem, /Private browser detail/);
    rejectPermission = false;

    await render().start();
    assert.equal(render().problem, null);
    assert.equal(render().active, true);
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
    pending.resolve({ text: "Aura ışığı göster." });
    await Promise.resolve();
    await Promise.resolve();
    assert.deepEqual(recognized, []);

    throwOnStop = false;
    await render().start();
    recorders[0].dispatchEvent(new Event("error"));
    tracks[0].dispatchEvent(new Event("ended"));
    assert.equal(render().active, true);
    assert.equal(render().problem, null);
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
  assert.match(read("../src/HudOverlay.tsx"), /“Hey AURA” dinlemesini aç/);
});
