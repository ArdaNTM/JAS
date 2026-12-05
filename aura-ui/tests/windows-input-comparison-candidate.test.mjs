import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSceneHandOutcomeWindow } from "../src/spatial/sceneHandOutcomeWindow.ts";
import { createSingleTranscriptWindow, measureSingleTranscript } from "../src/voice/singleTranscriptTiming.ts";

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
  gestures.breakContinuity();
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
