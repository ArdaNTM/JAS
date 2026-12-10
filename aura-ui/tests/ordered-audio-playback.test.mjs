import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BrowserAudioInterrupted, OrderedAudioPlayback, ReplayAudioEndDeadline } from "../src/voice/orderedAudioPlayback.ts";
import { ReplayAudioBufferDeadline } from "../src/voice/replayAudioPreparation.ts";
import { playLocalReplay } from "../src/voice/replayPipeline.ts";
import { createSceneGestureMotion } from "../src/spatial/sceneGestureMotion.ts";

function fakeBrowser(t, initialState = "running") {
  const sources = [], analysers = [], frames = new Map(), energies = [], contexts = [];
  let decodeHook, resumeHook, failNext = false, frameId = 0;
  let resumeCount = 0;
  const old = Object.fromEntries(["AudioContext", "window", "requestAnimationFrame", "cancelAnimationFrame"].map(k => [k, globalThis[k]]));
  globalThis.window = { dispatchEvent(event) { if (event.type === "aura:audio-energy") energies.push(event.detail); } };
  globalThis.requestAnimationFrame = callback => frames.set(++frameId, callback) && frameId;
  globalThis.cancelAnimationFrame = id => frames.delete(id);
  globalThis.AudioContext = class extends EventTarget {
    state = initialState;
    destination = {};
    constructor() { super(); contexts.push(this); }
    setState(state) { this.state = state; this.dispatchEvent(new Event("statechange")); }
    resume() {
      resumeCount++;
      return resumeHook ? resumeHook(this) : Promise.resolve().then(() => this.setState("running"));
    }
    decodeAudioData(data) { return decodeHook ? decodeHook(data) : Promise.resolve({ duration: .5 }); }
    async close() { this.state = "closed"; }
    createBufferSource() {
      const source = {
        stops: 0, disconnected: 0, started: false, playbackRate: {}, connect() {},
        start() { if (failNext) { failNext = false; throw Error("blocked"); } this.started = true; },
        stop() { this.stops++; }, // No onended delivery required for cleanup.
        disconnect() { this.disconnected++; },
      };
      sources.push(source);
      return source;
    }
    createAnalyser() {
      const analyser = {
        frequencyBinCount: 128, disconnected: 0, connect() {},
        getFloatTimeDomainData(samples) { samples.fill(.1); }, getByteFrequencyData() {},
        disconnect() { this.disconnected++; },
      };
      analysers.push(analyser);
      return analyser;
    }
  };
  t.after(() => {
    for (const [k,v] of Object.entries(old)) {
      if (v === undefined) delete globalThis[k];
      else globalThis[k] = v;
    }
  });
  return { sources, analysers, energies, frames, contexts,
    failStart: () => { failNext = true; },
    decode: hook => { decodeHook = hook; },
    holdResume: hook => { resumeHook = hook; },
    resumes: () => resumeCount,
  };
}

const sample = new Blob(["sample"]);
const flush = () => new Promise(resolve => setImmediate(resolve));

test("reports scheduling only after successful browser start and recovers after failure", async t => {
  const fake = fakeBrowser(t);
  const player = new OrderedAudioPlayback();
  let starts = 0;
  fake.failStart();
  await assert.rejects(player.enqueue(sample, () => { starts++; }), /blocked/);
  assert.equal(starts, 0);
  assert.equal(fake.sources[0].disconnected, 1);
  assert.equal(fake.analysers[0].disconnected, 1);
  assert.equal(fake.frames.size, 0);
  const job = player.enqueue(sample, () => { assert.equal(fake.sources[1].started, true); starts++; });
  await flush();
  fake.sources[1].onended();
  await job;
  assert.equal(starts, 1);
  assert.equal(fake.frames.size, 0);
  await player.close();
});

test("cancel synchronously disconnects audio, completes jobs, and fences stale ended callbacks", async t => {
  const fake = fakeBrowser(t);
  const player = new OrderedAudioPlayback();
  const first = player.enqueue(sample);
  const queued = player.enqueue(sample, () => assert.fail("stale queued audio"));
  await flush();
  const lateEnded = fake.sources[0].onended;
  assert.equal(fake.frames.size, 1);
  player.cancel();
  assert.equal(fake.sources[0].stops, 1);
  assert.equal(fake.sources[0].disconnected, 1);
  assert.equal(fake.analysers[0].disconnected, 1);
  assert.equal(fake.frames.size, 0);
  await Promise.all([first, queued]);
  const replacement = player.enqueue(sample);
  await flush();
  assert.equal(fake.sources.length, 2);
  assert.equal(fake.frames.size, 1);
  const last = fake.energies.at(-1);
  assert.ok(last > 0);
  lateEnded();
  assert.equal(fake.energies.at(-1), last);
  assert.equal(fake.frames.size, 1);
  await player.close();
  await replacement;
});

test("cancel while decoding prevents scheduling, while replacement can play", async t => {
  const fake = fakeBrowser(t);
  const player = new OrderedAudioPlayback();
  let complete;
  fake.decode(() => new Promise(resolve => { complete = resolve; }));
  const old = player.enqueue(sample, () => assert.fail("late decoded audio"));
  await flush();
  assert.equal(typeof complete, "function");
  player.cancel();
  fake.decode(null);
  const current = player.enqueue(sample);
  await flush();
  complete({ duration: .5 });
  await old;
  assert.equal(fake.sources.length, 1);
  await player.close();
  await current;
});

test("ordered browser playback separates queue time, buffer preparation and scheduling", async t => {
  const fake = fakeBrowser(t);
  let clock = 0;
  let second;
  const player = new OrderedAudioPlayback(() => clock);
  fake.decode(() => { clock += 8; return Promise.resolve({ duration: .5 }); });
  const first = player.enqueue(sample);
  await flush();
  assert.equal(clock, 8);
  clock = 10;
  const queued = player.enqueue(sample, timing => { second = timing; });
  await flush();
  assert.equal(second, undefined);
  clock = 80;
  fake.sources[0].onended();
  await flush();
  assert.deepEqual(second, { waitForPreviousMs: 70, prepareBufferMs: 8, scheduleBufferMs: 0 });
  fake.sources[1].onended();
  await Promise.all([first, queued]);
  fake.decode(() => { clock = 1; return Promise.resolve({ duration: .5 }); });
  let invalid;
  const brokenClock = player.enqueue(sample, timing => { invalid = timing; });
  await flush();
  assert.equal(invalid, null);
  fake.sources[2].onended();
  await brokenClock;
  await player.close();
});

test("replay uses the actual scheduler to prepare one local section while the prior buffer plays", async t => {
  const fake = fakeBrowser(t);
  const player = new OrderedAudioPlayback();
  const synthesized = [];
  let active = true;
  const replay = playLocalReplay(["Birinci bölüm", "İkinci bölüm", "Üçüncü bölüm"], async text => {
    synthesized.push([text, fake.sources.filter(source => source.started).length]);
    return new Blob([text]);
  }, (blob, scheduled) => player.enqueue(blob, scheduled), () => active);
  await flush();
  assert.deepEqual(synthesized, [["Birinci bölüm", 0], ["İkinci bölüm", 1]]);
  assert.equal(fake.sources.length, 1);
  // A preloaded second section must not be scheduled after Stop.
  active = false;
  await player.close();
  await replay;
  assert.equal(fake.sources.length, 1);
  assert.equal(fake.sources[0].stops, 1);
  assert.equal(fake.contexts[0].state, "closed");
});

test("an expired approval announcement is never started if eligibility changes during decoding", async t => {
  const fake = fakeBrowser(t);
  const player = new OrderedAudioPlayback();
  let complete;
  let stillAwaiting = true;
  fake.decode(() => new Promise(resolve => { complete = resolve; }));
  const present = player.enqueue(sample, () => assert.fail("expired notice was scheduled"), 1,
    { shouldStart: () => stillAwaiting });
  await flush();
  assert.equal(typeof complete, "function");
  stillAwaiting = false;
  complete({ duration: .5 });
  await present;
  assert.equal(fake.sources.length, 0);
  assert.equal(fake.frames.size, 0);
  assert.deepEqual(fake.energies, []);
  await player.close();
});

test("do not decode a queued announcement after expiration; later playback still works", async t => {
  const fake = fakeBrowser(t);
  const player = new OrderedAudioPlayback();
  const first = player.enqueue(sample);
  await flush();
  let clock = 0, decoded = 0;
  fake.decode(() => { decoded++; return Promise.resolve({ duration: .5 }); });
  const queued = player.enqueue(sample, () => assert.fail("queued notice was scheduled"), 1,
    { shouldStart: () => clock < 15_000 });
  await flush();
  clock = 15_000;
  fake.sources[0].onended();
  await Promise.all([first, queued]);
  assert.equal(decoded, 0);
  assert.equal(fake.sources.length, 1);
  const fresh = player.enqueue(sample, undefined, 1, { shouldStart: () => true });
  await flush();
  assert.equal(fake.sources[1].started, true);
  fake.sources[1].onended();
  await fresh;
  assert.equal(decoded, 1);
  await player.close();
});

test("joint acceptance candidate keeps delayed scene movement and expired local notice independent", async t => {
  const fake = fakeBrowser(t);
  const player = new OrderedAudioPlayback();
  const turns = [];
  const motion = createSceneGestureMotion(value => turns.push(value));
  let finishDecode, eligible = true;
  fake.decode(() => new Promise(resolve => { finishDecode = resolve; }));
  const notice = player.enqueue(sample, () => assert.fail("stale notice started"), 1,
    { shouldStart: () => eligible });
  const sceneInput = { yaw: .26, pitch: .13, selection: null, lost: false };
  assert.equal(motion.observe(sceneInput, 100), true);
  await flush();
  assert.equal(typeof finishDecode, "function");
  eligible = false;
  finishDecode({ duration: .5 });
  await notice;
  assert.equal(fake.sources.length, 0);
  assert.equal(motion.advance(180), true);
  assert.equal(turns.length, 1);
  assert.ok(Math.abs(Math.hypot(turns[0].yaw, turns[0].pitch) - .06) < 1e-10);
  motion.reset(); // Release must not retain the movement backlog or affect new audio.
  assert.equal(motion.advance(193), false);
  assert.equal(turns.length, 1);

  fake.decode(null);
  const next = player.enqueue(sample, undefined, 1, { shouldStart: () => true });
  await flush();
  assert.equal(fake.sources.length, 1);
  assert.equal(fake.sources[0].started, true);
  fake.sources[0].onended();
  await next;
  await player.close();
});

test("local replay interruption cleans up without counting the pending section and retries only on explicit action", async t => {
  const fake = fakeBrowser(t);
  const completed = [], requests = [];
  const play = (player, chunks) => playLocalReplay(chunks,
    async chunk => { requests.push(chunk); return sample; },
    (audio, scheduled) => player.enqueue(audio, scheduled, 1, { failOnInterruption: true }),
    () => true, n => completed.push(n));
  const player = new OrderedAudioPlayback();
  const first = play(player, ["Bir", "İki", "Üç"]);
  const interrupted = assert.rejects(first, BrowserAudioInterrupted);
  await flush();
  fake.sources[0].onended();
  await flush();
  assert.deepEqual(completed, [1]);
  const lateEnded = fake.sources[1].onended;
  fake.contexts[0].setState("interrupted");
  await interrupted;
  assert.equal(fake.sources[1].stops, 1);
  assert.equal(fake.sources[1].disconnected, 1);
  assert.equal(fake.analysers[1].disconnected, 1);
  assert.equal(fake.energies.at(-1), 0);
  assert.equal(fake.frames.size, 0);
  lateEnded();
  fake.contexts[0].setState("running");
  await flush();
  assert.equal(fake.sources.length, 2);
  assert.deepEqual(completed, [1]);
  assert.deepEqual(requests, ["Bir", "İki", "Üç"]); // Third was prefetched, but not played.
  await player.close();
  const replacement = new OrderedAudioPlayback();
  const retried = play(replacement, ["İki", "Üç"]);
  await flush();
  fake.sources[2].onended();
  await flush();
  fake.sources[3].onended();
  await retried;
  assert.deepEqual(requests, ["Bir", "İki", "Üç", "İki", "Üç"]);
  await replacement.close();
});

test("replay does not launch a buffer in an already interrupted context", async t => {
  const fake = fakeBrowser(t);
  const player = new OrderedAudioPlayback();
  await player.prepare();
  fake.contexts[0].setState("interrupted");
  await assert.rejects(player.enqueue(sample, () => assert.fail("unexpected start"), 1, { failOnInterruption: true }),
    error => error instanceof BrowserAudioInterrupted && error.message === "Tarayıcıdaki ses oynatma kesildi.");
  assert.equal(fake.sources.length, 0, "interrupted context never allocates a source");
  await player.close();
});

test("only explicit reply replay opts in and exposes the current section for explicit retry", () => {
  const read = relative => readFileSync(new URL(relative, import.meta.url), "utf8");
  const hook = read("../src/voice/useSpeechReplay.ts");
  assert.match(hook, /rate, \{ shouldStart: current, failOnInterruption: true, replayPreparation: \{ signal: session.abort.signal \} \}/);
  assert.match(hook, /const retry = \{ \.\.\.position, next, paused: false \}/);
  assert.match(hook, /instanceof BrowserAudioInterrupted[\s\S]*?Bölüm \$\{start \+ next \+ 1\}[\s\S]*?Bu bölümden yeniden deneyebilirsin/);
});

test("late buffer decoding cannot advance the local section or keep the pipeline busy", async t => {
  const fake = fakeBrowser(t);
  const player = new OrderedAudioPlayback(), controller = new AbortController();
  const completed = [], requested = [];
  let finishDecode, count = 0;
  fake.decode(() => ++count === 2 ? new Promise(resolve => { finishDecode = resolve; })
    : Promise.resolve({ duration: .5 }));
  const replay = (target, parts, deadlineMs) => playLocalReplay(parts,
    async part => { requested.push(part); return sample; },
    (audio, scheduled) => target.enqueue(audio, scheduled, 1, {
      failOnInterruption: true, replayPreparation: { signal: controller.signal, deadlineMs },
    }), () => !controller.signal.aborted, n => completed.push(n));
  const pending = replay(player, ["Bir", "İki", "Üç"], 12);
  const deadline = assert.rejects(pending, error => error instanceof ReplayAudioBufferDeadline &&
    error.message === "Tarayıcı bu bölümün sesini zamanında hazırlamadı.");
  await flush();
  assert.equal(fake.sources.length, 1);
  // A buffer that has already started has no decode timeout.
  await new Promise(resolve => setTimeout(resolve, 16));
  fake.sources[0].onended();
  await deadline;
  assert.deepEqual(completed, [1]);
  assert.deepEqual(requested, ["Bir", "İki"]);
  finishDecode({ duration: .5 });
  await flush();
  assert.equal(fake.sources.length, 1);
  await player.close();
  const replacement = new OrderedAudioPlayback();
  const retried = replay(replacement, ["İki", "Üç"], 1000);
  await flush();
  fake.sources[1].onended();
  await flush();
  fake.sources[2].onended();
  await retried;
  assert.deepEqual(requested, ["Bir", "İki", "İki", "Üç"]);
  await replacement.close();
});

test("cancel aborts a pending replay decode and late bytes cannot start sound", async t => {
  const fake = fakeBrowser(t);
  const player = new OrderedAudioPlayback(), abort = new AbortController();
  let resolveDecode;
  fake.decode(() => new Promise(resolve => { resolveDecode = resolve; }));
  const pending = player.enqueue(sample, () => assert.fail("late buffer"), 1, {
    replayPreparation: { signal: abort.signal, deadlineMs: 1000 },
  });
  const result = assert.rejects(pending, { name: "AbortError" });
  await flush();
  abort.abort();
  await result;
  resolveDecode({ duration: .5 });
  await flush();
  assert.equal(fake.sources.length, 0);
  await player.close();
});

test("lost playback-completion signal times out only the current explicit replay chapter", async t => {
  const fake = fakeBrowser(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const completed = [], requests = [];
  const play = (player, chunks) => {
    const controller = new AbortController();
    return playLocalReplay(chunks,
      async chunk => { requests.push(chunk); return sample; },
      (audio, scheduled) => player.enqueue(audio, scheduled, 1.25, {
        failOnInterruption: true, replayPreparation: { signal: controller.signal },
      }), () => true, n => completed.push(n));
  };
  const player = new OrderedAudioPlayback();
  const first = play(player, ["Birinci bölüm", "İkinci bölüm", "Üçüncü bölüm"]);
  const failed = assert.rejects(first, error => error instanceof ReplayAudioEndDeadline &&
    error.message === "Tarayıcı bu bölümün bittiğini bildirmedi.");
  await flush();
  fake.sources[0].onended();
  await flush();
  assert.deepEqual(completed, [1]);
  assert.equal(fake.sources.length, 2);
  assert.equal(fake.contexts[0].state, "running");
  const lateEnded = fake.sources[1].onended;
  // 500 ms at 1.25x is 400 ms, with 2000 ms slack; no false timeout at 2399 ms.
  t.mock.timers.tick(2399);
  await flush();
  assert.equal(fake.sources[1].stops, 0);
  assert.deepEqual(completed, [1]);
  t.mock.timers.tick(1);
  await failed;
  assert.equal(fake.sources[1].stops, 1);
  assert.equal(fake.sources[1].disconnected, 1);
  assert.equal(fake.analysers[1].disconnected, 1);
  assert.equal(fake.energies.at(-1), 0);
  assert.deepEqual(completed, [1]);
  assert.equal(fake.frames.size, 0);
  assert.equal(fake.sources.length, 2, "prefetched third chapter was not played");
  lateEnded();
  await player.close();
  assert.deepEqual(requests, ["Birinci bölüm", "İkinci bölüm", "Üçüncü bölüm"]);

  const replacement = new OrderedAudioPlayback();
  const retried = play(replacement, ["İkinci bölüm", "Üçüncü bölüm"]);
  await flush();
  fake.sources[2].onended();
  await flush();
  fake.sources[3].onended();
  await retried;
  t.mock.timers.tick(5_000);
  await flush();
  assert.equal(fake.sources[2].stops, 0, "ended clears its lost-end guard");
  assert.equal(fake.sources[3].stops, 0);
  assert.deepEqual(requests, ["Birinci bölüm", "İkinci bölüm", "Üçüncü bölüm", "İkinci bölüm", "Üçüncü bölüm"]);
  await replacement.close();
});

test("voice replay checks ownership again after decoding and never starts a stale reply buffer", async t => {
  const fake = fakeBrowser(t);
  const player = new OrderedAudioPlayback(), controller = new AbortController();
  let resolveDecode, active = true;
  fake.decode(() => new Promise(resolve => { resolveDecode = resolve; }));
  const old = player.enqueue(sample, () => assert.fail("stale reply scheduled audio"), 1, {
    shouldStart: () => active, failOnInterruption: true, replayPreparation: { signal: controller.signal },
  });
  await flush();
  assert.equal(typeof resolveDecode, "function");
  active = false;
  resolveDecode({ duration: .5 });
  await old;
  assert.equal(fake.sources.length, 0);
  await player.close();
});

test("live reply loses a stuck browser buffer without blocking the next reply", async t => {
  const fake = fakeBrowser(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const player = new OrderedAudioPlayback();
  let resolveFirst, reads = 0;
  fake.decode(() => ++reads === 1 ? new Promise(resolve => { resolveFirst = resolve; })
    : Promise.resolve({ duration: .5 }));
  const first = player.enqueue(sample, () => assert.fail("stalled reply must not play"), 1, { guardReplyPlayback: true });
  const failed = assert.rejects(first, ReplayAudioBufferDeadline);
  let starts = 0;
  const second = player.enqueue(sample, () => { starts++; }, 1, { guardReplyPlayback: true });
  await flush();
  t.mock.timers.tick(4_999);
  await flush();
  assert.equal(starts, 0);
  t.mock.timers.tick(1);
  await failed;
  await flush();
  assert.equal(starts, 1);
  resolveFirst({ duration: .5 });
  await flush();
  assert.equal(fake.sources.length, 1);
  fake.sources[0].onended();
  await second;
  await player.close();
});

test("browser interruption and missing end release a live reply, without replay", async t => {
  const fake = fakeBrowser(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const player = new OrderedAudioPlayback();
  const options = { guardReplyPlayback: true };
  const failed = assert.rejects(player.enqueue(sample, undefined, 1, options), BrowserAudioInterrupted);
  await flush();
  const ended = fake.sources[0].onended;
  fake.contexts[0].setState("interrupted");
  await failed;
  assert.equal(fake.sources[0].stops, 1);
  assert.equal(fake.frames.size, 0);
  ended();
  fake.contexts[0].setState("running");
  await flush();
  assert.equal(fake.sources.length, 1);
  const lost = assert.rejects(player.enqueue(sample, undefined, 1, options), ReplayAudioEndDeadline);
  await flush();
  t.mock.timers.tick(2_500);
  await lost;
  assert.equal(fake.sources[1].stops, 1);
  assert.equal(fake.frames.size, 0);
  const next = player.enqueue(sample, undefined, 1, options);
  await flush();
  assert.equal(fake.sources[2].started, true);
  fake.sources[2].onended();
  await next;
  await player.close();
});

test("stopping a live reply during browser preparation retires just its generation", async t => {
  const fake = fakeBrowser(t);
  const player = new OrderedAudioPlayback();
  let late;
  fake.decode(() => new Promise(resolve => { late = resolve; }));
  const old = assert.rejects(player.enqueue(sample, () => assert.fail("retired reply"), 1,
    { guardReplyPlayback: true }), { name: "AbortError" });
  await flush();
  player.cancel();
  await old;
  fake.decode(null);
  const next = player.enqueue(sample, undefined, 1, { guardReplyPlayback: true });
  await flush();
  late({ duration: .5 });
  await flush();
  assert.equal(fake.sources.length, 1);
  assert.equal(fake.sources[0].started, true);
  fake.sources[0].onended();
  await next;
  await player.close();
});

test("the live Core reply event opts into browser guards without changing local capture", () => {
  const hook = readFileSync(new URL("../src/voice/useFullDuplexAura.ts", import.meta.url), "utf8");
  const handler = hook.slice(hook.indexOf('event.event === "SpeechAudioReady"'), hook.indexOf('event.event === "SpeechAudioStop"'));
  assert.match(handler, /shouldStart: isCurrent, guardReplyPlayback: true/);
  assert.match(handler, /Yanıt metni açık kalır/);
  assert.doesNotMatch(handler, /stopCapture|stopSession/);
});


test("live reply decodes exactly one delivered successor before the current sentence ends", async t => {
  const fake = fakeBrowser(t);
  let clock = 0;
  let secondTiming;
  const decoded = [];
  const opted = { guardReplyPlayback: true, prefetchNextReply: true };
  const player = new OrderedAudioPlayback(() => clock);
  fake.decode(data => {
    const name = new TextDecoder().decode(data);
    decoded.push(name);
    clock += 8;
    return Promise.resolve({ duration: .5 });
  });

  // All three pieces arrive before the first source even starts.
  const first = player.enqueue(new Blob(["first"]), undefined, 1, opted);
  const second = player.enqueue(new Blob(["second"]), timing => { secondTiming = timing; }, 1, opted);
  const third = player.enqueue(new Blob(["third"]), undefined, 1, opted);
  await flush();
  assert.deepEqual(decoded, ["first", "second"]);
  assert.equal(fake.sources.length, 1, "lookahead must not schedule overlapping playback");
  assert.equal(clock, 16);
  clock = 80;
  fake.sources[0].onended();
  await flush();
  assert.equal(fake.sources.length, 2);
  assert.deepEqual(secondTiming, { waitForPreviousMs: 80, prepareBufferMs: 0, scheduleBufferMs: 0 });
  assert.deepEqual(decoded, ["first", "second", "third"]);
  fake.sources[1].onended();
  await flush();
  assert.equal(fake.sources.length, 3);
  fake.sources[2].onended();
  await Promise.all([first, second, third]);
  await player.close();
});

test("cancel fences both the warm decode and every later delivered live segment", async t => {
  const fake = fakeBrowser(t);
  const player = new OrderedAudioPlayback();
  const opted = { guardReplyPlayback: true, prefetchNextReply: true };
  const first = player.enqueue(sample, undefined, 1, opted);
  await flush();
  let resolveWarm;
  let decoded = 0;
  fake.decode(() => { decoded++; return new Promise(resolve => { resolveWarm = resolve; }); });
  const queued = player.enqueue(sample, () => assert.fail("stale warm audio"), 1, opted);
  const later = player.enqueue(sample, () => assert.fail("stale later audio"), 1, opted);
  await flush();
  assert.equal(decoded, 1);
  player.cancel();
  await Promise.all([first, queued, later]);
  fake.decode(null);
  const replacement = player.enqueue(sample, undefined, 1, opted);
  await flush();
  resolveWarm({ duration: .5 });
  await flush();
  assert.equal(fake.sources.length, 2);
  assert.equal(fake.sources[0].stops, 1);
  fake.sources[1].onended();
  await replacement;
  await player.close();
});

test("bad lookahead WAV cannot interrupt the current reply or unorder its successor", async t => {
  const fake = fakeBrowser(t);
  const player = new OrderedAudioPlayback();
  const opted = { guardReplyPlayback: true, prefetchNextReply: true };
  const first = player.enqueue(sample, undefined, 1, opted);
  await flush();
  const bad = new Blob(["bad"]);
  fake.decode(data => new TextDecoder().decode(data) === "bad"
    ? Promise.reject(new Error("invalid WAV")) : Promise.resolve({ duration: .5 }));
  const invalid = assert.rejects(player.enqueue(bad, () => assert.fail("bad waveform accepted"), 1, opted), /invalid WAV/);
  const later = player.enqueue(sample, undefined, 1, opted);
  await flush();
  assert.equal(fake.sources.length, 1);
  assert.equal(fake.sources[0].stops, 0);
  fake.sources[0].onended();
  await invalid;
  await flush();
  assert.equal(fake.sources.length, 2);
  fake.sources[1].onended();
  await Promise.all([first, later]);
  await player.close();
});

test("an exact queued cut does not silence the currently playing or later neighboring message", async t => {
  const fake = fakeBrowser(t);
  const player = new OrderedAudioPlayback();
  const first = new AbortController(), middle = new AbortController(), last = new AbortController();
  const options = signal => ({ guardReplyPlayback:true, replySignal:signal, prefetchNextReply:true });
  const starts = [];
  const firstJob = player.enqueue(sample, () => starts.push("first"), 1, options(first.signal));
  await flush();
  const skipped = player.enqueue(sample, () => starts.push("wrong"), 1, options(middle.signal));
  const later = player.enqueue(sample, () => starts.push("later"), 1, options(last.signal));
  middle.abort();
  assert.equal(fake.sources[0].stops, 0);
  assert.deepEqual(starts, ["first"]);
  fake.sources[0].onended();
  await Promise.all([firstJob, skipped]);
  await flush();
  assert.deepEqual(starts, ["first", "later"]);
  assert.equal(fake.sources.length, 2);
  fake.sources[1].onended();
  await later;
  await player.close();
});

test("exact active cut stops synchronously and next clip reuses the established playback queue", async t => {
  const fake = fakeBrowser(t);
  const player = new OrderedAudioPlayback();
  const active = new AbortController(), replacement = new AbortController();
  const previous = player.enqueue(sample, undefined, 1, { guardReplyPlayback:true, replySignal:active.signal });
  await flush();
  const next = player.enqueue(sample, undefined, 1, { guardReplyPlayback:true, replySignal:replacement.signal });
  active.abort();
  assert.equal(fake.sources[0].stops, 1);
  assert.equal(fake.frames.size, 0);
  await previous;
  await flush();
  assert.equal(fake.sources[1].started, true);
  assert.equal(fake.contexts.length, 1, "targeted cut must not reset the audio context");
  fake.sources[1].onended();
  await next;
  await player.close();
});

test("cut during decode discards the eventual old buffer but leaves the next request usable", async t => {
  const fake = fakeBrowser(t);
  const player = new OrderedAudioPlayback();
  const retired = new AbortController(), replacement = new AbortController();
  const late = Promise.withResolvers();
  fake.decode(() => late.promise);
  const interrupted = player.enqueue(sample, () => assert.fail("retired decoded audio was scheduled"), 1,
    { guardReplyPlayback:true, replySignal:retired.signal });
  const retiredResult = assert.rejects(interrupted, error => error.name === "AbortError");
  await flush();
  retired.abort();
  await retiredResult;
  fake.decode(null);
  const fresh = player.enqueue(sample, undefined, 1, { guardReplyPlayback:true, replySignal:replacement.signal });
  late.resolve({ duration:.5 });
  await flush();
  assert.equal(fake.sources.length, 1);
  assert.equal(fake.sources[0].started, true);
  fake.sources[0].onended();
  await fresh;
  await player.close();
});

test("gesture prepare and first buffer reuse one resume; the already-warm buffer starts without another resume", async t => {
  const fake = fakeBrowser(t,"suspended");
  let unlock, decodeCalls = 0;
  fake.holdResume(context => new Promise(resolve => {
    unlock = () => { context.setState("running"); resolve(); };
  }));
  fake.decode(() => { decodeCalls++; return Promise.resolve({ duration:.5 }); });
  const player = new OrderedAudioPlayback();
  const ready = player.prepare();
  assert.equal(fake.resumes(),1,"resume is immediate in the gesture");
  assert.equal(fake.sources.length,0,"preparation is silent");
  const pending = player.enqueue(sample);
  await flush();
  assert.equal(fake.contexts.length,1);
  assert.equal(fake.resumes(),1,"first clip joins pending preparation");
  assert.equal(decodeCalls,0);
  unlock();
  await ready;
  await flush();
  assert.equal(decodeCalls,1);
  fake.sources[0].onended();
  await pending;
  const next = player.enqueue(sample);
  await flush();
  assert.equal(fake.resumes(),1);
  assert.equal(decodeCalls,2);
  fake.sources[1].onended();
  await next;
  await player.close();
});

test("closed prewarm has no late sound or authority over another context; rejected resume is retryable", async t => {
  const fake = fakeBrowser(t,"suspended");
  const pending = [];
  fake.holdResume(context => new Promise((resolve,reject) => pending.push({
    allow() { if(context.state!=="closed")context.setState("running"); resolve(); }, fail:reject,
  })));
  const player = new OrderedAudioPlayback();
  const old = player.prepare();
  const oldRejection = assert.rejects(old,BrowserAudioInterrupted);
  await player.close();
  const next = player.prepare();
  const nextRejection = assert.rejects(next,/output blocked/);
  pending[0].allow();
  await oldRejection;
  assert.equal(fake.contexts.length,2);
  assert.equal(fake.sources.length,0);
  pending[1].fail(Error("output blocked"));
  await nextRejection;
  const retry = player.enqueue(sample);
  await flush();
  assert.equal(fake.contexts.length,2,"retry uses the current suspended context");
  assert.equal(fake.resumes(),3);
  pending[2].allow();
  await flush();
  assert.equal(fake.sources.length,1);
  fake.sources[0].onended();
  await retry;
  await player.close();
});

test("first graph observation never delays scheduling, ignores malformed frames and retires on a cut", async t => {
  const fake = fakeBrowser(t);
  const oldWorklet = globalThis.AudioWorkletNode;
  const nodes = [], gains = [], markers = [], loads = [], events = [];
  const ready = Promise.withResolvers();
  Object.assign(globalThis.AudioContext.prototype, {
    currentTime: 0, sampleRate: 16_000, baseLatency: .003,
    getOutputTimestamp() { return { contextTime: this.currentTime, performanceTime: 0 }; },
    audioWorklet: { addModule: name => { loads.push(name); return ready.promise; } },
    createGain() {
      const gain = { gain: { value: 1 }, connect() {}, disconnect() { this.closed = true; } };
      gains.push(gain);
      return gain;
    },
  });
  globalThis.AudioWorkletNode = class {
    constructor(_context, name, options) {
      assert.equal(name, "aura-first-reply-graph");
      assert.equal(fake.sources.at(-1).started, true, "optional graph must attach only after source.start");
      assert.equal(events.at(-1), "scheduled", "diagnostic never holds the browser schedule mark");
      this.port = { closed: false, close() { this.closed = true; } };
      this.range = options.processorOptions;
      nodes.push(this);
    }
    connect() {}
    disconnect() { this.closed = true; }
  };
  t.after(() => {
    if (oldWorklet === undefined) delete globalThis.AudioWorkletNode;
    else globalThis.AudioWorkletNode = oldWorklet;
  });

  // Canonical 200 ms owned PCM; not a record or a device input.
  const wave = Buffer.alloc(44 + 6400);
  wave.write("RIFF", 0); wave.writeUInt32LE(wave.length - 8, 4);
  wave.write("WAVEfmt ", 8); wave.writeUInt32LE(16, 16); wave.writeUInt16LE(1, 20); wave.writeUInt16LE(1, 22);
  wave.writeUInt32LE(16000, 24); wave.writeUInt32LE(32000, 28); wave.writeUInt16LE(2, 32); wave.writeUInt16LE(16, 34);
  wave.write("data", 36); wave.writeUInt32LE(6400, 40);
  for (let i = 44; i < wave.length; i += 2) wave.writeInt16LE(500, i);
  fake.decode(() => Promise.resolve({ duration: .2, numberOfChannels: 1 }));
  const player = new OrderedAudioPlayback();
  await player.prepare(true);
  assert.deepEqual(loads, ["/aura-first-reply-graph.js"]);
  const enqueue = () => player.enqueue(new Blob([wave], { type: "audio/wav" }), () => events.push("scheduled"), 1, {
    guardReplyPlayback: true, prefetchNextReply: true, inspectLocalPcm: true, firstAcousticClip: true,
    acousticReplyScope: "only-current-reply", replySignal: new AbortController().signal,
    onGraphSignal: ms => markers.push(ms),
  });
  const unready = enqueue();
  await flush();
  assert.equal(fake.sources[0].started, true);
  assert.equal(nodes.length, 0, "delayed module must not delay playback or invent measurements");
  fake.sources[0].onended();
  await unready;
  ready.resolve();
  await flush();

  const readyClip = enqueue();
  await flush();
  assert.equal(nodes.length, 1);
  assert.equal(gains[0].gain.value, 0);
  const once = nodes[0].port.onmessage;
  once({ data: { frame: nodes[0].range.firstFrame + 800 } });
  once({ data: { frame: nodes[0].range.firstFrame + 1500 } });
  assert.deepEqual(markers, [50]);
  assert.equal(nodes[0].port.closed, true);
  assert.equal(gains[0].closed, true);
  fake.sources[1].onended();
  await readyClip;

  const malformed = enqueue();
  await flush();
  nodes[1].port.onmessage({ data: { frame: nodes[1].range.endFrame } });
  assert.equal(nodes[1].port.closed, true);
  fake.sources[2].onended();
  await malformed;

  const active = enqueue();
  await flush();
  const late = nodes[2].port.onmessage;
  player.cancel();
  await active;
  assert.equal(nodes[2].port.closed, true);
  late({ data: { frame: nodes[2].range.firstFrame + 800 } });
  assert.deepEqual(markers, [50]);
  await player.close();
});
