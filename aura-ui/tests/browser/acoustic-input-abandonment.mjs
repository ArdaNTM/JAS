/** Complete browser abandonment, measured at the packaged local AURA proxy and actual Core. */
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
  const errors = [], outside = [], unexpectedWrites = [], abandoned = new Set(), blockedDelete = [], starts = [], accepted = [];
  let activeCloseAllowed = false;
  await context.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url()), method = req.method();
    if (url.origin !== origin.origin) { outside.push(url.origin); return route.abort(); }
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
      accepted.push(row.session_id);
    } else if (method === "DELETE" && url.pathname.startsWith(endpoint + "/")) {
      const id = decodeURIComponent(url.pathname.slice(endpoint.length + 1));
      if (!activeCloseAllowed || abandoned.has(id)) {
        // Explicitly block any graceful shutdown signal. A process loss
        // does not guarantee fetch, effect cleanup, or a browser event.
        blockedDelete.push(id);
        return route.abort();
      }
    } else if (method !== "GET") {
      unexpectedWrites.push(method + " " + url.pathname);
      return route.abort();
    }
    return route.continue().catch(() => undefined);
  });
  const observe = async () => {
    const response = await context.request.get(new URL("/api/browser-test/observation", origin).href);
    assert.ok(response.ok());
    return response.json();
  };
  async function pollState(expect) {
    const end = performance.now() + 6_500;
    let actual;
    do {
      actual = await observe();
      if (expect(actual)) return actual;
      await pause(40);
    } while (performance.now() < end);
    assert.fail("Core did not retire the abandoned exact capture: " + JSON.stringify(actual));
  }
  async function open() {
    const page = await context.newPage();
    page.setDefaultTimeout(4_000);
    page.on("pageerror", error => errors.push(error.message));
    page.on("dialog", async dialog => {
      assert.match(dialog.message(), /Kulaklıkla kullan.*mikrofon.*Hey AURA/iu);
      await dialog.accept();
    });
    const button = name => page.getByRole("button", { name, exact: true });
    const stop = button("Mikrofonu kapat");
    await page.goto(origin.href, { waitUntil: "domcontentloaded" });
    await button("Ayarlar ve araçlar").click();
    await button("Sesli sohbet").click();
    assert.equal(await button("Hey AURA ile Türkçe sohbet başlat").count(), 0);
    await button("Yerel ses hazırlığını kontrol et").click();
    await button("Hey AURA ile Türkçe sohbet başlat").click();
    await page.waitForFunction(() => window.__voice.loadedInputModules === 1 && window.__voice.permissionGates.length === 1);
    const id = starts.at(-1);
    assert.equal((await observe()).session_id, id);
    assert.equal(await stop.count(), 0);
    async function proceed() {
      await page.evaluate(() => {
        window.__voice.moduleGates[0].resolve();
        window.__voice.permissionGates[0].resolve();
      });
      await stop.waitFor();
    }
    async function oneQuietFrame() {
      const ack = page.waitForResponse(item => item.request().method() === "POST" && new URL(item.url()).pathname === endpoint + "/pcm");
      await page.evaluate(() => window.__voice.frames[0]({
        frames: new Float32Array(1600).buffer, end: false,
      }));
      const value = await ack;
      assert.equal(value.status(), 200);
      const data = await value.json();
      assert.equal(data.session_id, id);
      assert.equal(data.wake_detected, false);
      assert.equal(data.transcript, "");
    }
    return { page, id, stop, proceed, oneQuietFrame };
  }

  // The Core ACK committed; browser died before giving a synthetic device grant.
  const ungranted = await open();
  abandoned.add(ungranted.id);
  assert.deepEqual(await ungranted.page.evaluate(() => [window.__voice.tracks.length, window.__voice.frames.length]), [0, 0]);
  await ungranted.page.close();
  assert.equal((await observe()).session_id, ungranted.id, "tab loss is not yet a graceful close");
  await pollState(row => row.state === "idle" && row.session_id === "");

  // A new tab actually enters PCM, then dies without a DELETE.
  const captured = await open();
  await captured.proceed();
  await captured.oneQuietFrame();
  abandoned.add(captured.id);
  await captured.page.close();
  assert.equal((await observe()).session_id, captured.id);
  await pollState(row => row.state === "idle" && row.session_id === "");

  // A third explicit activation is a new ID and a new productive local wire.
  const replacement = await open();
  await replacement.proceed();
  await replacement.oneQuietFrame();
  assert.equal((await observe()).session_id, replacement.id);
  assert.equal(new Set(starts).size, 3);
  assert.deepEqual(accepted, [captured.id, replacement.id]);
  assert.ok(blockedDelete.every(id => abandoned.has(id)));
  activeCloseAllowed = true;
  const stopped = replacement.page.waitForResponse(item => item.request().method() === "DELETE"
    && new URL(item.url()).pathname === endpoint + "/" + replacement.id);
  await replacement.stop.click();
  assert.equal((await stopped).status(), 200);
  const final = await observe();
  assert.equal(final.state, "idle");
  assert.equal(final.requests, 0, "ambient/silent PCM may not trigger a response");
  assert.deepEqual(final.speech, []);
  assert.deepEqual([errors, outside, unexpectedWrites], [[], [], []]);
  console.log("AURA_INPUT_ABANDONMENT_SOFTWARE_OK", { width, abandonedSessions: 2, freshApprovedReplacement: true, realDevices: false });
} finally {
  await browser.close();
}
