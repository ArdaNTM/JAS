import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LOCAL_ONE_WAY_RECORDING_UNAVAILABLE, localOneWayRecordingSupport } from "../src/voice/localOneWayRecordingSupport.ts";

test("local capability must be complete, and a browser recognizer is never consulted", () => {
  function unsupported() { assert.fail("browser speech recognizer consulted"); }
  const mediaDevices = { getUserMedia() { assert.fail("a capability check must not request microphone access"); } };
  class Recorder { static isTypeSupported() { return true; } }
  assert.equal(localOneWayRecordingSupport({ get SpeechRecognition() { return unsupported(); } }), null);
  assert.equal(localOneWayRecordingSupport({ navigator: { mediaDevices }, get webkitSpeechRecognition() { return unsupported(); } }), null);
  assert.equal(localOneWayRecordingSupport({ navigator: { mediaDevices }, MediaRecorder: class NoCodecs {} }), null);
  assert.equal(localOneWayRecordingSupport({ MediaRecorder: Recorder }), null);
  assert.deepEqual(localOneWayRecordingSupport({ navigator: { mediaDevices }, MediaRecorder: Recorder }), { mediaDevices, Recorder });
});

test("production Turkish UI blocks unsupported microphone with typed input left available", async () => {
  const [{ createElement, useRef }, { renderToStaticMarkup }, { createServer }] = await Promise.all([
    import("react"), import("react-dom/server"), import("vite"),
  ]);
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  const globals = new Map(["window", "MediaRecorder", "SpeechRecognition", "webkitSpeechRecognition", "fetch"]
    .map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const forbidden = () => assert.fail("unsupported local recording must not probe browser speech or issue a request");
  try {
    globalThis.window = { matchMedia: () => ({ matches: true }) };
    delete globalThis.MediaRecorder;
    for (const key of ["SpeechRecognition", "webkitSpeechRecognition"]) {
      Object.defineProperty(globalThis, key, { configurable: true, get: forbidden });
      Object.defineProperty(globalThis.window, key, { configurable: true, get: forbidden });
    }
    globalThis.fetch = forbidden;
    const { default: App } = await vite.ssrLoadModule("/src/App.tsx");
    const { useAuraVoice } = await vite.ssrLoadModule("/src/voice/useAuraVoice.ts");
    function AttemptStart() {
      const once = useRef(false), voice = useAuraVoice(forbidden);
      if (!once.current) { once.current = true; voice.start(); }
      return createElement("p", null, voice.message);
    }
    const html = renderToStaticMarkup(createElement(App));
    assert.match(html, /disabled="">Mikrofon<\/button>/);
    assert.ok(html.includes(LOCAL_ONE_WAY_RECORDING_UNAVAILABLE));
    assert.match(html, /AURA sohbet mesajı/);
    assert.ok(renderToStaticMarkup(createElement(AttemptStart)).includes(LOCAL_ONE_WAY_RECORDING_UNAVAILABLE));
    const nativeHud = readFileSync(new URL("../src/HudOverlay.tsx", import.meta.url), "utf8");
    assert.match(nativeHud, /disabled=\{!voice.available\}[^\n]*voice\.start\(\)/);
    assert.match(nativeHud, /!voice.available && <small role="status">\{voice.message\}/);
    const hook = readFileSync(new URL("../src/voice/useAuraVoice.ts", import.meta.url), "utf8");
    assert.doesNotMatch(hook, /SpeechRecognition|startBrowserFallback/);
  } finally {
    for (const [key, descriptor] of globals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
    await vite.close();
  }
});
