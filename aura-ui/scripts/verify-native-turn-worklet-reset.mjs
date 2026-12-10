/** Real packaged capture worklet, entirely synthetic input + offline graph. */
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const { chromium } = await import(pathToFileURL(process.env.AURA_TEST_PLAYWRIGHT).href);
const origin = new URL(process.env.AURA_TEST_BROWSER_URL);
assert.equal(origin.protocol, "http:");
assert.equal(origin.hostname, "127.0.0.1");
const browser = await chromium.launch({ executablePath: process.env.AURA_TEST_CHROMIUM, headless: true,
  args: ["--no-sandbox", "--disable-background-networking", "--mute-audio"] });
try {
  const page = await browser.newPage({ serviceWorkers: "block" });
  const external = [];
  await page.route("**/*", route => {
    if (new URL(route.request().url()).origin === origin.origin) return route.continue();
    external.push(route.request().url());
    return route.abort();
  });
  await page.goto(origin.href);
  const proof = await page.evaluate(async () => {
    const rate = 16000;
    const context = new OfflineAudioContext(1, rate * 2, rate);
    await context.audioWorklet.addModule("/aura-pcm-worklet.js");
    const node = new AudioWorkletNode(context, "aura-pcm-processor", {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], processorOptions: { threshold: .018 },
    });
    const data = context.createBuffer(1, rate * 2, rate);
    const signal = data.getChannelData(0);
    // The failed turn spans a submitted frame and a part frame.
    signal.fill(.75, 0, 2200);
    // Distinct new speech only after over 500 ms of clear post-reset silence.
    signal.fill(.25, 12_800, 14_400);
    const source = context.createBufferSource();
    source.buffer = data;
    source.connect(node);
    node.connect(context.destination);
    const events = [];
    const acknowledged = Promise.withResolvers();
    node.port.onmessage = ({ data }) => {
      if ("nativeTurnDiscarded" in data) {
        events.push({ ack: data.nativeTurnDiscarded });
        if (data.nativeTurnDiscarded === 1) acknowledged.resolve();
      } else if (data.frames instanceof ArrayBuffer) {
        const samples = new Float32Array(data.frames);
        events.push({ end: data.end, endFrame: data.endFrame, older: samples.includes(.75), fresh: samples.includes(.25) });
      } else events.push({ fault: true });
    };
    source.start();
    const paused = context.suspend(2432 / rate);
    const render = context.startRendering();
    await paused;
    node.port.postMessage({ discardAfterNativeTurn: 5 }); // Wrong order must not reset.
    node.port.postMessage({ discardAfterNativeTurn: 1 });
    await Promise.race([acknowledged.promise, new Promise((_, reject) => {
      setTimeout(() => reject(Error("native reset was not processed during suspension")), 1200);
    })]);
    await context.resume();
    const result = await render;
    await new Promise(resolve => setTimeout(resolve, 75));
    node.port.close();
    return { events, silentOutput: result.getChannelData(0).every(sample => sample === 0) };
  });
  assert.equal(proof.silentOutput, true, "the capture output never reproduces microphone samples");
  const ack = proof.events.findIndex(row => row.ack === 1);
  assert.ok(ack >= 1, "the exact queued Worklet reset was not acknowledged");
  assert.deepEqual(proof.events.filter(row => row.ack !== undefined), [{ ack: 1 }]);
  assert.ok(proof.events.slice(0, ack).some(row => row.older), "the fixture did not enter the failed epoch");
  const later = proof.events.slice(ack + 1);
  assert.ok(later.length >= 12 && later.every(row => !row.older && !row.fault), "discard must fence the native part frame: " + JSON.stringify(proof.events));
  const newVoice = later.findIndex(row => row.fresh);
  assert.ok(newVoice >= 5 && later.slice(0, newVoice).every(row => !row.end), "old VAD state must not terminate in silence");
  assert.equal(later.slice(newVoice).filter(row => row.end).length, 1, "the new utterance still completes normally");
  assert.deepEqual(external, []);
  console.log("PASS native Worklet reset: old part frame and VAD state discarded, exact control ACK, separate new PCM end, no device.");
} finally {
  await browser.close();
}
