import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LOCAL_TTS_FIXTURE, measureLocalTts } from "../src/voice/localTtsBenchmark.ts";

function wave() {
  const buffer = Buffer.alloc(46);
  buffer.write("RIFF");
  buffer.writeUInt32LE(38, 4);
  buffer.write("WAVEfmt ", 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(16000, 24);
  buffer.writeUInt32LE(32000, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(2, 40);
  return { mime_type: "audio/wav", audio_base64: buffer.toString("base64") };
}

test("three sequential fixed samples provide first and warm request timings only", async () => {
  const controller = new AbortController(), times = [10, 274, 300, 363, 400, 460];
  let calls = 0;
  const result = await measureLocalTts({ signal: controller.signal, now: () => times.shift(), synthesize: async (text, signal) => {
    assert.equal(text, LOCAL_TTS_FIXTURE);
    assert.equal(signal, controller.signal);
    calls++;
    return wave();
  }});
  assert.equal(calls, 3);
  assert.deepEqual(result, { firstRequestMs: 264, followingRequestMs: [63, 60] });
});

test("cancelled or invalid audio never continues the benchmark", async () => {
  for (const stop of ["abort", "bad-wav"]) {
    const controller = new AbortController();
    let calls = 0;
    await assert.rejects(measureLocalTts({ signal: controller.signal, synthesize: async () => {
      calls++;
      if (stop === "abort") controller.abort();
      return stop === "abort" ? wave() : { ...wave(), audio_base64: btoa("x".repeat(46)) };
    }}));
    assert.equal(calls, 1);
  }
});

test("benchmark has an explicit local synthesis action with no capture or playback sinks", () => {
  const ui = readFileSync(new URL("../src/components/LocalTtsBenchmark.tsx", import.meta.url), "utf8");
  const api = readFileSync(new URL("../src/api/client.ts", import.meta.url), "utf8");
  assert.match(ui, /onClick=\{\(\) => void measure\(\)\}/);
  assert.match(ui, /tts.provider !== "piper"/);
  assert.doesNotMatch(ui, /getUserMedia|createObjectURL|new Audio|localStorage|\.play\(/);
  assert.match(api, /"\/api\/speech\/synthesize"/);
});
