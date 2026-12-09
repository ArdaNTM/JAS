/** Real packaged capture, native wire and warm client with no real device or data. */
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { installSyntheticAcousticCapture } from "./acoustic-capture-fixture.mjs";

const origin = new URL(process.env.AURA_TEST_BROWSER_URL);
assert.equal(origin.protocol, "http:");
assert.equal(origin.hostname, "127.0.0.1");
const width = Number(process.env.AURA_TEST_VIEWPORT_WIDTH);
assert.ok([390, 1280].includes(width));
const { chromium } = await import(pathToFileURL(process.env.AURA_TEST_PLAYWRIGHT).href);
const browser = await chromium.launch({ executablePath: process.env.AURA_TEST_CHROMIUM, headless: true,
  args: ["--no-sandbox", "--disable-background-networking", "--mute-audio"] });
const endpoint = "/api/speech/sessions";
const pause = delay => new Promise(resolve => setTimeout(resolve, delay));
try {
  const context = await browser.newContext({ viewport: { width, height: 860 }, serviceWorkers: "block",
    hasTouch: width === 390, reducedMotion: "reduce" });
  await installSyntheticAcousticCapture(context, { realEventStream: true, holdCapturePreparation: true });
  const errors = [], outside = [], writes = [], starts = [], frames = [];
  await context.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url()), method = req.method();
    if (url.origin !== origin.origin) { outside.push(url.hostname); return route.abort(); }
    assert.equal(await req.headerValue("authorization"), null);
    if (method === "POST" && url.pathname === endpoint) {
      const row = req.postDataJSON();
      assert.equal(row.acoustic_chat, true);
      assert.equal(row.confirmed, true);
      starts.push(row.session_id);
    } else if (method === "POST" && url.pathname === endpoint + "/pcm") {
      const row = req.postDataJSON();
      assert.equal(row.confirmed, true);
      assert.equal(row.end, false);
      frames.push(row.session_id);
    } else if (method !== "GET" && !(method === "DELETE" && url.pathname.startsWith(endpoint + "/"))) {
      writes.push(method + " " + url.pathname);
      return route.abort();
    }
    return route.continue().catch(() => undefined);
  });

  async function observe() {
    const response = await context.request.get(new URL("/api/browser-test/observation", origin).href);
    assert.ok(response.ok());
    return response.json();
  }
  async function until(expected) {
    const deadline = performance.now() + 2_500;
    let actual;
    do {
      actual = await observe();
      if (expected(actual)) return actual;
      await pause(40);
    } while (performance.now() < deadline);
    assert.fail("Core local capture did not reach expected preparation: " + JSON.stringify(actual));
  }
  const page = await context.newPage();
  page.setDefaultTimeout(4_000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("dialog", async dialog => {
    assert.match(dialog.message(), /Kulaklıkla kullan.*mikrofon.*Hey AURA/iu);
    await dialog.accept();
  });
  const button = name => page.getByRole("button", { name, exact: true });
  const activate = button("Hey AURA ile Türkçe sohbet başlat");
  const stop = button("Mikrofonu kapat");
  const cancel = button("Başlatmayı iptal et");
  await page.goto(origin.href, { waitUntil: "domcontentloaded" });
  await button("Ayarlar ve araçlar").click();
  await button("Sesli sohbet").click();
  await button("Yerel ses hazırlığını kontrol et").click();
  await activate.waitFor();
  const baseline = await observe();

  await activate.click();
  await page.waitForFunction(() => window.__voice.permissionGates.length === 1);
  const old = starts[0];
  const waiting = await observe();
  assert.equal(waiting.state, "listening");
  assert.equal(waiting.session_id, old);
  assert.equal(waiting.confirmed_headroom, null);
  assert.equal(waiting.capture_warm_started, 0);
  assert.equal(waiting.catalog_checks, baseline.catalog_checks + 1);
  assert.equal(await stop.count(), 0);
  await cancel.click();
  await activate.waitFor();
  await page.evaluate(() => {
    window.__voice.moduleGates[0].resolve();
    window.__voice.permissionGates[0].resolve();
  });
  await page.waitForFunction(() => window.__voice.tracks.length === 1 && window.__voice.tracks[0].stops === 1);
  const cancelled = await until(row => row.state === "idle");
  assert.deepEqual([cancelled.capture_warm_started, cancelled.confirmed_headroom, frames.length], [0, null, 0]);

  await activate.click();
  await page.waitForFunction(() => window.__voice.permissionGates.length === 2);
  const current = starts[1];
  assert.notEqual(current, old);
  await page.evaluate(() => {
    window.__voice.moduleGates[1].resolve();
    window.__voice.permissionGates[1].resolve();
  });
  await stop.waitFor();
  const approved = await observe();
  assert.equal(approved.session_id, current);
  assert.equal(approved.catalog_checks, baseline.catalog_checks + 2);
  assert.deepEqual([approved.capture_warm_started, approved.confirmed_headroom, frames.length], [0, null, 0]);

  async function quietFrame() {
    const delivered = page.waitForResponse(item => item.request().method() === "POST"
      && new URL(item.url()).pathname === endpoint + "/pcm");
    await page.evaluate(() => window.__voice.frames.at(-1)({ frames: new Float32Array(1600).buffer, end: false }));
    const ack = await delivered;
    assert.equal(ack.status(), 200);
    const row = await ack.json();
    assert.equal(row.session_id, current);
    assert.equal(row.wake_detected, false);
    assert.equal(row.transcript, "");
  }

  await quietFrame();
  const warmed = await until(row => row.capture_warm_started === 1);
  assert.equal(warmed.confirmed_headroom, current);
  assert.equal(warmed.catalog_checks, baseline.catalog_checks + 3);
  assert.equal(warmed.requests, 0);
  await quietFrame();
  assert.equal((await observe()).capture_warm_started, 1);
  await stop.click();
  const retired = await until(row => row.state === "idle" && row.capture_warm_stopped);
  assert.equal(retired.confirmed_headroom, null);
  assert.equal(retired.capture_warm_started, 1);
  assert.equal(retired.requests, 0);
  assert.deepEqual(retired.speech, []);
  assert.deepEqual(frames, [current, current]);
  assert.deepEqual([errors, outside, writes], [[], [], []]);
  console.log("AURA_CAPTURE_WARM_SOFTWARE_OK", { width, warmStarts: 1, onlyAfterAcceptedPcm: true, physicalInput: false });
} finally {
  await browser.close();
}
