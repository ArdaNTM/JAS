import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LOCAL_STT_CORPUS, LOCAL_STT_FIXTURE, measureLocalStt } from "../src/voice/localSttBenchmark.ts";

function wave() {
  const bytes = Buffer.alloc(46);
  bytes.write("RIFF");
  bytes.writeUInt32LE(38, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(16000, 24);
  bytes.writeUInt32LE(32000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(2, 40);
  return { mime_type: "audio/wav", audio_base64: bytes.toString("base64") };
}

test("fixed Turkish phrase is synthesized once; recognition returns only timing and aggregate recognition counts", async () => {
  const signal = new AbortController().signal;
  const times = [10, 112, 200, 264, 325, 360];
  let synthesis = 0, calls = 0;
  const result = await measureLocalStt({
    signal, now: () => times.shift(),
    synthesize: async (text, abort) => {
      assert.equal(text, LOCAL_STT_FIXTURE);
      assert.equal(abort, signal);
      synthesis++;
      return wave();
    },
    transcribe: async (asset, abort) => {
      assert.deepEqual(asset, wave());
      assert.equal(abort, signal);
      return { language: "tr", text: ["BUGÜN HAVA DURUMU NASIL?", "Bakın hava durumu nasıl", LOCAL_STT_FIXTURE][calls++] };
    },
  });
  assert.equal(synthesis, 1);
  assert.equal(calls, 3);
  assert.deepEqual(result, { firstRequestMs: 102, followingRequestMs: [64, 35], exactMatches: 2, wordErrors: 1, referenceWords: 12 });
});

test("bad audio never reaches recognition; cancellation does not enqueue more work", async () => {
  const controller = new AbortController();
  const signal = controller.signal;
  let calls = 0;
  await assert.rejects(() => measureLocalStt({ signal, synthesize: async () => ({ ...wave(), mime_type: "audio/ogg" }),
    transcribe: async () => { calls++; return { text: "", language: "tr" }; } }));
  assert.equal(calls, 0);
  await assert.rejects(() => measureLocalStt({ signal, synthesize: async () => wave(),
    transcribe: async () => { calls++; controller.abort(); return { text: LOCAL_STT_FIXTURE, language: "tr" }; } }));
  assert.equal(calls, 1);
});

test("readiness UI initiates STT explicitly without capture, playback, persistence or rendering text", () => {
  const source = readFileSync(new URL("../src/components/LocalTtsBenchmark.tsx", import.meta.url), "utf8");
  assert.match(source, /onClick=\{\(\) => void measure\("stt"\)\}/);
  assert.match(source, /exactMatches/);
  assert.doesNotMatch(source, /getUserMedia|createObjectURL|new Audio|localStorage|\.play\(|result\.text/);
});

test("Turkish word edit rate includes deletions and insertions without keeping text", async () => {
  const predicted = ["", "bugün bugün hava durumu nasıl", "yarın şöyle bir şey söylesem acaba beni tanır mı"];
  const result = await measureLocalStt({
    signal: new AbortController().signal,
    now: () => 0,
    synthesize: async () => wave(),
    transcribe: async () => ({ text: predicted.shift(), language: "tr" }),
  });
  assert.deepEqual(result, { firstRequestMs: 0, followingRequestMs: [0, 0],
    exactMatches: 0, wordErrors: 14, referenceWords: 12 });
});

test("corpus sends three distinct fixed phrases serially, returns aggregate Turkish metrics", async () => {
  const calls = [];
  let current = null;
  const result = await measureLocalStt({
    profile: "corpus", signal: new AbortController().signal, now: () => 0,
    synthesize: async phrase => {
      assert.equal(current, null);
      calls.push(phrase);
      current = phrase;
      return wave();
    },
    transcribe: async () => {
      const text = current.toLocaleUpperCase("tr");
      current = null;
      return { language: "tr", text };
    },
  });
  assert.deepEqual(calls, [...LOCAL_STT_CORPUS]);
  assert.equal(new Set(calls).size, 3);
  assert.deepEqual(result, { firstRequestMs: 0, followingRequestMs: [0, 0],
    exactMatches: 3, wordErrors: 0, referenceWords: 13 });
});

test("corpus abort stops synthesis and recognition of further phrases", async () => {
  const controller = new AbortController();
  const synthesized = [];
  await assert.rejects(() => measureLocalStt({
    profile: "corpus", signal: controller.signal,
    synthesize: async phrase => { synthesized.push(phrase); return wave(); },
    transcribe: async () => { controller.abort(); return { language: "tr", text: "" }; },
  }), { name: "AbortError" });
  assert.deepEqual(synthesized, [LOCAL_STT_FIXTURE]);
});
