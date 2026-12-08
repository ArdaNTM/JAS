import test from "node:test";
import assert from "node:assert/strict";
import { mountVoice, flush } from "./local-voice-hook-fixture.mjs";

test("actual local voice event path rejects bad replies without disturbing the audio already playing", async () => {
  const ui = mountVoice();
  try {
    ui.stream.onopen();
    await ui.render().start();
    assert.equal(await ui.render().speak("İlk Türkçe yanıt"), true);
    ui.event(ui.speaks()[0].body);
    assert.equal(ui.buffers.length, 1);
    const timing = { waitForPreviousMs: 7, prepareBufferMs: 3, scheduleBufferMs: 1 };
    ui.buffers[0].scheduled(timing);
    await flush();
    assert.equal(ui.render().speaking, true);
    assert.deepEqual(ui.render().browserAudioScheduling, timing);

    const states = [...ui.states];
    for (const raw of ["null", "[]", "{", '{"event":"SpeechAudioReady","data":[]}']) ui.rawEvent(raw);
    assert.deepEqual(ui.states, states);
    for (const bad of [null, "", "!!!!", "YQ== ", "A".repeat(16_000_004)]) {
      assert.equal(await ui.render().speak("Eksik ses yanıtı"), true);
      const request = ui.speaks().at(-1).body;
      ui.event({ ...request, audio_base64: bad });
      ui.event(request); // A corrupt correlated delivery cannot replay this ticket.
    }
    assert.equal(ui.buffers.length, 1);
    assert.match(ui.render().message, /ses verisi okunamadı.*Yanıt metni açık kalır/u);
    assert.deepEqual(ui.states, states);
    assert.equal(ui.render().speaking, true);
    assert.deepEqual(ui.render().browserAudioScheduling, timing);
    assert.equal(ui.cancelCount(), 0);

    ui.buffers[0].resolve();
    await flush();
    assert.equal(ui.render().speaking, false);
    assert.equal(await ui.render().speak("Sonraki Türkçe yanıt"), true);
    ui.event(ui.speaks().at(-1).body);
    assert.equal(ui.buffers.length, 2);
    assert.equal(ui.buffers[1].eligible(), true);
    assert.deepEqual(ui.capture(), [1, 0, 0]);
    ui.buffers[1].resolve();
    await flush();
  } finally { ui.dispose(); }
});


test("actual event handler requests one decode lookahead only in a live conversation", async () => {
  for (const acoustic of [false, true]) {
    const ui = mountVoice({ sherpa: acoustic, acousticConversation: acoustic, echoCancellation: acoustic });
    try {
      ui.stream.onopen();
      if (acoustic) await ui.render().startAcousticConversation();
      else await ui.render().start();
      assert.equal(await ui.render().speak("Yerel Türkçe test yanıtı"), true);
      ui.event(ui.speaks().at(-1).body);
      assert.equal(ui.buffers.length, 1);
      assert.equal(ui.buffers[0].prefetchNextReply, acoustic);
      ui.buffers[0].resolve();
      await flush();
    } finally { ui.dispose(); }
  }
});
