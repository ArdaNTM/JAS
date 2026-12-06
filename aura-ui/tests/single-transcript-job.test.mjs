import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSingleTranscriptJob } from "../src/voice/singleTranscriptJob.ts";

test("late result after cancel cannot publish or finish a replacement attempt", async () => {
  const job = createSingleTranscriptJob();
  const old = job.start();
  let resolve;
  const answer = new Promise(done => { resolve = done; });
  let shown = "";
  const handling = answer.then(text => { if (old.current()) shown = text; }).finally(old.finish);
  job.cancel();
  assert.equal(old.signal.aborted, true);
  const retry = job.start();
  resolve("geç gelen metin");
  await handling;
  assert.equal(shown, "");
  assert.equal(retry.current(), true);
  retry.finish();
  assert.equal(retry.current(), false);
});

test("HUD exposes cancellation during transcription and guards the unsent review path", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const hook = readFileSync(new URL("../src/voice/useAuraVoice.ts", import.meta.url), "utf8");
  const client = readFileSync(new URL("../src/api/client.ts", import.meta.url), "utf8");
  assert.match(app, /voice.state === "transcribing" && <button[^>]+onClick=\{voice.cancelTranscription\}/);
  assert.match(hook, /transcribeLocalAudio\(blob, attempt.signal\).then\(\(result\) => \{\s*if \(!attempt.current\(\) \|\| !capture.current\(\)\) return;/);
  assert.match(hook, /\.finally\(\(\) => \{\s*attempt.finish\(\);\s*if \(!capture.current\(\)\) return;\s*capture.finish\(\)/);
  assert.match(client, /transcribeLocalAudio\(blob: Blob, signal\?: AbortSignal\)[\s\S]*?method: "POST",\s*signal,/);
});
