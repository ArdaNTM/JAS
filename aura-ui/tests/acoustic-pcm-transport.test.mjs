import test from "node:test";
import assert from "node:assert/strict";
import { checkedPcmBatch, orderedAcousticPcmTransport, pcmWireFrame } from "../src/voice/acousticPcmTransport.ts";

const frame = (receivedAt, end = false, epoch = 0, index = receivedAt) => ({
  frames: new Float32Array(1600).buffer, end, receivedAt, epoch, index, possiblePlaybackEcho: false,
});
const tick = () => new Promise(resolve => setImmediate(resolve));

test("idle PCM is sent immediately; only queued same-epoch frames are coalesced up to a final", async () => {
  const turns = [], release = [];
  let now = 0;
  const queue = orderedAcousticPcmTransport({ maxBatch: 3, isCurrent: () => true, now: () => now,
    onFault: assert.fail, send: rows => new Promise(resolve => { turns.push(rows.map(x => x.index)); release.push(resolve); }),
  });
  for (const [end, epoch] of [[false, 0], [false, 0], [true, 0], [false, 0], [false, 1], [true, 1]]) {
    now += 100;
    queue.push(frame(now, end, epoch));
  }
  assert.deepEqual(turns, [[100]]);
  for (let i = 0; i < 4; i++) { release.shift()(); await tick(); }
  assert.deepEqual(turns, [[100], [200, 300], [400], [500, 600]]);
});

test("requires all exact-boundary results from same session before delivering any row", () => {
  const sent = [frame(0), frame(100, true)];
  const valid = [{ complete: false, wake_detected: true, listening: true, transcript: "" },
    { complete: true, wake_detected: false, listening: true, transcript: "Evet." }];
  assert.deepEqual(checkedPcmBatch({ session_id: "local", frames: valid }, "local", sent), valid);
  for (const rows of [[valid[1], valid[0]], [valid[0]], [{ ...valid[0], transcript: "gizli ara metin" }, valid[1]]]) {
    assert.equal(checkedPcmBatch({ session_id: "local", frames: rows }, "local", sent), null);
  }
  assert.equal(checkedPcmBatch({ session_id: "foreign", frames: valid }, "local", sent), null);
  assert.equal(Buffer.from(pcmWireFrame(sent[0]).pcm_base64, "base64").length, 6400);
});

test("virtual delay A/B: 36 100ms frames with 170ms fixed return, batching drains every frame: serial retires", async () => {
  async function simulate(maxBatch) {
    let now = 0, active = true;
    const queued = [], sent = [], received = [];
    const queue = orderedAcousticPcmTransport({ maxBatch, now: () => now, isCurrent: () => active,
      onFault() { active = false; }, send: batch => new Promise(resolve => {
        sent.push(batch.map(row => row.index));
        queued.push({ at: now + 170, finish: () => { received.push(...batch.map(row => row.index)); resolve(); } });
      }),
    });
    for (; now < 6000; now += 10) {
      if (now % 100 === 0 && now < 3600 && active) queue.push(frame(now, now === 3500, 0, now / 100));
      if (queued[0]?.at <= now) { queued.shift().finish(); await Promise.resolve(); }
    }
    return { active, sent, received };
  }
  const offered = await simulate(3);
  assert.equal(offered.active, true);
  assert.deepEqual(offered.received, Array.from({ length: 36 }, (_, i) => i));
  assert.ok(offered.sent.length < 25);
  const old = await simulate(1);
  assert.equal(old.active, false);
  assert.ok(old.received.length < 36);
});
