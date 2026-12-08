import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createSceneInputOwnership, createSceneHandInputFence } from "../src/spatial/sceneInputOwnership.ts";
import { createLiveSceneGrab } from "../src/spatial/liveSceneHand.ts";
import { createOneWayCaptureGate } from "../src/voice/oneWayCaptureGate.ts";
import { localRecordingMime } from "../src/voice/localOneWayRecordingSupport.ts";
import { createSceneGestureMotion } from "../src/spatial/sceneGestureMotion.ts";
import { createHologramDrawSample } from "../src/components/hologramDrawSample.ts";
import { createSpeechRequestTracker } from "../src/voice/speechRequestTracker.ts";

test("release and mute discard only their own stale payloads in the same candidate", () => {
  const prior = "00000000-0000-4000-8000-000000000001";
  const next = "00000000-0000-4000-8000-000000000002";
  const speech = createSpeechRequestTracker();
  const draws = createHologramDrawSample(0, () => 0);
  let rotations = 0;
  const motion = createSceneGestureMotion(() => { rotations++; }, () => draws.discardHand());
  const rotate = { yaw: 0.13, pitch: 0, selection: null, lost: false };

  assert.equal(speech.add(prior, 10), true);
  motion.observe(rotate, 20); draws.acceptHand(20);
  speech.clear();
  motion.reset();
  motion.advance(30); draws.drawHand(30);
  assert.equal(rotations, 0);

  assert.equal(speech.add(next, 40), true);
  motion.observe(rotate, 45); draws.acceptHand(45);
  assert.equal(speech.consume(prior, 46), false);
  assert.equal(speech.consume(undefined, 47), false);
  motion.advance(65); draws.drawHand(65);
  assert.ok(rotations > 0);
  motion.reset(); // Later camera/gesture cleanup cannot clear an unrelated speech request.
  assert.equal(speech.consume(next, 66), true);
  assert.equal(speech.consume(next, 67), false);
  assert.deepEqual(draws.finish(10_000).gestureToDraw, { count: 1, p95Ms: 20 });
});

test("stale hand results and unreviewed microphone formats fail independently on the combined candidate", async () => {
  const pointer = createSceneInputOwnership(), selected = [];
  const grab = createLiveSceneGrab(move => selected.push(move));
  const fence = createSceneHandInputFence(pointer.handEpoch, grab.reset);
  function fresh(x) {
    fence.recordCapture(fence.sync());
    if (fence.mayDeliver()) grab.consume([{ confidence: .98, thumb: { x, y: .5 }, index: { x: x + .02, y: .5 } }]);
  }
  for (let i = 0; i < 3; i++) fresh(.3);
  assert.equal(selected.length, 1);
  fence.recordCapture(fence.sync());
  const displaced = Promise.resolve().then(() => fence.mayDeliver());
  const mouse = { pointerId: 7, clientX: 5, clientY: 5, button: 0, isPrimary: true };
  const voice = createOneWayCaptureGate();
  const first = voice.begin(), recorder = {};
  assert.equal(first.attach(recorder), true);
  assert.equal(pointer.begin(mouse, () => {}), true);
  assert.equal(first.takeStop(recorder), false);
  assert.equal(first.requestStop(recorder), true);
  assert.equal(first.takeStop(recorder), true);
  assert.equal(localRecordingMime("audio/mp4", "audio/ogg", []), null);
  first.finish();
  assert.deepEqual(pointer.end({ ...mouse, clientX: 30 }, true), { pick: false });
  assert.equal(await displaced, false);
  for (let i = 0; i < 3; i++) fresh(.55);
  assert.equal(selected.length, 2);
  assert.equal(selected.at(-1).yaw, 0);
  const second = voice.begin(), newRecorder = {};
  assert.equal(second.attach(newRecorder), true);
  assert.equal(first.requestStop(recorder), false);
  assert.equal(second.requestStop(newRecorder), true);
  fresh(.6);
  assert.ok(selected.at(-1).yaw > 0);
  assert.equal(second.takeStop(newRecorder), true);
  assert.equal(localRecordingMime("audio/mp4", "", [new Blob([], { type: "audio/mp4" })]), "audio/mp4");
  assert.equal(second.takeStop(newRecorder), false);
});

test("production local camera and 3D views offer explicit device controls without requesting media on render", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  const windowBefore = Object.getOwnPropertyDescriptor(globalThis, "window");
  const navBefore = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const recorderBefore = Object.getOwnPropertyDescriptor(globalThis, "MediaRecorder");
  try {
    const localWindow = { isSecureContext: true, location: new URL("http://127.0.0.1:5178"),
      matchMedia: () => ({ matches: true }) };
    localWindow.top = localWindow;
    Object.defineProperty(globalThis, "window", { value: localWindow, configurable: true });
    Object.defineProperty(globalThis, "navigator", { value: { mediaDevices: {
      getUserMedia: () => assert.fail("Render must not request a real device"),
    } }, configurable: true });
    Object.defineProperty(globalThis, "MediaRecorder", { configurable: true, value: class { static isTypeSupported() { return false; } } });
    const { default: App } = await server.ssrLoadModule("/src/App.tsx");
    const { default: Panel } = await server.ssrLoadModule("/src/components/DynamicHologram3D.tsx");
    const { default: Camera } = await server.ssrLoadModule("/src/components/SceneCameraPreview.tsx");
    const main = renderToStaticMarkup(createElement("main", null,
      createElement(Panel, { active: true, target: "Mavi ev", modelId: "house-v1" }),
      createElement(Camera, { handInputEpoch: { current: () => null }, onGesture: () => assert.fail("No gesture on render") }),
      createElement(App)));
    assert.match(main, /10 saniye ölç/);
    assert.match(main, /Kamera kapalı/);
    assert.doesNotMatch(main, />Mikrofon<\/button>/, "Closed composer must not surface a recording button");
    assert.match(main, /Ses tarayıcı hizmetine gönderilmez; metin yazabilirsin/);
    assert.match(main, /AURA sohbet mesajı/);
    assert.match(main, /Yerel kamerayı aç/);
    assert.doesNotMatch(main, /El kontrolünü başlat|Kamera izni bekleniyor/);
    const voice = readFileSync(new URL("../src/voice/useFullDuplexAura.ts", import.meta.url), "utf8");
    assert.match(voice, /Ses için yerel olay akışına bağlanılamadı/);
    assert.match(voice, /Ses oturumu kapandı\. Mikrofon bırakıldı\./);
    assert.doesNotMatch(voice, /MIC STREAM BACKPRESSURE|PCM STREAM ERROR|feature\/frontend-full-duplex-wiring/);
  } finally {
    if (windowBefore) Object.defineProperty(globalThis, "window", windowBefore); else delete globalThis.window;
    if (navBefore) Object.defineProperty(globalThis, "navigator", navBefore); else delete globalThis.navigator;
    if (recorderBefore) Object.defineProperty(globalThis, "MediaRecorder", recorderBefore); else delete globalThis.MediaRecorder;
    await server.close();
  }
});
