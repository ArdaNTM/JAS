import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSceneHandOutcomeWindow } from "../src/spatial/sceneHandOutcomeWindow.ts";
import { createSingleTranscriptWindow, measureSingleTranscript } from "../src/voice/singleTranscriptTiming.ts";
import { observeConversationReply } from "../src/voice/conversationReplyTiming.ts";

test("camera and opt-in voice comparison coexist without sharing lifecycle or payloads", () => {
  const gestures = createSceneHandOutcomeWindow(), voice = createSingleTranscriptWindow();
  gestures.observe("holding");
  const notOptedIn = voice.token();
  voice.setEnabled(true);
  voice.observe(notOptedIn, measureSingleTranscript(0, 100, 200));
  const canceledByReset = voice.token();
  voice.reset();
  voice.observe(canceledByReset, measureSingleTranscript(0, 100, 200));
  assert.equal(voice.snapshot().metrics, null);
  gestures.breakContinuity("gap");
  gestures.observe("searching");
  voice.observe(voice.token(), measureSingleTranscript(0, 100, 450));
  assert.deepEqual(gestures.snapshot(), { frames: 2, usable: 1, active: 1, movement: 0, interrupted: 0 });
  assert.equal(voice.snapshot().metrics.totalMedianMs, 450);
  voice.setEnabled(false);
  assert.equal(gestures.snapshot().frames, 2);
});

test("HUD exposes both physical entry points but measurements remain independent and opt-in", () => {
  const source = file => readFileSync(new URL(file, import.meta.url), "utf8");
  assert.match(source("../src/App.tsx"), /DynamicHologram3D[\s\S]+enableTimingSummary/);
  assert.match(source("../src/components/DynamicHologram3D.tsx"), /showCameraControls &&[\s\S]*?<SceneCameraPreview/);
  const camera = source("../src/components/SceneCameraPreview.tsx");
  assert.match(camera, /El kontrolünü başlat/);
  assert.match(camera, /waitForFreshSceneFrame\(video, remaining/);
  assert.doesNotMatch(camera, /enableTimingSummary/);
});

test("joint Windows candidate separates camera continuity from the full Turkish reply path", () => {
  const gestures = createSceneHandOutcomeWindow();
  let elapsed = 0;
  let timing = null;
  const reply = observeConversationReply(0, () => elapsed, data => { timing = data; });
  gestures.observe("holding");
  gestures.breakContinuity("gap");
  gestures.breakContinuity("timeout"); // The same hold cannot be interrupted twice.
  elapsed = 220;
  reply.delta("Merhaba");
  assert.deepEqual(timing, { firstTextMs: 220, completedTextMs: null, firstSpeechDispatchMs: null, firstSpeechResponseMs: null });
  gestures.observe("holding");
  gestures.observe("searching"); // Accepted frame: no suitable hand, not a continuity reset.
  elapsed = 610;
  reply.completeText();
  elapsed = 650;
  reply.dispatch();
  elapsed = 900;
  reply.confirmSpeech();
  assert.deepEqual(timing, { firstTextMs: 220, completedTextMs: 610, firstSpeechDispatchMs: 650, firstSpeechResponseMs: 900 });
  assert.equal(gestures.snapshot().interrupted, 1);
  assert.deepEqual(gestures.activeResetCounts(), { gap: 1, slow: 0, failure: 0, source: 0, timeout: 0, pointer: 0 });
  reply.cancel();
  elapsed = 1000;
  reply.confirmSpeech();
  assert.equal(timing, null);
  assert.equal(gestures.activeResetCounts().gap, 1);
});
