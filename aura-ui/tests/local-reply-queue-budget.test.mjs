import test from "node:test";
import assert from "node:assert/strict";
import { mountVoice, flush } from "./local-voice-hook-fixture.mjs";

const timing = { waitForPreviousMs: 21, prepareBufferMs: 8, scheduleBufferMs: 1 };

async function send(ui, audio_base64) {
  assert.equal(await ui.render().speak("Yerel Türkçe yanıt"), true);
  const ticket = ui.speaks().at(-1).body;
  ui.event({ ...ticket, audio_base64, mime_type: "audio/wav" });
  return ticket;
}

test("actual local reply hook caps queued parts before allocating audio and keeps current playback", async () => {
  let allocations = 0;
  const ui = mountVoice({ BlobType: class extends Blob {
    constructor(...args) { super(...args); allocations++; assert.equal(this.type, "audio/wav"); }
  } });
  try {
    ui.stream.onopen();
    await ui.render().start();
    await send(ui, "YQ==");
    ui.buffers[0].scheduled(timing);
    for (let i = 1; i < 12; i++) await send(ui, "YQ==");
    const skipped = await send(ui, "YQ==");
    assert.equal(allocations, 12);
    assert.equal(ui.buffers.length, 12);
    assert.match(ui.render().message, /Ses sırası dolu.*yanıt metni açık kalır/u);
    assert.deepEqual(ui.render().browserAudioScheduling, timing);
    assert.equal(ui.render().speaking, true);
    assert.equal(ui.cancelCount(), 0);
    ui.buffers[0].resolve();
    await flush();
    ui.event(skipped);
    assert.equal(allocations, 12, "skipped ticket cannot re-enter");
    await send(ui, "YQ==");
    assert.equal(allocations, 13);
    ui.stream.onerror();
    ui.stream.onopen();
    for (let i = 0; i < 12; i++) await send(ui, "YQ==");
    assert.equal(allocations, 25);
    for (const b of ui.buffers.slice(1, 13)) {
      assert.equal(b.eligible(), false);
      b.resolve();
    }
    await flush();
    await send(ui, "YQ==");
    assert.equal(allocations, 25, "retired completions do not give the new queue extra space");
    assert.deepEqual(ui.capture(), [1, 0, 0]);
  } finally { ui.dispose(); }
});

test("encoded budget blocks a valid large reply before allocation and releases after decode failure", async () => {
  const allocations = [];
  const ui = mountVoice({ BlobType: class extends Blob {
    constructor(...args) { super(...args); allocations.push(this.size); }
  } });
  try {
    ui.stream.onopen();
    await ui.render().start();
    const large = "A".repeat(12_000_004);
    await send(ui, large);
    await send(ui, large);
    assert.deepEqual(allocations, [9_000_003]);
    assert.match(ui.render().message, /Ses sırası dolu/u);
    ui.buffers[0].reject(new Error("sentetik çözme hatası"));
    await flush();
    assert.match(ui.render().message, /tarayıcıda oynatılamadı/u);
    await send(ui, large);
    assert.deepEqual(allocations, [9_000_003, 9_000_003]);
  } finally { ui.dispose(); }
});
