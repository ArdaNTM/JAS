import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { measureSingleTranscript } from "../src/voice/singleTranscriptTiming.ts";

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
  assert.match(hook, /stoppedAt.current = performance.now\(\);\s+recorderRef.current.stop\(\)/);
  assert.match(hook, /transcribeLocalAudio\(blob, attempt.signal\)[\s\S]*?if \(!attempt.current\(\)\) return;[\s\S]*?setTiming\(measureSingleTranscript\(stopped, prepared, completed\)\)/);
  assert.match(hook, /if \(!transcriptJob.cancel\(\)\) return;\s+setTiming\(null\)/);
  const app = read("../src/App.tsx");
  assert.match(app, /voice\.timing\.totalMs/);
  assert.match(app, /yanıtını veya ilk sesini içermez/);
});
