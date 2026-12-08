/** Real Chromium OfflineAudioContext with built worklet, then built UI with synthetic PCM.
 * AURA_TEST_BROWSER_URL=http://127.0.0.1:PORT (production preview),
 * AURA_TEST_PLAYWRIGHT=/absolute/playwright-core/index.mjs, AURA_TEST_CHROMIUM=/absolute/chromium.
 * Never request a physical microphone/output or use a native speech model.
 */
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { installSyntheticAcousticCapture } from "./acoustic-capture-fixture.mjs";

const base = new URL(process.env.AURA_TEST_BROWSER_URL);
assert.equal(base.protocol, "http:");
assert.equal(base.hostname, "127.0.0.1");
const { chromium } = await import(pathToFileURL(process.env.AURA_TEST_PLAYWRIGHT).href);
const browser = await chromium.launch({
  executablePath: process.env.AURA_TEST_CHROMIUM, headless: true,
  args: ["--no-sandbox", "--disable-background-networking", "--mute-audio"],
});

async function guardOrigin(context) {
  await context.route("**/*", route => new URL(route.request().url()).origin === base.origin
    ? route.continue() : route.abort("blockedbyclient"));
}

async function offlineEvidence() {
  const context = await browser.newContext({ serviceWorkers: "block" });
  try {
    await guardOrigin(context);
    const page = await context.newPage();
    // Load only a static first-party code asset, not the application or Core.
    await page.goto(new URL("/aura-pcm-worklet.js", base).href);
    const measured = await page.evaluate(async () => {
      async function sample(compact, armed, intervals) {
        const rate = 16000, length = rate * 4;
        const context = new OfflineAudioContext(1, length, rate);
        await context.audioWorklet.addModule("/aura-pcm-worklet.js");
        const source = context.createBufferSource();
        const buffer = context.createBuffer(1, length, rate);
        const pcm = buffer.getChannelData(0);
        for (const [from, to, magnitude] of intervals) {
          for (let i = from * 16; i < to * 16; i++) {
            // Fixed sinusoid, not speech, voice cloning, or a recording.
            pcm[i] = magnitude * Math.sin(2 * Math.PI * 200 * i / rate);
          }
        }
        source.buffer = buffer;
        const processor = new AudioWorkletNode(context, "aura-pcm-processor", {
          processorOptions: compact ? { acousticEndpoint: "compact" } : {},
        });
        let packets = 0;
        const finals = [];
        const drained = Promise.withResolvers();
        processor.port.onmessage = ({ data }) => {
          if (!(data.frames instanceof ArrayBuffer) || data.frames.byteLength !== 6400) {
            drained.reject(new Error("Malformed synthetic worklet packet."));
            return;
          }
          packets++;
          if (data.end) finals.push({ packet: packets, tailMs: data.quietTailMs, policy: data.endpointPolicy ?? null });
          if (packets === 40) drained.resolve();
        };
        source.connect(processor);
        processor.connect(context.destination);
        source.start();
        const pause = context.suspend(.05);
        const rendering = context.startRendering();
        await pause;
        if (armed) processor.port.postMessage({ type: "acoustic-endpoint-arm", armed: true });
        await context.resume();
        const output = (await rendering).getChannelData(0);
        await Promise.race([drained.promise, new Promise((_, reject) =>
          setTimeout(() => reject(new Error("Offline worklet did not emit all samples.")), 3000))]);
        processor.port.close();
        return { finals, silent: output.every(sample => sample === 0) };
      }
      const clear = [[200, 820, .12]];
      const uncertain = [[200, 800, .12], [800, 920, .02]];
      const hesitant = [[200, 460, .12], [640, 900, .12]];
      return {
        standard: await sample(false, true, clear),
        notArmed: await sample(true, false, clear),
        compact: await sample(true, true, clear),
        uncertain: await sample(true, true, uncertain),
        hesitant: await sample(true, true, hesitant),
      };
    });
    for (const sample of Object.values(measured)) assert.equal(sample.silent, true);
    assert.deepEqual(measured.standard.finals, [{ packet: 14, tailMs: 500, policy: null }]);
    assert.deepEqual(measured.notArmed.finals, measured.standard.finals);
    assert.deepEqual(measured.compact.finals, [{ packet: 12, tailMs: 380, policy: "compact" }]);
    assert.deepEqual(measured.uncertain.finals, [{ packet: 15, tailMs: 580, policy: "compact" }]);
    assert.deepEqual(measured.hesitant.finals, [{ packet: 14, tailMs: 500, policy: "compact" }]);
    return measured;
  } finally { await context.close(); }
}

async function optInEvidence() {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, serviceWorkers: "block" });
  try {
    await guardOrigin(context);
    await installSyntheticAcousticCapture(context);
    const page = await context.newPage();
    const errors = [], sent = [], turns = [];
    let session;
    const planned = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("dialog", dialog => { assert.match(dialog.message(), /Uyandırmanın|uyandırmanın tamamlanmasını bekle/); void dialog.accept(); });
    await page.route("**/api/**", route => {
      const path = new URL(route.request().url()).pathname;
      if (new URL(route.request().url()).origin !== base.origin) return route.abort("blockedbyclient");
      if (path === "/api/speech/health") {
        return route.fulfill({ json: { sherpa_onnx: { enabled: true, available: true, asr_language: "tr-TR", wake_phrase: "Hey AURA" },
          tts_readiness: { provider: "piper", registered: true, turkish_config_validated: true },
          local_acoustic_conversation_available: true, full_duplex_available: true } });
      }
      if (path === "/api/speech/sessions") {
        const body = route.request().postDataJSON();
        assert.equal(body.acoustic_chat, true);
        assert.equal(body.confirmed, true);
        session = body.session_id;
        return route.fulfill({ json: { session_id: session, state: "listening", acoustic_chat: true } });
      }
      if (path === "/api/speech/sessions/pcm") {
        const body = route.request().postDataJSON();
        assert.equal(body.session_id, session);
        assert.deepEqual(Object.keys(body).sort(), ["end", "pcm_base64", "session_id"]);
        const row = planned.shift();
        assert.ok(row);
        sent.push(body.end);
        return route.fulfill({ json: { session_id: session, ...row, complete: body.end } });
      }
      if (path === "/api/assistant/respond/stream") {
        turns.push(route.request().postDataJSON());
        return route.fulfill({ contentType: "application/x-ndjson", body: '{"delta":"Evet."}\n{"done":true}\n' });
      }
      if (path === "/api/speech/sessions/speak") {
        return route.fulfill({ json: { session_id: session, speech_request_id: route.request().postDataJSON().speech_request_id } });
      }
      return route.fulfill({ status: 404, json: {} });
    });
    await page.goto(base.href, { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Sesli sohbet", exact: true }).click();
    await page.getByRole("button", { name: "Yerel ses hazırlığını kontrol et", exact: true }).click();
    const option = page.getByRole("checkbox", { name: /Konuşma sonunu daha erken algıla/ });
    await option.waitFor();
    assert.equal(await option.isChecked(), false);
    assert.equal(await page.evaluate(() => window.__voice.captures), 0);
    await option.check();
    assert.equal(await page.evaluate(() => window.__voice.captures), 0);
    await page.getByRole("button", { name: "Hey AURA ile Türkçe sohbet başlat", exact: true }).click();
    await page.waitForFunction(() => window.__voice.frames.length === 1);
    async function feed(row, frame) {
      planned.push(row);
      const ack = page.waitForResponse(r => r.url().endsWith("/api/speech/sessions/pcm"));
      await page.evaluate(sample => window.__voice.frames.at(-1)({
        frames: new Float32Array(1600).buffer, ...sample,
      }), frame);
      assert.equal((await ack).status(), 200);
    }
    await feed({ wake_detected: true, listening: true, transcript: "" }, { end: false });
    assert.equal(await page.evaluate(() => window.__endpoint.arms.length), 0);
    await feed({ listening: true, transcript: "" }, { end: true, quietTailMs: 500 });
    await page.waitForFunction(() => window.__endpoint.arms.at(-1)?.armed === true);
    assert.equal(turns.length, 0);
    const dispatched = page.waitForResponse(r => r.url().endsWith("/api/assistant/respond/stream"));
    await feed({ listening: false, transcript: "Nasılsın?" }, { end: true, quietTailMs: 380, endpointPolicy: "compact" });
    assert.equal((await dispatched).status(), 200);
    assert.deepEqual(await page.evaluate(() => window.__endpoint.options.map(x => x.acousticEndpoint)), ["compact"]);
    assert.deepEqual(await page.evaluate(() => window.__endpoint.arms.map(x => x.armed)), [true, false]);
    assert.deepEqual(sent, [false, true, true]);
    assert.equal(turns.length, 1);
    assert.equal(turns[0].message, "Nasılsın?");
    assert.equal(turns[0].live_voice, true);
    assert.deepEqual(errors, []);
    return { selectedOnlyAfterExplicitConsent: true, armedAfterWakeOnlyFinal: true, workletTimingKeptLocal: true };
  } finally { await context.close(); }
}

try {
  console.log(JSON.stringify({ worklet: await offlineEvidence(), ui: await optInEvidence() }));
} finally {
  await browser.close();
}
