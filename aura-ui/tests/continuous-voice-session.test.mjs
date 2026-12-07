import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createContinuousVoiceSessions } from "../src/voice/continuousVoiceSession.ts";

function hold() {
  let resolve, reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}
function callbacks(events, label) {
  return {
    onStart: () => events.push([label, "start"]),
    onText: text => events.push([label, "text", text]),
    onFailure: () => events.push([label, "failure"]),
    onSettled: () => events.push([label, "settled"]),
  };
}

test("continuous stop aborts request, and ignored late recognition cannot dispatch or clear a restarted session", async () => {
  const sessions = createContinuousVoiceSessions();
  const old = sessions.start(), pending = hold(), events = [];
  let oldSignal;
  const first = old.recognize(signal => { oldSignal = signal; return pending.promise; }, callbacks(events, "old"));
  assert.equal(sessions.start(), null); // Another start does not reopen a pending permission/session.
  assert.equal(old.busy(), true);
  await old.recognize(() => assert.fail("overlapping read"), callbacks(events, "overlap"));
  sessions.stop();
  assert.equal(old.current(), false);
  assert.equal(oldSignal.aborted, true);
  const next = sessions.start(), recognized = hold();
  const second = next.recognize(() => recognized.promise, callbacks(events, "new"));
  pending.resolve({ text: "Aura ışığı göster." });
  await first;
  assert.equal(next.busy(), true);
  assert.deepEqual(events, [["old", "start"], ["new", "start"]]);
  recognized.resolve({ text: "  Çığ düştü.\nİkinci iş 42.  " });
  await second;
  assert.equal(next.busy(), false);
  assert.deepEqual(events, [["old", "start"], ["new", "start"], ["new", "text", "Çığ düştü.\nİkinci iş 42."], ["new", "settled"]]);
});

test("recognition rejection in an old session cannot overwrite a new status; punctuation cannot become a directive", async () => {
  const sessions = createContinuousVoiceSessions(), events = [], pending = hold();
  const initial = sessions.start();
  const previous = initial.recognize(() => pending.promise, callbacks(events, "old"));
  sessions.stop();
  const restarted = sessions.start();
  pending.reject(Error("late failure"));
  await previous;
  await restarted.recognize(async () => ({ text: "… ♪ !" }), callbacks(events, "symbols"));
  await restarted.recognize(async () => ({ text: "42" }), callbacks(events, "number"));
  assert.deepEqual(events, [["old", "start"], ["symbols", "start"], ["symbols", "text", ""],
    ["symbols", "settled"], ["number", "start"], ["number", "text", "42"], ["number", "settled"]]);
});

test("production hook wires the same fence to native recorder, existing Turkish Core request and late permission grant", () => {
  const path = file => readFileSync(new URL(file, import.meta.url), "utf8");
  const hook = path("../src/voice/useContinuousAuraVoice.ts");
  const api = path("../src/api/client.ts");
  assert.match(hook, /const stream = await mediaDevices\.getUserMedia[\s\S]*?if \(!session.current\(\)\) \{\s*stream.getTracks\(\).forEach\(track => track.stop\(\)\)/);
  assert.match(hook, /ondataavailable = \(event\) => \{\s*if \(!session.current\(\) \|\| !event.data.size\) return;/);
  assert.match(hook, /session.recognize\(signal => transcribeLocalAudio\(blob, signal\)/);
  assert.match(hook, /const stop = useCallback\(\(\) => \{\s*sessions.stop\(\);[\s\S]*?setProcessing\(false\)/);
  assert.match(hook, /useEffect\(\(\) => \(\) => \{\s*sessions.stop\(\)/);
  assert.match(api, /"\/api\/speech\/transcribe"[\s\S]*?signal,[\s\S]*?language: "tr"/);
  assert.doesNotMatch(hook, /activeRef|\$\{error.message\}/);
});

test("skip is bound to the exact pending segment; rejection after skip never settles the replacement", async () => {
  const sessions = createContinuousVoiceSessions(), listening = sessions.start();
  const events = [], waiting = hold(), next = hold();
  let skip, firstSignal, nextSignal;
  const previous = listening.recognize(signal => {
    firstSignal = signal;
    return waiting.promise;
  }, { ...callbacks(events, "old"), onStart: cancel => { skip = cancel; } });
  assert.equal(firstSignal.aborted, false);
  assert.equal(skip(), true);
  assert.equal(firstSignal.aborted, true);
  assert.equal(listening.busy(), false);
  assert.equal(listening.current(), true);
  const following = listening.recognize(signal => {
    nextSignal = signal;
    return next.promise;
  }, callbacks(events, "new"));
  assert.equal(skip(), false);
  assert.equal(nextSignal.aborted, false);
  waiting.reject(Error("late previous failure"));
  await previous;
  assert.equal(listening.busy(), true);
  assert.deepEqual(events, [["new", "start"]]);
  next.resolve({ text: "  Yalnız yeni parça. " });
  await following;
  assert.deepEqual(events, [["new", "start"], ["new", "text", "Yalnız yeni parça."], ["new", "settled"]]);
  assert.equal(listening.busy(), false);
});

test("continuous recognition times out, reuses the same capture, and ignores a late previous transcription", async () => {
  let expire, cleared = 0, signal;
  const sessions = createContinuousVoiceSessions({
    schedule(run, ms) { assert.equal(ms, 45_000); expire = run; return 0; },
    cancel(id) { assert.equal(id, 0); cleared++; },
  });
  const active = sessions.start(), pending = hold(), events = [];
  const previous = active.recognize(s => { signal = s; return pending.promise; }, {
    ...callbacks(events, "old"), onFailure: reason => events.push([reason]),
  });
  assert.equal(signal.aborted, false);
  expire();
  await previous;
  assert.equal(signal.aborted, true);
  assert.equal(active.current(), true);
  assert.equal(active.busy(), false);
  assert.equal(cleared, 1);
  const next = hold();
  const following = active.recognize(() => next.promise, callbacks(events, "new"));
  pending.resolve({ text: "Bu eski komut iletilmemeli." });
  next.resolve({ text: "Yalnız yeni komut." });
  await following;
  assert.deepEqual(events, [["old", "start"], ["timeout"], ["old", "settled"], ["new", "start"],
    ["new", "text", "Yalnız yeni komut."], ["new", "settled"]]);
  assert.equal(cleared, 2);
});

test("cancelled hanging recognition detaches its timer without publishing anything", async () => {
  let cleared = 0;
  const sessions = createContinuousVoiceSessions({
    schedule: () => 0,
    cancel: () => { cleared++; },
  });
  const active = sessions.start(), events = [];
  const previous = active.recognize(() => new Promise(() => {}), callbacks(events, "old"));
  sessions.stop();
  await previous;
  assert.equal(cleared, 1);
  assert.deepEqual(events, [["old", "start"]]);
});
