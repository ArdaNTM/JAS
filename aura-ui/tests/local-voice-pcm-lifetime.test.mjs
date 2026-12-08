import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { mountVoice, flush } from "./local-voice-hook-fixture.mjs";

const pcmPosts = (ui, id) => ui.requests.filter(req =>
  req.path === "/api/speech/sessions/pcm" && req.body.session_id === id);
const pcm = (amplitude = 0.1, end = false) => ({ data: { frames: new Float32Array(1600).fill(amplitude).buffer, end } });

test("production audio worklet emits a single in-order 500/700 ms sample-clock boundary", () => {
  const messages = [];
  let Processor;
  const scope = {
    Float32Array, sampleRate: 16_000, currentFrame: 0,
    AudioWorkletProcessor: class { port = { postMessage: (data, transfers) => messages.push([data, transfers]) }; },
    registerProcessor(name, ctor) { if (name === "aura-pcm-processor") Processor = ctor; },
  };
  runInNewContext(readFileSync(new URL("../public/aura-pcm-worklet.js", import.meta.url), "utf8"), scope);
  const processor = new Processor();
  const output = new Float32Array(1600).fill(1);
  function block(amplitude) {
    const input = new Float32Array(1600).fill(amplitude);
    assert.equal(processor.process([[input]], [[output]]), true);
    scope.currentFrame += 1600;
  }
  for (const amplitude of [0, .1, .1, 0, 0, 0, 0]) block(amplitude);
  assert.ok(messages.every(([data, transfers]) => data.frames === transfers[0] && !data.end));
  block(0);
  assert.equal(messages.at(-1)[0].end, true);
  block(0);
  assert.equal(messages.at(-1)[0].end, false);
  for (let i = 0; i < 19; i++) block(.1);
  for (let i = 0; i < 6; i++) block(0);
  assert.equal(messages.at(-1)[0].end, false);
  block(0);
  assert.equal(messages.at(-1)[0].end, true);
  assert.deepEqual(messages.filter(([row]) => row.end).map(([row]) => row.quietTailMs), [500, 700]);
  assert.deepEqual(messages.filter(([row]) => row.end).map(([row]) => row.endFrame), [12800, 56000]);
  assert.ok(messages.filter(([row]) => !row.end).every(([row]) => !("quietTailMs" in row)));
  assert.deepEqual(messages.map(([row])=>row.endFrame),messages.map((_,i)=>(i+1)*1600));
  assert.ok(output.every(x => x === 0));
  scope.currentFrame += 128;
  assert.equal(processor.process([[new Float32Array(128)]], [[output]]), false);
  assert.equal(messages.at(-1)[0].captureFault, true);
});

test("backlogged capture closes mic; stale replies never block or wake a new session", async () => {
  const seen = [];
  const ui = mountVoice({ sherpa: true, onTranscript: (...args) => seen.push(args) });
  try {
    ui.stream.onopen();
    await ui.render().start("sherpa");
    const oldId = ui.render().sessionId;
    const oldFrame = ui.worklets[0].port.onmessage;
    const oldResponse = ui.holdPcm();
    oldFrame(pcm());
    await flush();
    assert.equal(pcmPosts(ui, oldId).length, 1);
    for (let i = 0; i < 12; i++) oldFrame(pcm());
    await flush();
    assert.equal(ui.render().active, false);
    assert.match(ui.render().message, /Eksik ses gönderilmedi/u);
    assert.deepEqual(ui.capture(), [1, 1, 1]);
    assert.equal(pcmPosts(ui, oldId).length, 1);
    assert.equal(pcmPosts(ui, oldId)[0].signal.aborted, true);

    await ui.render().start("sherpa");
    const newId = ui.render().sessionId;
    assert.notEqual(newId, oldId);
    const newFrame = ui.worklets[1].port.onmessage;
    newFrame(pcm());
    await flush();
    oldResponse.resolve({ wake_detected: true, listening: true, transcript: "Eski oturum" });
    newFrame(pcm());
    await flush();
    assert.equal(pcmPosts(ui, newId).length, 2);
    assert.equal(ui.render().wakeDetected, false);
    assert.deepEqual(seen, []);
  } finally { ui.dispose(); }
});

test("echo-cancelled acoustic wake interrupts once; unarmed and partial text never becomes a draft", async () => {
  const received = [];
  const ui = mountVoice({ sherpa: true, echoCancellation: true, onTranscript: (...args) => received.push(args) });
  const commands = () => ui.requests.filter(req => req.path.endsWith("/interrupt"));
  try {
    ui.stream.onopen();
    await ui.render().start("sherpa");
    const id = ui.render().sessionId;
    const frame = ui.worklets[0].port.onmessage;
    assert.equal(await ui.render().speak("AURA konuşuyor"), true);
    ui.event(ui.speaks()[0].body);
    ui.buffers[0].scheduled(null);
    ui.microphoneFrame(.3); // loud noise is not an acoustic wake.
    assert.equal(commands().length, 0);
    const unsolicited = ui.holdPcm();
    frame(pcm(0, true));
    await flush();
    unsolicited.resolve({ transcript: "Ortamdaki sohbet" });
    await flush();
    assert.deepEqual(received, []);
    const wake = ui.holdPcm();
    frame(pcm());
    await flush();
    wake.resolve({ wake_detected: true, listening: true, transcript: "Kısmi metin" });
    await flush();
    assert.equal(commands().length, 1);
    assert.equal(ui.buffers[0].eligible(), false);
    assert.deepEqual(received, []);
    assert.deepEqual(ui.capture(), [1, 0, 0]);
    const end = ui.holdPcm();
    frame(pcm(0, true));
    await flush();
    assert.equal(pcmPosts(ui, id).at(-1).body.end, true);
    assert.ok(pcmPosts(ui, id).at(-1).body.pcm_base64.length > 8000);
    end.resolve({ transcript: "Mavi evi sola döndür" });
    await flush();
    assert.deepEqual(received, [["Mavi evi sola döndür", false]]);
  } finally { ui.dispose(); }
});

test("nonlocal PCM start is rejected before microphone; bad acknowledgements abort capture", async () => {
  const remote = mountVoice({ sherpa: true, location: "https://example.invalid" });
  try {
    await remote.render().start("sherpa");
    assert.deepEqual(remote.capture(), [0, 0, 0]);
    assert.match(remote.render().message, /bu cihazdaki adresinde/u);
  } finally { remote.dispose(); }
  const ui = mountVoice({ sherpa: true });
  try {
    await ui.render().start("sherpa");
    const id = ui.render().sessionId;
    const response = ui.holdPcm();
    ui.worklets[0].port.onmessage(pcm());
    await flush();
    const [post] = pcmPosts(ui, id);
    response.resolve({ complete: true, transcript: "Yanlış sınır" });
    await flush();
    assert.equal(post.signal.aborted, true);
    assert.equal(ui.render().active, false);
    assert.deepEqual(ui.capture(), [1, 1, 1]);
  } finally { ui.dispose(); }
});

test("acoustic wake without verified echo cancellation cannot cut existing audio", async () => {
  const ui = mountVoice({ sherpa: true, echoCancellation: false });
  try {
    ui.stream.onopen();
    await ui.render().start("sherpa");
    assert.equal(await ui.render().speak("AURA konuşuyor"), true);
    ui.event(ui.speaks()[0].body);
    ui.buffers[0].scheduled(null);
    const wake = ui.holdPcm();
    ui.worklets[0].port.onmessage(pcm());
    await flush();
    wake.resolve({ wake_detected: true, listening: true });
    await flush();
    assert.equal(ui.render().wakeDetected, true);
    assert.equal(ui.render().speaking, true);
    assert.equal(ui.requests.filter(req => req.path.endsWith("/interrupt")).length, 0);
  } finally { ui.dispose(); }
});
