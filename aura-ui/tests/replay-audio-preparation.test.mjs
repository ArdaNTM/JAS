import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { prepareReplayAudio, ReplayAudioPreparationDeadline } from "../src/voice/replayAudioPreparation.ts";
import { playLocalReplay } from "../src/voice/replayPipeline.ts";

function hold() {
  let complete;
  return { promise: new Promise(resolve => { complete = resolve; }), complete: () => complete() };
}

function fixture(ready, controller, deadlineMs) {
  const events = [];
  const run = async () => {
    await prepareReplayAudio(() => { events.push("prepare"); return ready.promise; }, controller.signal, deadlineMs);
    await playLocalReplay(["Yerel ses"], async text => { events.push("synthesize"); return text; },
      async audio => { events.push(audio); }, () => !controller.signal.aborted);
  };
  return { run, events };
}

test("actual replay preparation runs synchronously; hung browser resume never requests synthesis", async () => {
  const ready = hold();
  const controller = new AbortController();
  const { run, events } = fixture(ready, controller, 6);
  const started = run();
  assert.deepEqual(events, ["prepare"]);
  await assert.rejects(started, error => error instanceof ReplayAudioPreparationDeadline
    && /Tarayıcı ses çıkışını zamanında hazırlamadı/.test(error.message));
  ready.complete();
  await Promise.resolve();
  assert.deepEqual(events, ["prepare"]);

  const followup = hold();
  const retry = fixture(followup, new AbortController(), 1000);
  const completed = retry.run();
  followup.complete();
  await completed;
  assert.deepEqual(retry.events, ["prepare", "synthesize", "Yerel ses"]);
});

test("cancel before or while browser preparation blocks synthesis even if resume later succeeds", async () => {
  const stopped = new AbortController();
  stopped.abort();
  const original = fixture(hold(), stopped, 1000);
  await assert.rejects(original.run(), { name: "AbortError" });
  assert.deepEqual(original.events, []);

  const midway = new AbortController();
  const delayed = hold();
  const pending = fixture(delayed, midway, 1000);
  const playback = pending.run();
  midway.abort();
  await assert.rejects(playback, { name: "AbortError" });
  delayed.complete();
  await Promise.resolve();
  assert.deepEqual(pending.events, ["prepare"]);
});

test("production hook uses preparation before synthesis, with cleanup and Turkish retry feedback", () => {
  const hook = readFileSync(new URL("../src/voice/useSpeechReplay.ts", import.meta.url), "utf8");
  assert.match(hook, /const ready = prepareReplayAudio\(\(\) => session.player.prepare\(\), session.abort.signal\);[\s\S]*await ready;[\s\S]*await playLocalReplay\(/);
  assert.match(hook, /reason instanceof ReplayAudioPreparationDeadline \? reason.message/);
  assert.match(hook, /if \(ref.current === session\) \{\s*ref.current = null;[\s\S]*?\}\s*session.abort.abort\(\);\s*await session.player.close\(\)/);
});

test("production Web Audio player closes a stalled context and can prepare a fresh one", async () => {
  const { OrderedAudioPlayback } = await import("../src/voice/orderedAudioPlayback.ts");
  const AudioContext = globalThis.AudioContext;
  const delayed = hold();
  const states = [];
  globalThis.AudioContext = class {
    state = "suspended";
    constructor() { states.push(this); }
    async resume() {
      if (states.length === 1) await delayed.promise;
      if (this.state !== "closed") this.state = "running";
    }
    async close() { this.state = "closed"; }
  };
  try {
    const first = new OrderedAudioPlayback();
    const controller = new AbortController();
    await assert.rejects(prepareReplayAudio(() => first.prepare(), controller.signal, 6), ReplayAudioPreparationDeadline);
    await first.close();
    delayed.complete();
    assert.equal(states[0].state, "closed");
    const fresh = new OrderedAudioPlayback();
    await prepareReplayAudio(() => fresh.prepare(), new AbortController().signal, 1000);
    assert.equal(states[1].state, "running");
    await fresh.close();
    assert.equal(states[0].state, "closed");
    assert.equal(states[1].state, "closed");
  } finally {
    if (AudioContext === undefined) delete globalThis.AudioContext;
    else globalThis.AudioContext = AudioContext;
  }
});
