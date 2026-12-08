// Run against the built app. Supply Playwright/Chromium from a test workspace, not application dependencies.
import assert from "node:assert/strict";
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Use a loopback production preview.");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const browser = await chromium.launch({
  executablePath: process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath(), args: runtime?.args, headless: true,
});
const width = process.argv[2] === "390" ? 390 : 1280;
try {
  const page = await browser.newPage({ viewport: { width, height: width === 390 ? 760 : 800 }, hasTouch: true });
  const errors = [], requests = [], pcmFrames = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort());
  await page.route("**/api/**", route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    requests.push(req.method() + " " + path);
    if (path === "/api/health") return route.fulfill({ json: { status: "healthy", components: {} } });
    if (path.endsWith("/contract")) return route.fulfill({ json: { contract_version: 1 } });
    if (path === "/api/speech/health") return route.fulfill({ json: {
      local_conversation_available: true, full_duplex_available: true,
      sherpa_onnx: { enabled: true, available: true, reason: "ready", asr_language: "tr-TR", wake_phrase: "Hey AURA" },
      tts_readiness: { provider: null, registered: false, turkish_config_validated: false },
    } });
    if (path === "/api/speech/sessions/pcm") {
      const frame = req.postDataJSON();
      pcmFrames.push(frame);
      assert.equal(Buffer.from(frame.pcm_base64, "base64").length, 6400);
      assert.equal(Buffer.from(frame.pcm_base64, "base64").some(byte => byte !== 0), false);
      const accepted = pcmFrames.length === 2;
      return route.fulfill({ json: { wake_detected: accepted, transcript: "", complete: frame.end, listening: accepted } });
    }
    if (path.startsWith("/api/speech/sessions")) return route.fulfill({ json: {} });
    return route.fulfill({ status: 503, json: {} });
  });
  await page.addInitScript(() => {
    class SyntheticEvents {
      constructor() { queueMicrotask(() => this.onopen?.(new Event("open"))); }
      close() {}
    }
    window.EventSource = SyntheticEvents;
    window.syntheticCaptureCount = 0;
    window.syntheticReleaseCount = 0;
    navigator.mediaDevices.getUserMedia = async () => {
      // No hardware capture: create a silent in-memory MediaStreamTrack.
      window.syntheticCaptureCount++;
      const context = new AudioContext();
      const destination = context.createMediaStreamDestination();
      const track = destination.stream.getAudioTracks()[0];
      const stop = track.stop.bind(track);
      track.stop = () => { window.syntheticReleaseCount++; stop(); void context.close(); };
      return destination.stream;
    };
    window.AudioWorkletNode = function(context) {
      const gain = context.createGain();
      const port = { onmessage: null, close() { this.onmessage = null; } };
      gain.port = port;
      window.emitSyntheticFrame = end => port.onmessage?.({ data: { frames: new ArrayBuffer(6400), end } });
      return gain;
    };
  });

  await page.goto(origin.href, { waitUntil: "domcontentloaded" });
  const crest = page.locator(".astral-core"), label = crest.locator(".crest-label");
  const header = page.locator(".astral-activity-badge");
  const footer = page.locator("[data-voice-session-status]");
  const stopFromHome = page.getByRole("button", { name: "Mikrofonu kapat", exact: true });
  await page.locator('[data-presence="idle"]').waitFor();
  assert.equal(await stopFromHome.count(), 0);
  await page.getByRole("button", { name: "Sesli sohbet", exact: true }).tap();
  const voice = page.getByRole("dialog");
  await voice.getByRole("button", { name: "Yerel ses hazırlığını kontrol et" }).tap();
  const consent = voice.getByRole("checkbox", { name: /yerel Türkçe ses tanımayı onaylıyorum/ });
  await consent.waitFor();
  const start = voice.getByRole("button", { name: "SES METNİNİ İNCELEME MODUNDA BAŞLAT" });
  assert.equal(await start.isDisabled(), true);
  assert.equal(await page.evaluate(() => window.syntheticCaptureCount), 0);
  await consent.check();
  assert.equal(await page.evaluate(() => window.syntheticCaptureCount), 0);
  await start.tap();
  await voice.getByRole("button", { name: "OTURUMU KAPAT" }).waitFor();
  await voice.getByRole("button", { name: "Kapat", exact: true }).tap();
  await crest.scrollIntoViewIfNeeded();
  assert.equal(await page.evaluate(() => window.syntheticCaptureCount), 1);
  assert.match(await label.innerText(), /Uyandırma sözü bekleniyor/);
  assert.equal(await crest.getAttribute("data-presence"), "wake");
  assert.equal(await header.getAttribute("data-mode"), "wake");
  assert.match(await header.innerText(), /Uyandırma sözü bekleniyor/);
  assert.match(await footer.innerText(), /Uyandırma sözü bekleniyor/);
  assert.equal(await stopFromHome.isVisible(), true);
  assert.equal(await label.locator("svg").getAttribute("data-signal-mark"), "wake");
  assert.equal(await page.locator("#aura-text-panel").isVisible(), false);
  assert.equal(await crest.locator(".crest-crystal").evaluate(el => getComputedStyle(el).animationName), "none");

  await Promise.all([page.waitForResponse(response => response.url().endsWith("/pcm")),
    page.evaluate(() => window.emitSyntheticFrame(false))]);
  assert.equal(await crest.getAttribute("data-presence"), "wake");
  await page.evaluate(() => window.emitSyntheticFrame(false));
  await page.locator('[data-presence="listening"]').waitFor();
  assert.equal(await header.getAttribute("data-mode"), "listening");
  assert.match(await footer.innerText(), /DİNLİYOR/);
  assert.equal(await label.locator("svg").getAttribute("data-signal-mark"), "listen");
  await page.evaluate(() => window.emitSyntheticFrame(true));
  await page.locator('[data-presence="wake"]').waitFor();
  assert.equal(await page.locator("#aura-text-panel").isVisible(), false);

  assert.equal(await voice.isVisible(), false);
  await Promise.all([
    page.waitForRequest(req => req.method() === "DELETE" && req.url().includes("/api/speech/sessions/")),
    stopFromHome.tap(),
  ]);
  await page.locator('[data-presence="idle"]').waitFor();
  assert.equal(await stopFromHome.count(), 0);
  assert.equal(await page.evaluate(() => window.syntheticReleaseCount), 1);
  assert.equal(pcmFrames.length, 3);
  assert.ok(requests.some(req => req.startsWith("DELETE /api/speech/sessions/")));
  assert.ok(!requests.some(req => req.includes("/assistant/respond") || req.includes("/tasks/plan")));
  assert.deepEqual(errors, []);
  console.log(`PASS acoustic wake boundary at ${width}px`);
} finally { await browser.close(); }
