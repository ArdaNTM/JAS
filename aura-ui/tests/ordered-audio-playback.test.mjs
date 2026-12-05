import test from "node:test";
import assert from "node:assert/strict";
import { OrderedAudioPlayback } from "../src/voice/orderedAudioPlayback.ts";

function fakeBrowser(t) {
  const sources = [], analysers = [], frames = new Map(), energies = [], contexts = [];
  let decodeHook, failNext = false, frameId = 0;
  const old = Object.fromEntries(["AudioContext", "window", "requestAnimationFrame", "cancelAnimationFrame"].map(k => [k, globalThis[k]]));
  globalThis.window = { dispatchEvent(event) { if (event.type === "aura:audio-energy") energies.push(event.detail); } };
  globalThis.requestAnimationFrame = callback => frames.set(++frameId, callback) && frameId;
  globalThis.cancelAnimationFrame = id => frames.delete(id);
  globalThis.AudioContext = class {
    state = "running";
    destination = {};
    constructor() { contexts.push(this); }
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
