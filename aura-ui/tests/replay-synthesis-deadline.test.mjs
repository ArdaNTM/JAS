import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { boundedReplaySynthesis, ReplaySynthesisDeadline } from "../src/voice/replaySynthesisDeadline.ts";
import { playLocalReplay } from "../src/voice/replayPipeline.ts";

const turn = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

test("a stalled prefetched request times out without interrupting the current local buffer; retry starts at the failed section", async () => {
  const parent = new AbortController();
  const playing = deferred(), late = deferred(), expired = deferred();
  const fetched = [], played = [];
  let completed = 0, didFail = false;
  const sections = ["İlk bölüm", "Orta bölüm", "Son bölüm"];
  const run = playLocalReplay(sections, text => boundedReplaySynthesis(async signal => {
    fetched.push(text);
    if (text !== sections[1]) return text;
    signal.addEventListener("abort", () => expired.resolve(signal.reason), { once: true });
    return late.promise;
  }, parent.signal, 5), (audio, scheduled) => {
    played.push(audio); scheduled(); return playing.promise;
  }, () => true, count => { completed = count; });
  const failed = assert.rejects(run, ReplaySynthesisDeadline).then(() => { didFail = true; });
  assert.match((await expired.promise).message, /zamanında yanıt/);
  assert.deepEqual(played, [sections[0]]);
  assert.equal(didFail, false);
  assert.equal(completed, 0);
  playing.resolve();
  await failed;
  late.resolve("Gecikmiş ses");
  await turn();
  assert.equal(completed, 1);
  assert.deepEqual(fetched, sections.slice(0, 2));
  assert.deepEqual(played, [sections[0]]);
  await playLocalReplay(sections.slice(completed), text => boundedReplaySynthesis(async () => text, parent.signal),
    async (audio, scheduled) => { played.push(audio); scheduled(); }, () => true);
  assert.deepEqual(played, sections);
});

test("cancel aborts a hung request immediately and a pre-canceled replay cannot start it", async () => {
  const parent = new AbortController(), started = deferred(), late = deferred();
  const reason = new Error("Durduruldu");
  const pending = boundedReplaySynthesis(signal => {
    started.resolve(signal);
    return late.promise;
  }, parent.signal);
  const failed = assert.rejects(pending, error => error === reason);
  const child = await started.promise;
  parent.abort(reason);
  await failed;
  assert.equal(child.aborted, true);
  late.resolve("Geç yanıt");
  await assert.rejects(boundedReplaySynthesis(() => assert.fail("Cancelling starts no requests"), parent.signal),
    error => error === reason);
});

test("production hook uses the deadline only for local replay and leaves explicit retry to the user", () => {
  const hook = readFileSync(new URL("../src/voice/useSpeechReplay.ts", import.meta.url), "utf8");
  assert.match(hook, /boundedReplaySynthesis\(signal => \{\s*if \(!current\(\)\)[^\n]+\n\s*return synthesizeLocalSpeech\(chunk, signal\);\s*\},\s*session.abort.signal/);
  assert.match(hook, /reason instanceof ReplaySynthesisDeadline[\s\S]+Bu bölümden yeniden deneyebilirsin/);
  assert.match(hook, /const retry = \{ \.\.\.position, next, paused: false \}/);
});
