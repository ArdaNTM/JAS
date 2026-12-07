import test from "node:test";
import assert from "node:assert/strict";
import { mountVoice, flush } from "./local-voice-hook-fixture.mjs";

const pcmPosts = (ui, id) => ui.requests.filter(req =>
  req.path === "/api/speech/sessions/pcm" && req.body.session_id === id).map(req => req.body);

test("restarted user-approved PCM capture submits and finishes independently of 12 old pending frames", async () => {
  let now = 100;
  const seen = [];
  const ui = mountVoice({ sherpa: true, clock: { now: () => now }, onTranscript: (...args) => seen.push(args) });
  ui.stream.onopen();
  await ui.render().start("sherpa");
  const oldId = ui.render().sessionId;
  const oldFrame = ui.worklets[0].port.onmessage;
  const oldResponse = ui.holdPcm();
  for (let i = 0; i < 12; i++) oldFrame({ data: new Uint8Array([0x61, 0x00]).buffer });
  await flush();
  assert.equal(pcmPosts(ui, oldId).length, 1);
  await ui.render().stop();

  await ui.render().start("sherpa");
  const newId = ui.render().sessionId;
  const newFrame = ui.worklets[1].port.onmessage;
  assert.notEqual(newId, oldId);
  const newResponse = ui.holdPcm();
  newFrame({ data: new Uint8Array([0x62, 0x00]).buffer });
  await flush();
  assert.deepEqual(pcmPosts(ui, newId).map(({ pcm_base64, end }) => [pcm_base64, end]), [["YgA=", false]]);
  assert.notEqual(ui.render().message, "Mikrofon verisi zamanında işlenemedi. Ses oturumunu kapatıp yeniden başlat.");

  for (let i = 0; i < 11; i++) newFrame({ data: new Uint8Array([0x63, 0x00]).buffer });
  oldResponse.resolve({ wake_detected: true, transcript: "Eski oturum", listening: true });
  await flush();
  assert.equal(pcmPosts(ui, oldId).length, 1);
  assert.equal(ui.render().wakeDetected, false);
  assert.deepEqual(seen, []);
  newFrame({ data: new Uint8Array([0x64, 0x00]).buffer });
  assert.match(ui.render().message, /Mikrofon verisi zamanında işlenemedi/u);

  newResponse.resolve({ wake_detected: false });
  await flush();
  assert.equal(pcmPosts(ui, newId).length, 12);
  assert.equal(pcmPosts(ui, newId).at(-1).pcm_base64, "YwA=");
  ui.microphoneFrame(.1);
  now = 1000;
  const endResponse = ui.holdPcm();
  ui.microphoneFrame(0);
  await flush();
  assert.equal(pcmPosts(ui, newId).at(-1).end, true);
  endResponse.resolve({ transcript: "Mavi evi sola döndür" });
  await flush();
  assert.deepEqual(seen, [["Mavi evi sola döndür", false]]);
  await ui.render().stop();
});
