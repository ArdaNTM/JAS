import test from "node:test";
import assert from "node:assert/strict";
import { mountVoice, flush } from "./local-voice-hook-fixture.mjs";

const starts = ui => ui.requests.filter(req => req.method === "POST" && req.path === "/api/speech/sessions");
const deletions = ui => ui.requests.filter(req => req.method === "DELETE").map(req => req.path);
const sessionPath = start => "/api/speech/sessions/" + start.body.session_id;

test("retiring start at readiness or Core acknowledgement does not open capture", async t => {
  for (const [phase, hold] of [["readiness", "holdReadiness"], ["acknowledgement", "holdStartPost"]]) {
    await t.test(phase, async () => {
      const ui = mountVoice();
      ui.stream.onopen();
      const gate = ui[hold]();
      const opening = ui.render().start();
      await flush();
      assert.equal(ui.render().starting, true);
      assert.equal(starts(ui).length, phase === "readiness" ? 0 : 1);
      ui.dispose();
      gate.resolve();
      await opening;
      await flush();
      assert.deepEqual(ui.capture(), [0, 0, 0]);
      assert.equal(ui.render().active, false);
      assert.equal(starts(ui).length, phase === "readiness" ? 0 : 1);
      assert.deepEqual(deletions(ui), phase === "readiness" ? [] : [sessionPath(starts(ui)[0])]);
    });
  }
});

test("cancel immediately retires pending capture; late permission cannot replace or stop the new attempt", async () => {
  const ui = mountVoice();
  try {
    ui.stream.onopen();
    const gate = ui.holdMedia();
    const opening = ui.render().start();
    await flush();
    assert.deepEqual(ui.capture(), [1, 0, 0]);
    assert.equal(ui.render().starting, true);
    await ui.render().stop();
    assert.equal(ui.render().starting, false);
    assert.match(ui.render().message, /Ses oturumu başlatma iptal edildi/u);
    assert.equal(ui.render().active, false);
    assert.deepEqual(deletions(ui), [sessionPath(starts(ui)[0])]);
    await ui.render().start();
    const [, replacement] = starts(ui);
    assert.equal(ui.render().sessionId, replacement.body.session_id);
    const newMessage = ui.render().message;
    gate.resolve();
    await opening;
    await flush();
    assert.equal(ui.render().sessionId, replacement.body.session_id);
    assert.equal(ui.render().message, newMessage);
    assert.deepEqual(ui.capture(), [2, 1, 0]);
    ui.microphoneFrame(.1);
    assert.deepEqual(ui.recorderStreams, [ui.capturedStreams[0]], "active input must reach the real MediaRecorder call");
    assert.deepEqual(deletions(ui), [sessionPath(starts(ui)[0])]);
    await ui.render().stop();
    assert.deepEqual(ui.capture(), [2, 2, 1]);
    assert.deepEqual(deletions(ui), starts(ui).map(sessionPath));
  } finally { ui.dispose(); }
});


test("retiring a pending audio worklet releases the owned track and context before it settles", async () => {
  const ui = mountVoice({ sherpa: true });
  ui.stream.onopen();
  const gate = ui.holdWorklet();
  const opening = ui.render().start("sherpa");
  await flush();
  assert.deepEqual(ui.capture(), [1, 0, 0]);
  ui.dispose();
  assert.deepEqual(ui.capture(), [1, 1, 1]);
  assert.deepEqual(deletions(ui), [sessionPath(starts(ui)[0])]);
  gate.resolve();
  await opening;
  assert.equal(ui.render().active, false);
  assert.deepEqual(ui.capture(), [1, 1, 1]);
  assert.deepEqual(deletions(ui), [sessionPath(starts(ui)[0])]);
  assert.ok(!ui.states.includes("error"));
});


test("current browser permission denial is Turkish and releases only its provisional session", async () => {
  const ui = mountVoice();
  try {
    ui.stream.onopen();
    const gate = ui.holdMedia();
    const opening = ui.render().start();
    await flush();
    gate.reject(new DOMException("Permission denied by system", "NotAllowedError"));
    await opening;
    assert.equal(ui.render().starting, false);
    assert.equal(ui.render().active, false);
    assert.equal(ui.render().message, "Ses oturumu başlatılamadı. Mikrofon izni verilmedi.");
    assert.deepEqual(deletions(ui), [sessionPath(starts(ui)[0])]);
  } finally { ui.dispose(); }
});
