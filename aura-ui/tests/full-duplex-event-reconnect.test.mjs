import test from "node:test";
import assert from "node:assert/strict";
import { LOCAL_REPLY_ACK_DEADLINE_MS } from "../src/voice/localReplyDispatch.ts";
import { mountVoice, flush } from "./local-voice-hook-fixture.mjs";

test("actual local voice hook discards queued and waiting audio on transport loss and accepts only new synthesis after reconnect", async () => {
  const ui = mountVoice();
  ui.stream.onerror();
  assert.match(ui.render().message, /yerel olay akışına bağlanılamadı/u);
  ui.stream.onopen();
  assert.match(ui.render().message, /Ses oturumunu başlatabilirsin/u);
  await ui.render().start();
  const id = ui.render().sessionId;
  assert.ok(id);
  assert.deepEqual(ui.capture(), [1, 0, 0]);

  assert.equal(await ui.render().speak("Tarayıcıdaki ses"), true);
  ui.event(ui.speaks()[0].body);
  assert.equal(ui.buffers.length, 1);
  assert.equal(ui.buffers[0].eligible(), true);
  ui.buffers[0].scheduled({ acceptedAtMs: 1 });
  await flush();
  assert.equal(ui.render().speaking, true);

  const delayed = ui.holdNextPost();
  const old = ui.render().speak("Sentezi henüz bitmeyen ses");
  const waiting = ui.speaks()[1].body;
  ui.stream.onerror();
  ui.stream.onerror(); // Browser retry events must not stop the player again.
  assert.equal(ui.cancelCount(), 1);
  assert.equal(ui.render().eventConnected, false);
  assert.equal(ui.render().speaking, false);
  assert.equal(ui.render().browserAudioScheduling, null);
  assert.match(ui.render().message, /Bekleyen sesler iptal edildi; mikrofon oturumu açık/u);
  assert.equal(ui.buffers[0].eligible(), false);
  assert.equal(await ui.render().speak("Bağlantı yokken"), false);
  assert.equal(ui.speaks().length, 2);
  ui.event(waiting);
  assert.equal(ui.buffers.length, 1);
  assert.deepEqual(ui.capture(), [1, 0, 0]);
  assert.equal(ui.render().sessionId, id);
  assert.equal(ui.requests.some(entry => entry.path.endsWith("/interrupt") || entry.method === "DELETE"), false);

  ui.stream.onopen();
  assert.equal(ui.render().eventConnected, true);
  assert.match(ui.render().message, /yeniden kuruldu.*tekrar oynatılmaz/u);
  assert.equal(ui.speaks()[1].signal.aborted, true);
  assert.equal(await old, false, "disconnect settles even if fetch never responds");
  delayed.resolve();
  ui.event(waiting);
  ui.buffers[0].resolve();
  await flush();
  assert.equal(ui.buffers.length, 1);
  assert.equal(ui.render().speaking, false);
  assert.equal(await ui.render().speak("Bağlantıdan sonraki yeni ses"), true);
  ui.event(ui.speaks()[2].body);
  assert.equal(ui.buffers.length, 2);
  assert.equal(ui.buffers[1].eligible(), true);
  ui.buffers[1].resolve();
  await flush();

  assert.deepEqual(ui.capture(), [1, 0, 0]);
  ui.dispose();
  ui.stream.onopen();
  ui.stream.onerror();
  assert.equal(ui.stream.closed, true);
  assert.equal(ui.render().eventConnected, false);
});

test("local conversational synthesis retires one late reply without restarting the microphone", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const ui = mountVoice();
  ui.stream.onopen();
  await ui.render().start();
  const sessionId = ui.render().sessionId;
  const delayed = ui.holdNextPost();
  let requestsAtDispatch = 0;
  const speaking = ui.render().speak("Geciken Türkçe yanıt", () => { requestsAtDispatch = ui.speaks().length; });
  assert.equal(requestsAtDispatch, 1, "timing starts only after actual fetch dispatch");
  const retired = ui.speaks()[0];
  const outcome = assert.rejects(speaking, /Yerel ses isteğine zamanında yanıt alınamadı.*Yanıt metni açık kalır/u);
  t.mock.timers.tick(LOCAL_REPLY_ACK_DEADLINE_MS - 1);
  assert.equal(retired.signal.aborted, false);
  t.mock.timers.tick(1);
  assert.equal(retired.signal.aborted, true);
  ui.event(retired.body);
  assert.equal(ui.buffers.length, 0, "delayed audio event is fenced before the awaiting catch resumes");
  await outcome;
  assert.equal(ui.render().sessionId, sessionId);
  assert.deepEqual(ui.capture(), [1, 0, 0]);

  assert.equal(await ui.render().speak("Sıradaki Türkçe yanıt"), true);
  const next = ui.speaks()[1];
  assert.equal(next.body.session_id, sessionId);
  assert.notEqual(next.body.speech_request_id, retired.body.speech_request_id);
  ui.event(next.body);
  assert.equal(ui.buffers.length, 1);
  assert.equal(ui.buffers[0].eligible(), true);
  delayed.resolve();
  ui.event(retired.body);
  ui.buffers[0].resolve();
  await flush();
  assert.equal(ui.buffers.length, 1);
  assert.equal(ui.speaks().length, 2, "there is no automatic resubmission");
  ui.dispose();
});
