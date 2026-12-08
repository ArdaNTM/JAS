import test from "node:test";
import assert from "node:assert/strict";
import { mountVoice, flush } from "./local-voice-hook-fixture.mjs";
import { createHeadsetConversationInterlock, headsetEndSilenceMs, isHeadsetLoopback } from "../src/voice/headsetConversation.ts";

test("playback interlock rejects short energy, suspended frames and clipped mic spikes", () => {
  const update = createHeadsetConversationInterlock();
  for (const [t, rms] of [[0, 0.3], [60, 0.01], [4_000, 0.3], [4_050, 0.98], [4_100, 0.05]]) {
    assert.deepEqual(update(t, rms, true, 0.018), { suppress: true, interrupt: false });
  }
  assert.equal(update(4_180, 0.018, false, 0.018).suppress, true);
  for (let t = 4_230; t < 4_680; t += 50) assert.equal(update(t, 0, false, 0.018).suppress, true);
  assert.equal(update(4_680, 0, false, 0.018).suppress, false);
  assert.equal(headsetEndSilenceMs(550), 500);
  assert.equal(headsetEndSilenceMs(2_050), 700);
  assert.equal(isHeadsetLoopback("http://[::1]:5195", "/"), true);
  assert.equal(isHeadsetLoopback("http://127.0.0.1:5195", "//remote.example"), false);
});

test("actual local voice hook denies nonloopback and retires a mic without verified echo cancellation", async () => {
  for (const [location, capture] of [["https://aura.example", [0, 0, 0]], ["http://localhost:5195", [1, 1, 0]]]) {
    const ui = mountVoice({ localConversation: true, location });
    try {
      ui.stream.onopen();
      await ui.render().start(false, true, true);
      assert.equal(ui.render().active, false);
      assert.deepEqual(ui.capture(), capture);
      assert.match(ui.render().message, /yerel sohbet|yankı engelleme/u);
    } finally { ui.dispose(); }
  }
});

test("actual hook cancels output on sustained speech, retains mic, drops overlap and gates the next turn", async () => {
  let now = 0;
  const turns = [];
  const ui = mountVoice({ localConversation: true, echoCancellation: true, clock: { now: () => now },
    onTranscript: (...args) => turns.push(args) });
  const ends = path => ui.requests.filter(req => req.path.endsWith(path));
  const frame = (ms, rms) => { now += ms; ui.microphoneFrame(rms); };
  try {
    ui.stream.onopen();
    await ui.render().start(false, true, true);
    assert.deepEqual(ui.capture(), [1, 0, 0]);
    assert.equal(await ui.render().speak("AURA sesli yanıtı"), true);
    ui.event(ui.speaks()[0].body);
    ui.buffers[0].scheduled(null);
    frame(20, 0.12); frame(40, 0); // brief spike cannot cancel
    assert.equal(ends("/interrupt").length, 0);
    for (let i = 0; i < 6; i++) frame(40, 0.15);
    assert.equal(ends("/interrupt").length, 1);
    assert.equal(ui.buffers[0].eligible(), false);
    assert.equal(ui.render().speaking, false);
    assert.deepEqual(ui.capture(), [1, 0, 0]);
    for (let i = 0; i < 8; i++) frame(50, 0.1); // overlap is not recorded
    assert.equal(ui.recorders.length, 0);
    assert.equal(ends("/audio").length, 0);
    for (let i = 0; i < 10; i++) frame(50, 0);
    for (const [recognized, expected] of [["Abimle Hey AURA hakkında konuştum", 0], ["Hey AURA, ışığı tarif et", 1]]) {
      const result = ui.holdRecognition();
      frame(40, 0.08);
      ui.recorders.at(-1).ondataavailable({ data: new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])]) });
      for (let i = 0; i < 9; i++) frame(50, 0);
      assert.equal(ends("/audio").length, expected);
      frame(50, 0);
      await flush();
      result.resolve(recognized);
      await flush();
      assert.equal(turns.length, expected);
    }
    assert.deepEqual(turns, [["ışığı tarif et", true]]);
    assert.equal(ui.render().captureTiming?.endDetectionMs, 500);
    await ui.render().stop();
    assert.deepEqual(ui.capture(), [1, 1, 1]);
  } finally { ui.dispose(); }
});

test("a suspended capture is discarded, not submitted as if silence ended a turn", async () => {
  let now = 0;
  const ui = mountVoice({ localConversation: true, echoCancellation: true, clock: { now: () => now } });
  try {
    ui.stream.onopen();
    await ui.render().start(false, true, true);
    ui.microphoneFrame(0.1);
    ui.recorders[0].ondataavailable({ data: new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])]) });
    now = 8_000;
    ui.microphoneFrame(0);
    await flush();
    assert.equal(ui.recorders[0].state, "inactive");
    assert.equal(ui.requests.filter(req => req.path.endsWith("/audio")).length, 0);
    assert.deepEqual(ui.capture(), [1, 0, 0]);
  } finally { ui.dispose(); }
});
