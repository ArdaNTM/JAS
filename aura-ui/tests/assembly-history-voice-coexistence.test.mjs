import test from "node:test";
import assert from "node:assert/strict";
import { checkPrimitivePortableAssembly } from "../benchmarks/primitive-assembly-evidence.mjs";
import { mountVoice, flush } from "./local-voice-hook-fixture.mjs";

test("restoring and undoing a reviewed assembly survive a malformed later local voice reply", async () => {
  const voice = mountVoice();
  const timing = { waitForPreviousMs: 4, prepareBufferMs: 3, scheduleBufferMs: 1 };
  try {
    voice.stream.onopen();
    await voice.render().start();
    const sessionId = voice.render().sessionId;
    assert.ok(sessionId);
    assert.equal(await voice.render().speak("Kompozisyon incelemeye hazır."), true);
    voice.event(voice.speaks()[0].body);
    assert.equal(voice.buffers.length, 1);
    voice.buffers[0].scheduled(timing);
    await flush();
    assert.equal(voice.render().speaking, true);
    const result = await checkPrimitivePortableAssembly({
      async beforeRestore() {
        assert.equal(await voice.render().speak("Bu yanıtın sesi eksik."), true);
        const invalid = voice.speaks()[1].body;
        voice.event({ ...invalid, audio_base64: "" });
        voice.event(invalid);
        assert.equal(voice.buffers.length, 1);
        assert.match(voice.render().message, /Yanıt metni açık kalır/u);
        assert.deepEqual(voice.render().browserAudioScheduling, timing);
      },
      async afterRestore() {
        voice.buffers[0].resolve();
        await flush();
        assert.equal(await voice.render().speak("Model onayla geri yüklendi."), true);
        const current = voice.speaks()[2].body;
        assert.equal(current.session_id, sessionId);
        voice.event(current);
        assert.equal(voice.buffers.length, 2);
        assert.equal(voice.buffers[1].eligible(), true);
      },
    });
    assert.deepEqual([result.restoredParts, result.undoneParts], [4, 3]);
    assert.deepEqual(result.mirroredCenter, [-37.6, 13, -4.25]);
    assert.deepEqual(voice.capture(), [1, 0, 0]);
    voice.buffers[1].resolve();
    await flush();
  } finally { voice.dispose(); }
});
