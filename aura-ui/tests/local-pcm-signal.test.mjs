import { test } from "node:test";
import assert from "node:assert/strict";
import { inspectLocalPcmSignal } from "../src/voice/localPcmSignal.ts";
import { DigitalSilenceReply, OrderedAudioPlayback } from "../src/voice/orderedAudioPlayback.ts";
import { makeCanonicalPcmWav } from "./fixtures/canonical-pcm-wav.mjs";

const inspect = (data, mime = "audio/wav") => inspectLocalPcmSignal(data, mime);

test("only bounded, exact digital-zero is marked silent; retain extremely quiet and brief nonzero samples", () => {
  assert.deepEqual(inspect(makeCanonicalPcmWav(300, () => 0)), { kind: "digital-zero" });
  assert.deepEqual(inspect(makeCanonicalPcmWav(300, () => 1)), { kind: "below-detection" });
  assert.deepEqual(inspect(makeCanonicalPcmWav(300, frame => frame === 600 ? -32768 : 0)), { kind: "below-detection" });
  assert.equal(inspect(makeCanonicalPcmWav(300, () => 0), "audio/mpeg"), null);
  assert.equal(inspect(makeCanonicalPcmWav(8001, () => 0)), null);
});

test("onset is the beginning of sustained digital signal, not elapsed playback time", () => {
  for (const rate of [16_000, 22_050, 48_000]) {
    const data = makeCanonicalPcmWav(500, frame => frame < rate / 4 ? 0 : (frame % 2 ? 300 : -300), rate);
    const raw = Buffer.from(data).toString("base64");
    const result = inspect(data);
    assert.equal(result.kind, "signal");
    assert.ok(Math.abs(result.onsetMs - 250) < 11);
    assert.equal(Buffer.from(data).toString("base64"), raw, "audio content remains unchanged");
  }
});

test("ambiguous headers, empty/truncated, noncanonical and stereo do not qualify for rejection", () => {
  assert.equal(inspect(makeCanonicalPcmWav(0, () => 0)), null);
  const bytes = makeCanonicalPcmWav(300, () => 0);
  assert.equal(inspect(bytes.slice(0, -2)), null);
  for (const [offset, value] of [[4, 0], [8, 0], [16, 18], [20, 3], [22, 2], [24, 2], [28, 4], [32, 4], [34, 8], [36, 0], [40, 0]]) {
    const wrong = bytes.slice(0);
    new DataView(wrong).setUint16(offset, value, true);
    assert.equal(inspect(wrong), null, `unconfirmed field ${offset}`);
  }
});

test("ordered playback with fake Web Audio rejects exact silence scoped only, discloses offset, and never starts canceled decoded data", async t => {
  let starts = 0;
  let decodes = 0;
  let delays = null;
  let beginDecode = null;
  const graph = { connect() {}, disconnect() {} };
  class Context extends EventTarget {
    state = "running";
    destination = graph;
    async decodeAudioData(bytes) {
      decodes++;
      if (delays) {
        beginDecode();
        await delays;
      }
      return { duration: (bytes.byteLength - 44) / 32_000 };
    }
    createAnalyser() { return { ...graph, getFloatTimeDomainData() {}, getByteFrequencyData() {} }; }
    createBufferSource() {
      return { ...graph, playbackRate: {}, start() { starts++; queueMicrotask(() => this.onended?.()); }, stop() {} };
    }
    async close() {}
  }
  const install = (name, value) => {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    t.after(() => original ? Object.defineProperty(globalThis, name, original) : delete globalThis[name]);
  };
  install("AudioContext", Context);
  install("window", new EventTarget());
  install("requestAnimationFrame", () => 1);
  install("cancelAnimationFrame", () => {});
  const player = new OrderedAudioPlayback();
  const waive = frames => new Blob([frames], { type: "audio/wav" });
  const zero = waive(makeCanonicalPcmWav(400, () => 0));
  const quiet = waive(makeCanonicalPcmWav(400, () => 1));
  const lead = waive(makeCanonicalPcmWav(400, frame => frame < 4000 ? 0 : 500));
  const observed = [];
  const scope = { guardReplyPlayback: true, inspectLocalPcm: true };
  const publish = timing => observed.push(timing.estimatedSignalOffsetMs);
  await assert.rejects(player.enqueue(zero, publish, 1, scope), DigitalSilenceReply);
  assert.deepEqual([decodes, starts, observed.length], [0, 0, 0]);
  await player.enqueue(zero, publish);
  await player.enqueue(quiet, publish, 1, scope);
  await player.enqueue(lead, publish, 1, scope);
  assert.deepEqual(observed, [undefined, null, 250]);
  const gate = Promise.withResolvers();
  const entered = Promise.withResolvers();
  delays = gate.promise;
  beginDecode = entered.resolve;
  const cut = new AbortController();
  const pending = player.enqueue(lead, publish, 1, { ...scope, replySignal: cut.signal });
  await entered.promise;
  cut.abort();
  await pending.catch(() => undefined);
  gate.resolve();
  await Promise.resolve();
  assert.equal(starts, 3);
  assert.equal(observed.length, 3);
  await player.close();
});

test("first-reply silence offset cuts only exact hard zeros and retains at least 50 ms headroom", async () => {
  const { safeFirstReplyOffsetMs } = await import("../src/voice/localPcmSignal.ts");
  function offset(duration, toneAt, priorQuietAt, rate = 16000) {
    const data = makeCanonicalPcmWav(duration, frame => frame === priorQuietAt ? 1 : frame >= toneAt ? 1000 : 0, rate);
    const signal = inspectLocalPcmSignal(data, "audio/wav", true);
    return safeFirstReplyOffsetMs(signal, { numberOfChannels: 1, duration: duration / 1000 });
  }
  assert.equal(offset(400, 4000), 200);
  assert.equal(offset(400, 4000, 100), 0, "a single earlier tiny nonzero sample prevents skipping it");
  assert.equal(offset(400, 4000, 2400), 100, "retain earlier quiet speech plus a 50 ms margin");
  assert.equal(offset(400, 1584), 0, "do not adjust a short leading pause");
  assert.equal(offset(2000, 29400, undefined, 22050), 1000, "bounded skip despite a longer exact prefix");
  const valid = inspectLocalPcmSignal(makeCanonicalPcmWav(400, frame => frame >= 4000 ? 1000 : 0), "audio/wav", true);
  assert.equal(safeFirstReplyOffsetMs(valid, { numberOfChannels: 2, duration: .4 }), 0);
  assert.equal(safeFirstReplyOffsetMs(valid, { numberOfChannels: 1, duration: .45 }), 0);
  assert.equal(safeFirstReplyOffsetMs(inspect(makeCanonicalPcmWav(400, frame => frame >= 4000 ? 1000 : 0)),
    { numberOfChannels: 1, duration: .4 }), 0, "unqualified analysis never establishes trim authority");
});
