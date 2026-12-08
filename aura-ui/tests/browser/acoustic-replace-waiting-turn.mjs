/** Run against a local AURA production preview with externally supplied headless Playwright.
 * No microphones, outputs, remote requests, credentials or model runtimes are used.
 * AURA_TEST_PLAYWRIGHT=/absolute/playwright-core/index.mjs AURA_TEST_CHROMIUM=/absolute/chromium
 * AURA_TEST_BROWSER_URL=http://127.0.0.1:5182 node tests/browser/acoustic-replace-waiting-turn.mjs
 */
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const { AURA_TEST_PLAYWRIGHT, AURA_TEST_CHROMIUM, AURA_TEST_BROWSER_URL } = process.env;
assert.ok(AURA_TEST_PLAYWRIGHT && AURA_TEST_CHROMIUM && AURA_TEST_BROWSER_URL);
const base = new URL(AURA_TEST_BROWSER_URL);
assert.equal(base.protocol, "http:");
assert.equal(base.hostname, "127.0.0.1");
const { chromium } = await import(pathToFileURL(AURA_TEST_PLAYWRIGHT).href);
const browser = await chromium.launch({ executablePath: AURA_TEST_CHROMIUM, headless: true,
  args: ["--no-sandbox", "--disable-background-networking", "--mute-audio"] });
const makeDeferred = () => Promise.withResolvers();
const first = makeDeferred();
const next = makeDeferred();
const recover = makeDeferred();
const oldClose = makeDeferred();
const speechDispatch = makeDeferred();
const releaseDispatchedSpeech = makeDeferred();
const required = new Map([
  ["İlk sorum budur.", first], ["Düzeltmem bu.", next], ["Şimdi yeniden deniyorum.", recover],
]);
const diagnosis = [];
const apiCalls = [];
const played = [];
const pcm = [];
let session;
const errors = [];
let context;

try {
  context = await browser.newContext({ viewport: { width: 1400, height: 900 }, serviceWorkers: "block" });
  await context.addInitScript(() => {
    window.__voice = { captures: 0, closed: 0, aborts: [], events: [], frames: [], sources: 0 };
    const stats = window.__voice;
    class FixtureEventSource {
      constructor() {
        stats.events.push(this);
        setTimeout(() => this.onopen?.(), 0);
      }
      close() { this.closed = true; }
    }
    class FixtureContext {
      constructor(options) {
        this.sampleRate = options?.sampleRate ?? 16000;
        this.state = "running";
        this.currentTime = 0;
        this.destination = {};
        this.audioWorklet = { addModule: async () => {} };
      }
      createMediaStreamSource() { return { connect() {} }; }
      createAnalyser() { return { connect() {}, frequencyBinCount: 512,
        getFloatTimeDomainData(out) { out.fill(0); }, getByteFrequencyData(out) { out.fill(0); } }; }
      createGain() { return { connect() {}, disconnect() {}, gain: { value: 1 } }; }
      async close() {}
    }
    class FixtureNode {
      constructor() {
        this.port = { close() { stats.closed++; } };
        stats.frames.push(frame => this.port.onmessage?.({ data: frame }));
      }
      connect() {}
      disconnect() {}
    }
    Object.defineProperty(window, "AudioContext", { value: FixtureContext });
    Object.defineProperty(window, "AudioWorkletNode", { value: FixtureNode });
    Object.defineProperty(window, "EventSource", { value: FixtureEventSource });
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", { value: async () => {
      stats.captures++;
      const track = { getSettings: () => ({ echoCancellation: true }), stop() {} };
      return { getTracks: () => [track], getAudioTracks: () => [track] };
    } });
    const nativeFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (String(input).endsWith("/api/assistant/respond/stream")) {
        const { message } = JSON.parse(init.body);
        init.signal?.addEventListener("abort", () => stats.aborts.push(message), { once: true });
      }
      return nativeFetch(input, init);
    };
  });

  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("dialog", dialog => { assert.match(dialog.message(), /Kulaklıkla kullan/); void dialog.accept(); });
  await page.route("**/*", async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== base.origin) return route.abort("blockedbyclient");
    if (url.pathname === "/health") {
      return route.fulfill({ json: { status: "healthy", gateway: "healthy", core: "healthy" } });
    }
    if (!url.pathname.startsWith("/api/")) return route.continue();
    if (url.pathname === "/api/speech/live-diagnostics") {
      diagnosis.push(req.method());
      const measured = { samples: 1, median_ms: 172, p95_ms: 172 };
      const missing = { samples: 0, median_ms: null, p95_ms: null };
      return route.fulfill({ json: { prewarm: "acknowledged", turns: {
        active: false, waiting: false, outcomes: { complete: 1 }, sample_limit: 32,
        admission: missing, provider_to_visible_text: missing, completed_provider_to_cleanup: missing,
        ollama_reported: { load: measured, prompt: missing, generation: missing },
      } } });
    }
    if (url.pathname === "/api/speech/health") {
      return route.fulfill({ json: {
        sherpa_onnx: { enabled: true, available: true, asr_language: "tr-TR", wake_phrase: "Hey AURA" },
        tts_readiness: { provider: "piper", registered: true, turkish_config_validated: true },
        local_acoustic_conversation_available: true, full_duplex_available: true,
      } });
    }
    if (!["POST", "DELETE"].includes(req.method())) return route.fulfill({ status: 404, json: {} });
    apiCalls.push(url.pathname);
    if (url.pathname === "/api/speech/sessions") {
      const body = req.postDataJSON();
      assert.equal(body.confirmed, true);
      assert.equal(body.acoustic_chat, true);
      session = body.session_id;
      return route.fulfill({ json: { session_id: session, state: "listening", acoustic_chat: true } });
    }
    if (url.pathname.startsWith("/api/speech/sessions/") && req.method() === "DELETE") {
      return route.fulfill({ json: { session_id: session, state: "idle" } });
    }
    if (url.pathname === "/api/speech/sessions/pcm") {
      assert.equal(req.postDataJSON().session_id, session);
      const frame = pcm.shift();
      assert.ok(frame, "no unplanned audio frames");
      return route.fulfill({ json: { session_id: session, ...frame } });
    }
    if (url.pathname === "/api/assistant/respond/stream") {
      const body = req.postDataJSON();
      const checkpoint = required.get(body.message);
      assert.ok(checkpoint, `no inference for unarmed text: ${body.message}`);
      assert.equal(body.live_voice, true);
      assert.equal(body.conversation_only, true);
      checkpoint.resolve({ body, route });
      if (body.message === "İlk sorum budur.") await oldClose.promise;
      return;
    }
    if (url.pathname === "/api/speech/sessions/speak") {
      const body = req.postDataJSON();
      assert.equal(body.session_id, session);
      played.push(body.text);
      speechDispatch.resolve(body.text);
      await releaseDispatchedSpeech.promise;
      return route.fulfill({ json: { session_id: session, speech_request_id: body.speech_request_id } });
    }
    return route.fulfill({ status: 404, json: {} });
  });

  async function frame(sample) {
    pcm.push(sample);
    const ack = page.waitForResponse(r => r.url().endsWith("/api/speech/sessions/pcm"));
    await page.evaluate(({ end }) => window.__voice.frames.at(-1)({
      frames: new Float32Array(1600).fill(.025).buffer, end, quietTailMs: end ? 500 : 0,
    }), { end: sample.complete });
    assert.equal((await ack).status(), 200);
  }
  async function addressed(text) {
    await frame({ complete: false, wake_detected: true, listening: true, transcript: "" });
    await frame({ complete: true, wake_detected: false, listening: false, transcript: text });
  }
  async function reply(route, ...rows) {
    await route.fulfill({ status: 200, contentType: "application/x-ndjson",
      body: rows.map(value => JSON.stringify(value)).join("\n") + "\n" });
  }
  async function checkpoint(signal) {
    return Promise.race([signal.promise,
      new Promise((_, fail) => setTimeout(() => fail(new Error("Missing conversational dispatch")), 6000).unref())]);
  }

  await page.goto(base.href, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Sesli sohbet", exact: true }).click();
  await page.getByText("Yerel sohbet modeli ölçümleri", { exact: true }).click();
  assert.deepEqual(diagnosis, []);
  await page.getByRole("button", { name: "Ölçümleri oku", exact: true }).click();
  await page.getByText(/hâlâ bellekte olduğu doğrulanmadı/).waitFor();
  await page.getByText("Ollama bildirimi: model yükleme", { exact: true }).waitFor();
  await page.getByText(/ortanca 172 ms/).waitFor();
  assert.deepEqual(diagnosis, ["GET"]);
  assert.equal(await page.evaluate(() => window.__voice.captures), 0);
  await page.getByRole("button", { name: "Yerel ses hazırlığını kontrol et", exact: true }).click();
  await page.getByRole("button", { name: "Hey AURA ile Türkçe sohbet başlat", exact: true }).click();
  await page.waitForFunction(() => window.__voice.frames.length === 1);

  await addressed("İlk sorum budur.");
  const old = await checkpoint(first);
  await frame({ complete: true, wake_detected: false, listening: false, transcript: "Ortamda söyledim." });
  assert.equal(await page.evaluate(() => window.__voice.aborts.length), 0, "ambient voice did not cancel old reply");
  await frame({ complete: false, wake_detected: true, listening: true, transcript: "Düzeltme" });
  assert.equal(await page.evaluate(() => window.__voice.aborts.length), 0, "wake/partial alone cannot cancel");
  await frame({ complete: true, wake_detected: false, listening: false, transcript: "Düzeltmem bu." });
  const replacement = await checkpoint(next);
  assert.deepEqual(replacement.body.history, [], "the abandoned user/assistant pair is excluded");
  assert.deepEqual(await page.evaluate(() => window.__voice.aborts), ["İlk sorum budur."]);
  await old.route.abort().catch(() => undefined);
  oldClose.resolve();
  await reply(replacement.route, { error: "live_voice_first_text_timeout", message: "do not render" });
  await page.getByText(/Yerel model zamanında yanıt vermedi/).first().waitFor();
  assert.deepEqual(played, []);
  assert.ok(!apiCalls.includes("/api/speech/sessions/interrupt"), "no session-wide cancel can race newer reply");
  assert.ok(!apiCalls.some(path => path.includes("/tasks")));
  await addressed("Şimdi yeniden deniyorum.");
  const newest = await checkpoint(recover);
  assert.deepEqual(newest.body.history, [], "no superseded or failed exchange becomes conversational memory");
  const spoken = page.waitForResponse(r => r.url().endsWith("/api/speech/sessions/speak"));
  await reply(newest.route, { delta: "Evet." }, { done: true, finish_reason: "stop" });
  assert.equal(await checkpoint(speechDispatch), "Evet.");
  const abortedBeforeSpeech = await page.evaluate(() => window.__voice.aborts);
  await addressed("Seslendirme başladıktan sonraki söz.");
  await page.getByText(/Önceki yanıt tamamlanmadı; bu sözler gönderilmedi/).waitFor();
  assert.deepEqual(await page.evaluate(() => window.__voice.aborts), abortedBeforeSpeech);
  assert.equal(apiCalls.filter(path => path === "/api/assistant/respond/stream").length, 3);
  releaseDispatchedSpeech.resolve();
  assert.equal((await spoken).status(), 200);
  assert.deepEqual(played, ["Evet."]);
  assert.deepEqual(errors, []);
  console.log("Actual AURA browser: permission-gated mock PCM; ambient/wake/partial do not replace; scoped abort; no obsolete history; Turkish error; next-turn recovery. No devices/models.");
} finally {
  oldClose.resolve();
  releaseDispatchedSpeech.resolve();
  await context?.close();
  await browser.close();
}
