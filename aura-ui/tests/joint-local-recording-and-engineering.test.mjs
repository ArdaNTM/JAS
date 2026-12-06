import test from "node:test";
import assert from "node:assert/strict";
import { reviewContourPlate } from "../src/spatial/localContourPlate.ts";
import { startContourRevision } from "../src/spatial/localContourRevision.ts";
import { reviewContourSpeech, applyContourSpeech } from "../src/spatial/contourSpeechReview.ts";
import { createSceneExportGate } from "../src/spatial/sceneExportGate.ts";
import { localOneWayRecordingSupport } from "../src/voice/localOneWayRecordingSupport.ts";

test("local recording unavailability cannot reuse a cleared draft or unlock a prepared scene export", () => {
  const neverCapture = () => assert.fail("This joint acceptance test must not request a device");
  const unsupported = {
    navigator: { mediaDevices: { getUserMedia: neverCapture } },
    MediaRecorder: class { static isTypeSupported() { return false; } },
    get SpeechRecognition() { return neverCapture(); },
  };
  const makeBase = () => startContourRevision(reviewContourPlate("0; 0\n40; 0\n40; 30\n0; 30", "4").plate);
  const scope = {
    base: makeBase(), index: 2,
    source: { source: "microphone", text: "Seçili köşeyi X 54 Y 36 milimetreye taşı." },
  };
  const revision = reviewContourSpeech(scope, scope, scope.source.text);
  assert.ok(revision);
  const gate = createSceneExportGate();
  gate.select("masa-lambası");
  const oldExport = gate.begin("masa-lambası");
  assert.ok(oldExport);
  assert.equal(gate.ready(oldExport), true);
  assert.equal(localOneWayRecordingSupport(unsupported), null);
  gate.select(null);
  assert.equal(gate.take(oldExport), false);
  const replacement = { ...scope, source: { source: "microphone", text: "" } };
  assert.equal(applyContourSpeech(replacement, revision), scope.base);
  const typed = reviewContourPlate("0; 0\n40; 0\n54; 36\n0; 30", "4");
  assert.deepEqual(typed.plate.points[2], [5400, 3600]);
  assert.deepEqual(scope.base.current.points[2], [4000, 3000]);
  const edited = applyContourSpeech(scope, revision);
  assert.deepEqual(edited.current.points, typed.plate.points);
  assert.equal(applyContourSpeech({ ...scope, base: edited }, revision), edited);
  gate.select("oyuncak-robot");
  assert.equal(gate.ready(oldExport), false);
  assert.equal(gate.take(oldExport), false);
  const next = gate.begin("oyuncak-robot");
  assert.ok(next);
  assert.equal(gate.ready(next), true);
  assert.equal(gate.take(next), true);
  assert.equal(gate.take(next), false);
});
