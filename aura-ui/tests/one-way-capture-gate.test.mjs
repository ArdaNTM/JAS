import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createOneWayCaptureGate } from "../src/voice/oneWayCaptureGate.ts";

test("pending startup is single-owner; permission arriving after revoke cannot replace the restarted recording", () => {
  const gate = createOneWayCaptureGate();
  const old = gate.begin();
  assert.equal(gate.begin(), null);
  gate.invalidate();
  const current = gate.begin(), recorder = {};
  assert.equal(old.current(), false);
  assert.equal(old.attach({}), false);
  old.finish();
  assert.equal(current.attach(recorder), true);
  assert.equal(current.current(), true);
  assert.equal(gate.begin(), null);
});

test("only explicit stop of this exact recorder hands off once, not an unexpected native stop or a stale recorder", () => {
  const gate = createOneWayCaptureGate();
  const first = gate.begin(), a = {}, b = {};
  assert.equal(first.attach(a), true);
  assert.equal(first.takeStop(a), false);
  assert.equal(first.requestStop(b), false);
  assert.equal(first.requestStop(a), true);
  assert.equal(first.requestStop(a), false);
  assert.equal(first.takeStop(b), false);
  assert.equal(first.takeStop(a), true);
  assert.equal(first.takeStop(a), false);
  assert.equal(gate.begin(), null); // Keep capture ownership while its recognition is pending.
  first.finish();
  const second = gate.begin();
  assert.equal(second.attach(b), true);
  assert.equal(first.takeStop(a), false);
  assert.equal(second.takeStop(b), false);
});

test("the production one-way capture defers existing local Turkish recognition until exact explicit stop", async () => {
  const hook = readFileSync(new URL("../src/voice/useAuraVoice.ts", import.meta.url), "utf8");
  assert.match(hook, /const capture = localCapture.begin\(\);\s*if \(!capture\) return;/);
  assert.match(hook, /support.mediaDevices.getUserMedia\(\{ audio: true \}\).then\(\(stream\) => \{\s*if \(!capture.current\(\)\) \{\s*stream.getTracks\(\).forEach\(track => track.stop\(\)\)/);
  assert.match(hook, /activeCapture.current\?\.requestStop\(recorderRef.current\)/);
  assert.match(hook, /const submitted = capture.takeStop\(recorder\);[\s\S]*?const format = localRecordingMime\(support\.mimeType, recorder\.mimeType, chunksRef\.current\);[\s\S]*?if \(!submitted \|\| !blob\?\.size\) \{[\s\S]*?return;[\s\S]*?transcribeLocalAudio\(blob, attempt.signal\)/);
  assert.match(hook, /if \(!attempt.current\(\) \|\| !capture.current\(\)\) return;\s*const transcript = readLocalVoiceTurn\(result.text\)/);
  const { createServer } = await import("vite");
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  const network = globalThis.fetch;
  try {
    const { transcribeLocalAudio } = await vite.ssrLoadModule("/src/api/client.ts");
    const requests = [];
    globalThis.fetch = async (url, init) => {
      requests.push([url, JSON.parse(init.body), init.signal]);
      return Response.json({ text: "Çığ düştü, 42.", language: "tr" });
    };
    const gate = createOneWayCaptureGate();
    const capture = gate.begin(), recorder = {}, controller = new AbortController();
    capture.attach(recorder);
    const finalize = () => capture.takeStop(recorder)
      ? transcribeLocalAudio(new Blob(["ses"], { type: "audio/webm" }), controller.signal) : null;
    assert.equal(finalize(), null);
    assert.deepEqual(requests, []);
    capture.requestStop(recorder);
    assert.deepEqual(await finalize(), { text: "Çığ düştü, 42.", language: "tr" });
    assert.equal(finalize(), null);
    assert.equal(requests.length, 1);
    assert.match(requests[0][0], /\/api\/speech\/transcribe$/u);
    assert.equal(requests[0][1].language, "tr");
    assert.equal(requests[0][2], controller.signal);
  } finally { globalThis.fetch = network; await vite.close(); }
});
