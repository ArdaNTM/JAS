import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LOCAL_ONE_WAY_RECORDING_UNAVAILABLE, localOneWayRecordingSupport, localRecordingMime } from "../src/voice/localOneWayRecordingSupport.ts";

test("local capability must be complete, and a browser recognizer is never consulted", () => {
  function unsupported() { assert.fail("browser speech recognizer consulted"); }
  const mediaDevices = { getUserMedia() { assert.fail("a capability check must not request microphone access"); } };
  class Recorder { static isTypeSupported() { return true; } }
  assert.equal(localOneWayRecordingSupport({ get SpeechRecognition() { return unsupported(); } }), null);
  assert.equal(localOneWayRecordingSupport({ navigator: { mediaDevices }, get webkitSpeechRecognition() { return unsupported(); } }), null);
  assert.equal(localOneWayRecordingSupport({ navigator: { mediaDevices }, MediaRecorder: class NoCodecs {} }), null);
  assert.equal(localOneWayRecordingSupport({ MediaRecorder: Recorder }), null);
  assert.deepEqual(localOneWayRecordingSupport({ navigator: { mediaDevices }, MediaRecorder: Recorder }), { mediaDevices, Recorder, mimeType: "audio/webm;codecs=opus" });
});

test("preflight selects a known container without prompting and rejects mismatched capture metadata", () => {
  const mediaDevices = { getUserMedia() { assert.fail("preflight must not ask for permission"); } };
  const probed = [];
  class MP4Recorder {
    constructor() { assert.fail("preflight must not construct a recorder"); }
    static isTypeSupported(type) { probed.push(type); return type === "audio/mp4"; }
  }
  const scope = MediaRecorder => ({ navigator: { mediaDevices }, MediaRecorder });
  assert.equal(localOneWayRecordingSupport(scope(MP4Recorder)).mimeType, "audio/mp4");
  assert.deepEqual(probed, ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/ogg", "audio/mp4"]);
  assert.equal(localOneWayRecordingSupport(scope(class Video { static isTypeSupported(type) { return type.startsWith("video/"); } })), null);
  assert.equal(localOneWayRecordingSupport(scope(class Broken { static isTypeSupported() { throw Error("unavailable"); } })), null);
  assert.equal(localRecordingMime("audio/webm;codecs=opus", "audio/webm", [new Blob([], { type: "audio/webm" })]), "audio/webm");
  assert.equal(localRecordingMime("audio/mp4", "", [new Blob([], { type: "audio/mp4;codecs=mp4a.40.2" })]), "audio/mp4");
  assert.equal(localRecordingMime("audio/mp4", "audio/ogg", []), null);
  assert.equal(localRecordingMime("audio/mp4", "audio/mp4", [new Blob([], { type: "video/mp4" })]), null);
  assert.equal(localRecordingMime("video/mp4", "", []), null);
});

test("production Turkish UI blocks unsupported microphone with typed input left available", async () => {
  const [{ createElement, useRef }, { renderToStaticMarkup }, { createServer }] = await Promise.all([
    import("react"), import("react-dom/server"), import("vite"),
  ]);
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  const globals = new Map(["window", "navigator", "MediaRecorder", "SpeechRecognition", "webkitSpeechRecognition", "fetch"]
    .map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const forbidden = () => assert.fail("unsupported local recording must not probe browser speech or issue a request");
  try {
    globalThis.window = { matchMedia: () => ({ matches: true }) };
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { mediaDevices: { getUserMedia: forbidden } } });
    globalThis.MediaRecorder = class Unsupported { static isTypeSupported() { return false; } };
    for (const key of ["SpeechRecognition", "webkitSpeechRecognition"]) {
      Object.defineProperty(globalThis, key, { configurable: true, get: forbidden });
      Object.defineProperty(globalThis.window, key, { configurable: true, get: forbidden });
    }
    globalThis.fetch = forbidden;
    const { default: App } = await vite.ssrLoadModule("/src/App.tsx");
    const { useAuraVoice } = await vite.ssrLoadModule("/src/voice/useAuraVoice.ts");
    const { default: RecordControl } = await vite.ssrLoadModule("/src/components/OneWayRecordControl.tsx");
    function UnsupportedComposerControl() {
      const voice = useAuraVoice(forbidden);
      return createElement(RecordControl, {
        voice, blocked: false, idleLabel: "Mikrofon", stopLabel: "Durdur",
      });
    }
    function AttemptStart() {
      const once = useRef(false), voice = useAuraVoice(forbidden);
      if (!once.current) { once.current = true; voice.start(); }
      return createElement("p", null, voice.message);
    }
    const html = renderToStaticMarkup(createElement(App));
    assert.doesNotMatch(html, />Mikrofon<\/button>/, "Closed composer must not surface a recording button");
    assert.match(renderToStaticMarkup(createElement(UnsupportedComposerControl)), /disabled="">Mikrofon<\/button>/);
    assert.ok(html.includes(LOCAL_ONE_WAY_RECORDING_UNAVAILABLE));
    assert.match(html, /AURA sohbet mesajı/);
    assert.ok(renderToStaticMarkup(createElement(AttemptStart)).includes(LOCAL_ONE_WAY_RECORDING_UNAVAILABLE));
    const nativeHud = readFileSync(new URL("../src/HudOverlay.tsx", import.meta.url), "utf8");
    assert.match(nativeHud, /<OneWayRecordControl voice=\{voice\} idleLabel="Bas konuş" stopLabel="Kaydı durdur"/);
    assert.match(nativeHud, /voice.message && <small role=\{voice.state === "error" \? "alert" : "status"\}>\{voice.message\}/);
    const hook = readFileSync(new URL("../src/voice/useAuraVoice.ts", import.meta.url), "utf8");
    assert.doesNotMatch(hook, /SpeechRecognition|startBrowserFallback|new support\.Recorder\(stream\)/);
    assert.match(hook, /new support\.Recorder\(stream, \{ mimeType: support\.mimeType \}\)/);
    assert.match(hook, /localRecordingMime\(support\.mimeType, recorder\.mimeType, chunksRef\.current\)/);
    assert.match(hook, /if \(!submitted \|\| !blob\?\.size\)[\s\S]*?return;[\s\S]*?transcribeLocalAudio\(blob/);
  } finally {
    for (const [key, descriptor] of globals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
    await vite.close();
  }
});
