import test from "node:test";
import assert from "node:assert/strict";
import { mountVoice, flush } from "./local-voice-hook-fixture.mjs";

const uploads = ui => ui.requests.filter(req => req.method === "POST" && req.path.endsWith("/audio"));
const deleted = ui => ui.requests.filter(req => req.method === "DELETE").map(req => req.path);

test("unmount retires active local capture before the delayed recognition response can publish", async () => {
  let now = 100;
  const seen = [];
  const ui = mountVoice({ clock: { now: () => now }, onTranscript: (...args) => seen.push(args) });
  ui.stream.onopen();
  await ui.render().start();
  const id = ui.render().sessionId;
  assert.ok(id);
  const response = ui.holdRecognition();
  ui.microphoneFrame(.1);
  ui.recorders[0].ondataavailable({ data: new Blob([new Uint8Array([0x61])], { type: "audio/webm" }) });
  now = 980;
  ui.microphoneFrame(0);
  await flush();
  assert.equal(uploads(ui).length, 1);
  assert.equal(uploads(ui)[0].body.session_id, id);
  ui.dispose();
  response.resolve("Kapatılan oturumun gecikmiş metni");
  await flush();
  assert.deepEqual(seen, []);
  assert.deepEqual(deleted(ui), ["/api/speech/sessions/" + id]);
  assert.deepEqual(ui.capture(), [1, 1, 1]);
  assert.equal(uploads(ui).length, 1);
});

test("disposing during capture detaches the recorder and never treats closing as speech end", async () => {
  const ui = mountVoice();
  ui.stream.onopen();
  await ui.render().start();
  const id = ui.render().sessionId;
  ui.microphoneFrame(.1);
  const [recorder] = ui.recorders;
  assert.equal(recorder.state, "recording");
  const retiredStop = recorder.onstop;
  ui.dispose();
  retiredStop();
  await flush();
  assert.equal(recorder.onstop, null);
  assert.equal(recorder.ondataavailable, null);
  assert.equal(recorder.state, "inactive");
  assert.deepEqual(deleted(ui), ["/api/speech/sessions/" + id]);
  assert.equal(uploads(ui).length, 0);
});

test("active PCM worklet detaches from its gain and an already delivered port callback becomes inert", async () => {
  const ui = mountVoice({ sherpa: true });
  ui.stream.onopen();
  await ui.render().start("sherpa");
  const id = ui.render().sessionId;
  assert.ok(id);
  const [node] = ui.worklets, [gain] = ui.gains;
  const late = node.port.onmessage;
  assert.equal(typeof late, "function");
  ui.dispose();
  late({ data: new ArrayBuffer(16) });
  await flush();
  assert.equal(node.port.onmessage, null);
  assert.equal(node.port.closed, true);
  assert.equal(node.released, true);
  assert.equal(gain.released, true);
  assert.deepEqual(deleted(ui), ["/api/speech/sessions/" + id]);
  assert.equal(ui.requests.filter(req => req.path.endsWith("/pcm")).length, 0);
});
