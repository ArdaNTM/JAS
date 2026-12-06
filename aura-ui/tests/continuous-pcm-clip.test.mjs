import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createContinuousPcmClips, localContinuousWorkletAsset } from "../src/voice/continuousPcmClip.ts";

test("freshly framed independent WAV uses exact mono rate, frame limits and signed PCM", async () => {
  const rate = 48000, clips = createContinuousPcmClips(rate);
  assert.equal(createContinuousPcmClips(96001), null);
  const buffer = new Float32Array(4800).fill(.5);
  buffer[0] = NaN;
  buffer[1] = -2; buffer[2] = 2;
  for (const endFrame of [4800, 9600, 14400]) {
    assert.equal(clips.add({ frames: buffer.buffer, endFrame }, endFrame), true);
  }
  assert.equal(clips.add({ frames: buffer.buffer, endFrame: 14400 }, 14400), false);
  assert.equal(clips.add({ frames: new ArrayBuffer(16), endFrame: 19200 }, 19200), false);
  const blob = clips.clip(4800, 14400), bytes = await blob.arrayBuffer();
  const view = new DataView(bytes);
  assert.equal(blob.type, "audio/wav");
  assert.equal(Buffer.from(bytes, 0, 4).toString(), "RIFF");
  assert.equal(Buffer.from(bytes, 8, 4).toString(), "WAVE");
  assert.equal(view.getUint32(4, true), bytes.byteLength - 8);
  assert.equal(view.getUint16(22, true), 1);
  assert.equal(view.getUint32(24, true), rate);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(view.getUint32(40, true), 19200);
  assert.equal(view.getInt16(44, true), 0);
  assert.equal(view.getInt16(46, true), -32768);
  assert.equal(view.getInt16(48, true), 32767);
  assert.equal(view.getInt16(50, true), 16384);
  // A discontinuity must not splice an earlier speech payload into this turn.
  assert.equal(clips.add({ frames: buffer.buffer, endFrame: 28800 }, 28800), true);
  assert.equal(clips.clip(0, 20000), null);
  assert.equal(clips.clip(22000, 30000), null); // Missing detected onset, not just pre-roll.
  assert.ok(clips.clip(22000, 30000, 24000)); // Optional pre-roll plus sub-block tail.
  assert.equal(clips.clip(24000, 33601), null); // More than one missing trailing block.
  assert.equal(clips.add({ frames: buffer.buffer, endFrame: 24000 }, 28800), false);
  for (let i = 7; i <= 108; i++) clips.add({ frames: buffer.buffer, endFrame: i * 4800 }, i * 4800);
  assert.equal(clips.clip(28800, 28801), null);
  clips.clear();
  assert.equal(clips.clip(0, 1), null);
});

test("production worklet emits mono frames at the audio device sample clock with no replay", () => {
  const processors = new Map();
  const messages = [];
  const scope = {
    Float32Array,
    sampleRate: 16000,
    currentFrame: 0,
    AudioWorkletProcessor: class { port = { postMessage: (data, transfers) => messages.push([data, transfers]) }; },
    registerProcessor(name, ctor) { processors.set(name, ctor); },
  };
  runInNewContext(readFileSync(new URL("../public/aura-pcm-worklet.js", import.meta.url), "utf8"), scope);
  assert.deepEqual([...processors.keys()], ["aura-pcm-processor", "aura-continuous-pcm"]);
  const worklet = new (processors.get("aura-continuous-pcm"))();
  const output = new Float32Array(128);
  const inputs = [[new Float32Array(128).fill(.125), new Float32Array(128).fill(1)]];
  for (let frame = 0; frame < 3200; frame += 128) {
    scope.currentFrame = frame;
    output.fill(.75);
    assert.equal(worklet.process(inputs, [[output]]), true);
  }
  assert.deepEqual(messages.map(x => x[0].endFrame), [1600, 3200]);
  assert.ok(messages.every(([data, transfers]) => data.frames === transfers[0] && new Float32Array(data.frames).every(value => value === .125)));
  assert.ok(output.every(x => x === 0));
});


test("worklet module stays on the loopback app origin; packaged file keeps the legacy flow", () => {
  for (const href of ["http://127.0.0.1:5173/", "http://127.0.0.1:5173/?auraHud=1", "http://127.0.0.1:5173/index.html"]) {
    assert.equal(localContinuousWorkletAsset({ href }), "http://127.0.0.1:5173/aura-pcm-worklet.js");
  }
  for (const href of ["file:///D:/AURA/UI/dist/index.html", "https://example.test/", "http://127.0.0.1@example.test/", "http://someone@127.0.0.1:5173/", "about:blank"]) {
    assert.equal(localContinuousWorkletAsset({ href }), null);
  }
  assert.equal(localContinuousWorkletAsset(undefined), null);
  const main = readFileSync(new URL("../electron-main.cjs", import.meta.url), "utf8");
  assert.match(main, /loadFile\([\s\S]*?"dist",[\s\S]*?"index.html"/);
  assert.match(main, /127\.0\.0\.1:5173\/\?auraHud=1/);
});
