/** Real authenticated Core owns retirement while the built UI releases its
 * local track immediately. No native model/microphone or speaker activation. */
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
const pause = delay => new Promise(resolve => setTimeout(resolve, delay));
const base = "/api/speech/sessions";
const startedLabel = "Hey AURA ile Türkçe sohbet başlat";
let releaseHeldReceipt, releaseHeldNative;

try {
  const context = await browser.newContext({ viewport: { width, height: 860 }, serviceWorkers: "block",
    hasTouch: width < 500, reducedMotion: "reduce" });
  await installSyntheticAcousticCapture(context, { realEventStream: true, realWavDecode: true });
  const page = await context.newPage();
  const external = [], errors = [], starts = [], stops = [], frames = [];
  let holdReceiptFor, corruptReceiptFor, heldReceipt, corrupted = false;
  let eventLinks = 0;
  page.on("pageerror", error => errors.push(error.message));
  page.on("dialog", dialog => { assert.match(dialog.message(), /Kulaklıkla kullan/u); void dialog.accept(); });
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url()), method = req.method();
    if (url.origin !== origin.origin) { external.push(url.origin); return route.abort(); }
    assert.equal(await req.headerValue("authorization"), null);
    if (method === "GET" && url.pathname === "/api/events/stream") eventLinks++;
    if (method === "POST" && url.pathname === base) {
      const row = req.postDataJSON();
      assert.equal(row.acoustic_chat, true);
      assert.equal(row.confirmed, true);
      starts.push(row.session_id);
    } else if (method === "POST" && url.pathname === base + "/pcm") {
      const row = req.postDataJSON();
      assert.equal(row.confirmed, true);
      frames.push(row.session_id);
    } else if (method === "DELETE" && url.pathname.startsWith(base + "/")) {
      const id = url.pathname.slice(base.length + 1);
      stops.push(id);
      if (id === holdReceiptFor || id === corruptReceiptFor) {
        const response = await route.fetch();
        assert.equal(response.status(), 200);
        const body = await response.json();
        assert.deepEqual(body, { session_id: id, state: "idle" });
        if (id === holdReceiptFor) {
          heldReceipt = body;
          await new Promise(resolve => { releaseHeldReceipt = resolve; });
          return route.fulfill({ response }).catch(() => undefined);
        }
        corrupted = true;
        return route.fulfill({ response, json: { ...body, session_id: "wrong-local-session" } });
      }
    }
    return route.continue().catch(() => undefined);
  });

  async function observe() {
    const reply = await page.request.get(new URL("/api/browser-test/observation", origin).href);
    assert.ok(reply.ok());
    return reply.json();
  }
  async function gate(action) {
    const reply = await page.request.post(new URL("/api/browser-test/owned-active-close/" + action, origin).href);
    assert.ok(reply.ok());
    if (action === "hold") releaseHeldNative = async () => {
      if ((await observe()).fixture_close_entered) await gate("release");
    };
    if (action === "release") releaseHeldNative = undefined;
  }
  async function wait(probe, reason, timeout = 1800) {
    const until = performance.now() + timeout;
    while (performance.now() < until) {
      if (await probe()) return;
      await pause(20);
    }
    assert.fail(reason);
  }
  const button = name => page.getByRole("button", { name, exact: true });
  async function clickStart() { await button(startedLabel).click(); }
  async function clickStop() { await button("Mikrofonu kapat").last().click(); }
  async function captureNumber(count) {
    await page.waitForFunction(count => window.__voice.frames.length === count && window.__voice.captures === count, count);
  }
  async function frame(sample, end = false) {
    const accepted = page.waitForResponse(response => new URL(response.url()).pathname === base + "/pcm");
    await page.evaluate(({ sample, end }) => window.__voice.frames.at(-1)({
      frames: new Float32Array(1600).fill(sample).buffer, end, quietTailMs: end ? 500 : 0,
    }), { sample, end });
    assert.equal((await accepted).status(), 200);
  }
  function nextStart(status) {
    return page.waitForResponse(response => response.status() === status
      && response.request().method() === "POST" && new URL(response.url()).pathname === base);
  }

  await page.goto(origin.href, { waitUntil: "domcontentloaded" });
  if (!await button("Ayarlar ve araçlar").isVisible()) await button("AURA kısayolları").click();
  await button("Ayarlar ve araçlar").click();
  await button("Sesli sohbet").click();
  await button("Yerel ses hazırlığını kontrol et").click();

  await clickStart();
  await captureNumber(1);
  const old = starts[0];
  assert.ok(old);
  await frame(0);

  // RED on stock: Core cannot release the old exact decoder yet; the
  // otherwise authorized second click finishes as a general 409 error.
  await gate("hold");
  await clickStop();
  await wait(async () => (await observe()).fixture_close_entered, "Core never entered old native cleanup");
  assert.equal(await page.evaluate(() => window.__voice.tracks[0].stops), 1);
  const catalogBeforeBlocked = (await observe()).catalog_checks;
  const deniedUntilCleanup = nextStart(409);
  await clickStart();
  const blocked = await deniedUntilCleanup;
  const blockedBody = await blocked.json();
  assert.equal(await page.evaluate(() => window.__voice.captures), 1, "no track reopened while decoder retirement was held");
  assert.equal(starts.length, 2);
  assert.equal((await observe()).catalog_checks, catalogBeforeBlocked, "busy close must not access the provider catalog");
  assert.notEqual(starts[1], old);
  assert.equal(blockedBody.detail, "Başka bir yerel ses oturumu açık veya kapanıyor.");
  assert.equal(await blocked.headerValue("x-aura-acoustic-session"), "closing",
    "ordinary busy response cannot recover the current explicit restart");
  const secondAck = nextStart(200);
  await gate("release");
  assert.equal((await (await secondAck).json()).session_id, starts[1]);
  await captureNumber(2);
  assert.equal(starts.length, 3);
  assert.equal(starts[1], starts[2], "one retry uses the same explicit attempt, not a new automatic consent");

  // Prove the exact newly owned route, not merely a listening badge.
  await frame(.75);
  await frame(.975, true);
  await wait(async () => await page.evaluate(() => window.__voice.sources === 1), "fresh addressed turn never scheduled a WAV");
  assert.deepEqual((await observe()).speech, ["Misket"]);
  const releaseWriter = await page.request.post(new URL("/api/browser-test/release-atomic-writer", origin).href);
  assert.equal(releaseWriter.status(), 200);
  await page.evaluate(() => window.__voice.outputs.at(-1).onended());
  assert.deepEqual(frames.slice(-2), [starts[2], starts[2]]);

  // The actual close has completed; only its HTTP response is held. An
  // unnecessary blanket DELETE fence would make this path slower.
  holdReceiptFor = starts[2];
  await clickStop();
  await wait(() => Boolean(heldReceipt && releaseHeldReceipt), "old idle receipt was not held before the UI");
  assert.equal((await observe()).state, "idle");
  const immediate = nextStart(200);
  await clickStart();
  assert.ok((await immediate).ok());
  await captureNumber(3);
  assert.equal(starts.length, 4);
  releaseHeldReceipt();
  await frame(0);

  // Cancellation while waiting on cleanup must not start a later mic.
  await gate("hold");
  await clickStop();
  await wait(async () => (await observe()).fixture_close_entered, "cancel phase never entered old cleanup");
  const canceledBusy = nextStart(409);
  await clickStart();
  assert.equal(await (await canceledBusy).headerValue("x-aura-acoustic-session"), "closing");
  await button("Başlatmayı iptal et").last().click();
  await gate("release");
  await wait(async () => (await observe()).state === "idle", "canceled opening left Core active");
  await pause(125);
  assert.equal(starts.length, 5);
  assert.equal(await page.evaluate(() => window.__voice.captures), 3);

  // The wrong session's idle-looking receipt is not a license to retry.
  await clickStart();
  await captureNumber(4);
  await frame(0);
  corruptReceiptFor = starts[5];
  await gate("hold");
  await clickStop();
  await wait(async () => (await observe()).fixture_close_entered, "bad ACK phase never reached native close");
  const badBusy = nextStart(409);
  await clickStart();
  await badBusy;
  await gate("release");
  await wait(() => corrupted, "no corrupted old-id receipt to exercise");
  await button(startedLabel).waitFor();
  assert.equal(starts.length, 7);
  assert.equal(await page.evaluate(() => window.__voice.captures), 4);
  assert.equal((await observe()).state, "idle");
  // Actual SSE EOF invalidates explicit consent still pending behind the
  // old decoder. A healthy new connection is not a new activation gesture.
  await clickStart();
  await captureNumber(5);
  await frame(0);
  await gate("hold");
  await clickStop();
  await wait(async () => (await observe()).fixture_close_entered, "SSE case never entered the old close");
  const linkBusy = nextStart(409);
  await clickStart();
  assert.equal(await (await linkBusy).headerValue("x-aura-acoustic-session"), "closing");
  const beforeReconnect = eventLinks;
  await gate("drop-link");
  await button("Başlatmayı iptal et").last().waitFor({ state: "hidden" });
  await gate("release");
  await wait(() => eventLinks > beforeReconnect, "native EventSource did not reconnect", 5000);
  await button(startedLabel).waitFor();
  assert.equal(starts.length, 9);
  assert.equal(await page.evaluate(() => window.__voice.captures), 5, "a repaired stream cannot resume a canceled capture");
  assert.equal((await observe()).state, "idle");

  // A later explicit click alone owns a new session and a valid PCM frame.
  await clickStart();
  await captureNumber(6);
  await frame(0);
  assert.equal(frames.at(-1), starts.at(-1));
  assert.equal(starts.length, 10);
  await clickStop();
  await wait(async () => (await observe()).state === "idle", "explicit terminal stop did not retire the last session");
  assert.ok(stops.includes(old) && stops.includes(corruptReceiptFor));
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
  console.log(`PASS ${width}: exact active retirement resumes the explicit restart; held idle ACK, cancel, wrong receipt and real SSE reconnect do not reopen old capture`);
} finally {
  releaseHeldReceipt?.();
  await releaseHeldNative?.().catch(() => undefined);
  await browser.close();
}
