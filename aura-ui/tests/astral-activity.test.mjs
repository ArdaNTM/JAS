import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { astralActivity } from "../src/spatial/astralActivity.ts";

const view = (overrides = {}) => astralActivity({
  session: "idle", task: "idle", discoveryRunning: false, sceneVisible: false, operationError: false, ...overrides,
}).mode;

test("task states are distinct; discovery needs active execution and not a stale label", () => {
  assert.equal(view(), "standby");
  assert.equal(view({ discoveryRunning: true }), "standby");
  assert.equal(view({ task: "thinking", session: "processing" }), "planning");
  assert.equal(view({ task: "executing" }), "task");
  assert.equal(view({ task: "executing", discoveryRunning: true }), "discovery");
});
test("visible scene is a context, not activity; voice and safety states take precedence", () => {
  assert.equal(view({ sceneVisible: true }), "engineering");
  assert.equal(view({ sceneVisible: true, session: "responding" }), "answering");
  assert.equal(view({ sceneVisible: true, session: "speaking" }), "speaking");
  assert.equal(view({ sceneVisible: true, session: "listening" }), "listening");
  assert.equal(view({ sceneVisible: true, session: "error" }), "error");
  assert.equal(view({ operationError: true, session: "idle" }), "error");
  assert.equal(view({ operationError: true, session: "awaiting_approval" }), "review");
});
test("HUD renders status in shared header, including the 3D view", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /sceneVisible: mainView === "hud" && Boolean\(hologramTarget\)/);
  assert.match(app, /<header className="astral-top">[\s\S]*?data-mode=\{activity.mode\} role="status" aria-live=\{crestOwnsNotice \? "off" : "polite"\}>\s*\{activity.label\}[\s\S]*?<\/header>/);
  assert.match(app, /!hasCrest && voiceOutput && <span[^>]*data-astral-voice-output=\{voiceOutput.mode\}/);
});


test("a confirmed wake standby is not called active speech, and never overrides safety or work", () => {
  const waiting = { session: "listening", waitingForWake: true };
  assert.equal(view(waiting), "wake");
  assert.equal(view({ ...waiting, waitingForWake: false }), "listening");
  assert.equal(view({ ...waiting, task: "executing" }), "task");
  assert.equal(view({ ...waiting, operationError: true }), "error");
  assert.equal(view({ ...waiting, session: "awaiting_approval" }), "review");
  assert.equal(view({ ...waiting, session: "idle" }), "standby");
});

test("the header renders one release control only while capture is active or starting", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const stop = readFileSync(new URL("../src/components/AstralCaptureStop.tsx", import.meta.url), "utf8");
  assert.match(app, /capture && <AstralCaptureStop active=\{capture.active\} status=\{capture.status\} label=\{capture.label\}[\s\S]*?source.id === "duplex"\) void fullDuplex.stop\(\)/);
  assert.match(app, /\{!drawer && captureStop\}[\s\S]*captureStop=\{drawer \? captureStop : null\}/);
  assert.equal((stop.match(/<button\b/g) ?? []).length, 1);
  assert.match(stop, /astral-capture-reservation" aria-hidden="true"/);
  assert.match(stop, /observer\?\.observe\(element\)[\s\S]*observer\?\.disconnect\(\)/);
  assert.doesNotMatch(stop, /getUserMedia|\.start\(/);
});

test("the header repeats the exact final ASR label only in its appropriate phase", () => {
  const recognition = { session:"listening", recognizingVoice:true };
  assert.equal(view(recognition), "recognizing");
  assert.equal(view({...recognition,waitingForWake:true}), "recognizing");
  assert.equal(view({...recognition,task:"thinking"}), "planning");
  assert.equal(view({...recognition,session:"awaiting_approval"}), "review");
  assert.equal(view({...recognition,session:"speaking"}), "speaking");
  assert.equal(view({...recognition,session:"processing"}), "answering");
});
