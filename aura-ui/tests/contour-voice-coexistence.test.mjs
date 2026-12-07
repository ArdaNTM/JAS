import test from "node:test";
import assert from "node:assert/strict";
import { LOCAL_REPLY_ACK_DEADLINE_MS } from "../src/voice/localReplyDispatch.ts";
import { checkContourRetiredExport } from "../benchmarks/contour-project-guard-evidence.mjs";
import { mountVoice, flush } from "./local-voice-hook-fixture.mjs";

test("expired conversational audio and a retired contour export cannot reach the two active surfaces", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const voice = mountVoice();
  voice.stream.onopen();
  await voice.render().start();
  const sessionId = voice.render().sessionId;
  assert.ok(sessionId);
  const oldPost = voice.holdNextPost();
  const failed = assert.rejects(voice.render().speak("Gecikecek açıklama"), /Yanıt metni açık kalır/u);
  const oldRequest = voice.speaks()[0];
  try {
    const events = [];
    const result = await checkContourRetiredExport({
      async whileOriginalPending() {
        t.mock.timers.tick(LOCAL_REPLY_ACK_DEADLINE_MS);
        assert.equal(oldRequest.signal.aborted, true);
        voice.event(oldRequest.body);
        await failed;
        assert.equal(voice.buffers.length, 0);
        events.push("ses zaman aşımı");
      },
      async beforeNewDownload() {
        assert.equal(await voice.render().speak("Yeni kontur hazır"), true);
        const request = voice.speaks()[1];
        assert.equal(request.body.session_id, sessionId);
        assert.notEqual(request.body.speech_request_id, oldRequest.body.speech_request_id);
        voice.event(request.body);
        assert.equal(voice.buffers.length, 1);
        assert.equal(voice.buffers[0].eligible(), true);
        events.push("yalnız yeni ses");
      },
    });
    oldPost.resolve();
    voice.event(oldRequest.body);
    assert.equal(voice.buffers.length, 1);
    assert.deepEqual(events, ["ses zaman aşımı", "yalnız yeni ses"]);
    assert.deepEqual(voice.capture(), [1, 0, 0]);
    assert.deepEqual(result, { staleDownloadRejected: true, savedCopies: 1, reopenedGlbMm: [45, 24, 6] });
    voice.buffers[0].resolve();
    await flush();
  } finally {
    oldPost.resolve();
    voice.dispose();
  }
});
