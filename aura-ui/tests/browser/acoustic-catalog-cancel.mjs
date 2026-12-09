/** A user cancels actual Core's incomplete local model lookup, then starts again. */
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
  const errors = [], outside = [], unexpectedWrites = [], starts = [], stops = [], frames = [];
  await context.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url()), method = req.method();
    if (url.origin !== origin.origin) { outside.push(url.origin); return route.abort(); }
    assert.equal(await req.headerValue("authorization"), null);
    if (method === "POST" && url.pathname === endpoint) {
      const row = req.postDataJSON();
      assert.equal(row.acoustic_chat, true);
      assert.equal(row.confirmed, true);
      starts.push(row.session_id);
    } else if (method === "DELETE" && url.pathname.startsWith(endpoint + "/")) {
      stops.push(decodeURIComponent(url.pathname.slice(endpoint.length + 1)));
    } else if (method === "POST" && url.pathname === endpoint + "/pcm") {
      const row = req.postDataJSON();
      assert.equal(row.confirmed, true);
      frames.push(row.session_id);
    } else if (method !== "GET") {
      unexpectedWrites.push(method + " " + url.pathname);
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
    assert.fail("Core/catalog evidence did not reach the requested state: " + JSON.stringify(actual));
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
  await page.goto(origin.href, { waitUntil: "domcontentloaded" });
  await button("Ayarlar ve araçlar").click();
  await button("Sesli sohbet").click();
  await button("Yerel ses hazırlığını kontrol et").click();
  await activate.waitFor();
  const pre = await observe();
  assert.ok((await context.request.post(new URL("/api/browser-test/hold-start-catalog", origin).href)).ok());
  await activate.click();
  const held = await until(row => row.test_catalog_entered);
  assert.equal(held.catalog_checks, pre.catalog_checks + 1);
  assert.equal(held.state, "idle");
  assert.deepEqual(frames, []);
  assert.equal(await page.evaluate(() => window.__voice.permissionGates.length), 0);
  assert.equal(await stop.count(), 0);

  await button("Başlatmayı iptal et").click();
  await activate.waitFor();
  const retired = await until(row => row.test_catalog_disconnected);
  assert.equal(retired.test_catalog_released, false);
  assert.equal(retired.state, "idle");
  assert.equal(retired.requests, 0);
  assert.deepEqual(retired.speech, []);
  assert.equal(await page.evaluate(() => window.__voice.permissionGates.length), 0);

  await activate.click();
  await page.waitForFunction(() => window.__voice.permissionGates.length === 1 && window.__voice.moduleGates.length === 1);
  assert.equal((await observe()).catalog_checks, held.catalog_checks + 1);
  await page.evaluate(() => {
    window.__voice.moduleGates[0].resolve();
    window.__voice.permissionGates[0].resolve();
  });
  await stop.waitFor();
  assert.equal(starts.length, 2);
  assert.notEqual(starts[0], starts[1]);
  const delivered = page.waitForResponse(item => item.request().method() === "POST"
    && new URL(item.url()).pathname === endpoint + "/pcm");
  await page.evaluate(() => window.__voice.frames[0]({ frames: new Float32Array(1600).buffer, end: false }));
  const ack = await delivered;
  assert.equal(ack.status(), 200);
  assert.equal((await ack.json()).session_id, starts[1]);
  const closed = page.waitForResponse(item => item.request().method() === "DELETE"
    && new URL(item.url()).pathname === endpoint + "/" + starts[1]);
  await stop.click();
  assert.equal((await closed).status(), 200);
  const final = await until(row => row.state === "idle");
  assert.equal(final.requests, 0);
  assert.deepEqual(final.speech, []);
  assert.deepEqual(frames, [starts[1]]);
  assert.ok(stops.includes(starts[1]) && stops.every(id => starts.includes(id)));
  assert.deepEqual([errors, outside, unexpectedWrites], [[], [], []]);
  console.log("AURA_INPUT_CATALOG_CANCEL_SOFTWARE_OK", { width, upstreamClosedEarly: true,
    freshConsent: true, physicalInput: false });
} finally {
  await browser.close();
}
