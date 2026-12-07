import test from "node:test";
import assert from "node:assert/strict";
import { mountVoice, flush } from "./local-voice-hook-fixture.mjs";

test("local reply measures delivery preparation before the queue and retires the measurement with its ticket", async () => {
  let now = 100;
  const ui = mountVoice({ clock: { now: () => now }, BlobType: class extends Blob {
    constructor(...args) { super(...args); now += 3; }
  } });
  try {
    ui.stream.onopen();
    await ui.render().start();
    await ui.render().speak("İlk Türkçe yanıt");
    ui.event(ui.speaks()[0].body);
    assert.equal(ui.render().deliveryAudioPreparationMs, null, "never claim readiness before scheduling");
    const timing = { waitForPreviousMs: 21, prepareBufferMs: 8, scheduleBufferMs: 1 };
    now = 150;
    ui.buffers[0].scheduled(timing);
    assert.equal(ui.render().deliveryAudioPreparationMs, 6);
    assert.deepEqual(ui.render().browserAudioScheduling, timing);
    assert.equal(ui.requests.find(req => req.path.endsWith("/latency")).body.milliseconds, 50);

    await ui.render().speak("Bozuk sonraki yanıt");
    ui.event({ ...ui.speaks()[1].body, audio_base64: "" });
    assert.equal(ui.render().deliveryAudioPreparationMs, 6, "a malformed later reply does not erase the active timing");
    assert.equal(ui.buffers.length, 1);
    ui.stream.onerror();
    assert.equal(ui.render().deliveryAudioPreparationMs, null);
    ui.buffers[0].scheduled(timing); // Delayed callback from the closed connection.
    assert.equal(ui.render().deliveryAudioPreparationMs, null);
    assert.deepEqual(ui.capture(), [1, 0, 0]);
    ui.buffers[0].resolve();
    await flush();
  } finally { ui.dispose(); }
});
