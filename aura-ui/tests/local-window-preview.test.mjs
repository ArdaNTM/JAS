import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { captureWindowPreview, fitWindowFrame } from "../src/vision/localWindowPreview.ts";

function fakeStream(surface, withAudio = false) {
  const calls = { videoStops: 0, audioStops: 0, samples: 0 };
  const display = { getSettings: () => ({ displaySurface: surface }), stop: () => { calls.videoStops++; } };
  const audio = { stop: () => { calls.audioStops++; } };
  const stream = { getVideoTracks: () => [display], getAudioTracks: () => withAudio ? [audio] : [],
    getTracks: () => withAudio ? [display, audio] : [display] };
  return { stream, calls };
}

test("single window, no requested audio, and tracks stop after exactly one sample", async () => {
  const { stream, calls } = fakeStream("window");
  const frame = { width: 320, height: 200 };
  const output = await captureWindowPreview(async options => {
    assert.deepEqual(options, { video: { displaySurface: "window" }, audio: false });
    return stream;
  }, new AbortController().signal, async (_source, signal) => {
    assert.equal(signal.aborted, false);
    calls.samples++;
    return frame;
  });
  assert.equal(output, frame);
  assert.deepEqual(calls, { videoStops: 1, audioStops: 0, samples: 1 });
});

test("rejects monitor, browser tab, unknown surface and unexpected audio without sampling", async () => {
  for (const [surface, withAudio] of [["monitor", false], ["browser", false], [undefined, false], ["window", true]]) {
    const { stream, calls } = fakeStream(surface, withAudio);
    await assert.rejects(captureWindowPreview(async () => stream, new AbortController().signal, async () => {
      calls.samples++;
    }), /uygulama penceresi/);
    assert.deepEqual(calls, { videoStops: 1, audioStops: Number(withAudio), samples: 0 });
  }
});

test("a late browser picker result after cancellation releases all tracks without reading pixels", async () => {
  const { stream, calls } = fakeStream("window");
  const controller = new AbortController();
  const result = captureWindowPreview(async () => { controller.abort(); return stream; },
    controller.signal, async () => { calls.samples++; });
  await assert.rejects(result, { name: "AbortError" });
  assert.deepEqual(calls, { videoStops: 1, audioStops: 0, samples: 0 });
});

test("sampling errors still release the stream and frame size is bounded", async () => {
  const { stream, calls } = fakeStream("window");
  await assert.rejects(captureWindowPreview(async () => stream, new AbortController().signal,
    async () => { throw new Error("no frame"); }), /no frame/);
  assert.equal(calls.videoStops, 1);
  assert.deepEqual(fitWindowFrame(1920, 1080), { width: 1280, height: 720 });
  assert.deepEqual(fitWindowFrame(400, 800), { width: 400, height: 800 });
  assert.throws(() => fitWindowFrame(0, 10), /boyut/);
});

test("preview UI exposes only opt-in capture and canvas drawing, not network or file access", () => {
  const src = readFileSync(new URL("../src/components/LocalWindowPreview.tsx", import.meta.url), "utf8");
  assert.match(src, /\|\| !consent\) return/);
  assert.match(src, /onClick=\{\(\) => void pickWindow\(\)\}/);
  assert.doesNotMatch(src, /\bfetch\(|localStorage|download|toDataURL|getUserMedia/);
});
