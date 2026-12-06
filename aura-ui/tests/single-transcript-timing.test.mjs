import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSingleTranscriptWindow, measureSingleTranscript } from "../src/voice/singleTranscriptTiming.ts";

test("single local transcript separates record close from local request/result wait", () => {
  assert.deepEqual(measureSingleTranscript(12.1, 38.2, 6543.7), {
    recordingFinishMs: 26, requestMs: 6506, totalMs: 6532,
  });
  assert.equal(measureSingleTranscript(null, 3, 5), null);
  assert.equal(measureSingleTranscript(5, 3, 8), null);
  assert.equal(measureSingleTranscript(1, 8, 3), null);
  assert.equal(measureSingleTranscript(0, 3, Infinity), null);
});

test("HUD measures real successful local stop path, not cancelled/stale results or voice replies", () => {
  const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
  const hook = read("../src/voice/useAuraVoice.ts");
  assert.match(hook, /stoppedAt.current = performance.now\(\);\s+windowToken.current = timingWindow.token\(\);\s+recorderRef.current.stop\(\)/);
  assert.match(hook, /transcribeLocalAudio\(blob, attempt.signal\)[\s\S]*?if \(!attempt.current\(\) \|\| !capture.current\(\)\) return;[\s\S]*?const measured = measureSingleTranscript\(stopped, prepared, completed\);[\s\S]*?timingWindow.observe\(token, measured\)/);
  assert.match(hook, /if \(!transcriptJob.cancel\(\)\) return;\s+setTiming\(null\)/);
  const app = read("../src/App.tsx");
  assert.match(app, /voice\.timing\.totalMs/);
  assert.match(app, /yanıtını veya ilk sesini içermez/);
  assert.match(app, /type="checkbox" checked=\{voice.timingSummary.enabled\}[\s\S]*?voice.enableTimingSummary\(event.currentTarget.checked\)/);
  assert.match(app, /onClick=\{voice.resetTimingSummary\}/);
});

test("duration comparison is opt-in and does not backfill results from before reset or a toggle", () => {
  const window = createSingleTranscriptWindow();
  const result = measureSingleTranscript(0, 20, 200);
  assert.deepEqual(window.snapshot(), { enabled: false, metrics: null });
  const unmeasured = window.token();
  window.setEnabled(true);
  window.observe(unmeasured, result);
  assert.deepEqual(window.snapshot(), { enabled: true, metrics: null });
  const token = window.token();
  window.observe(token, result);
  assert.equal(window.snapshot().metrics.count, 1);
  window.reset();
  window.observe(token, result);
  assert.deepEqual(window.snapshot(), { enabled: true, metrics: null });
  const resetToken = window.token();
  window.setEnabled(false);
  window.setEnabled(true);
  window.observe(resetToken, result);
  assert.deepEqual(window.snapshot(), { enabled: true, metrics: null });
});

test("only the latest twelve successful numeric samples contribute to latency statistics", () => {
  const window = createSingleTranscriptWindow();
  window.setEnabled(true);
  for (let i = 1; i <= 15; i++) window.observe(window.token(), measureSingleTranscript(0, i, 100 * i));
  window.observe(window.token(), null);
  window.observe(window.token(), { recordingFinishMs: 1, requestMs: 60, totalMs: -30 });
  window.observe(window.token(), { recordingFinishMs: 1, requestMs: 60, totalMs: 600 });
  assert.deepEqual(window.snapshot(), {
    enabled: true,
    metrics: {
      count: 12, totalMedianMs: 950, totalMinMs: 400, totalMaxMs: 1500,
      recordingFinishMedianMs: 10, requestMedianMs: 941,
    },
  });
});
