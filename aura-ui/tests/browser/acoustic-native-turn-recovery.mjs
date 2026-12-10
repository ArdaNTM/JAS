/** Packaged browser + actual authenticated Core, with a controlled native fault
 * and fake capture node only. Never open a microphone or a speaker. */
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
const startLabel = "Hey AURA ile Türkçe sohbet başlat";
let releaseHeld;
try {
  const context = await browser.newContext({ viewport: { width, height: 860 }, serviceWorkers: "block",
    hasTouch: width < 500, reducedMotion: "reduce" });
  await installSyntheticAcousticCapture(context, {
    realEventStream: true, realWavDecode: true, observeInputReset: true,
  });
  const page = await context.newPage();
  const external = [], errors = [], starts = [], stops = [], wire = [];
  let holdFault = false, wrongFault = false;
  let realFault;
  page.on("pageerror", error => errors.push(error.message));
  page.on("dialog", dialog => { assert.match(dialog.message(), /Kulaklıkla kullan/u); void dialog.accept(); });
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== origin.origin) { external.push(url.origin); return route.abort(); }
    assert.equal(await req.headerValue("authorization"), null);
    if (req.method() === "POST" && url.pathname === base) {
      starts.push(req.postDataJSON().session_id);
    } else if (req.method() === "DELETE" && url.pathname.startsWith(base + "/")) {
      stops.push(url.pathname.slice(base.length + 1));
    } else if (req.method() === "POST" && [base + "/pcm", base + "/pcm-batch"].includes(url.pathname)) {
      const row = req.postDataJSON();
      assert.equal(row.confirmed, true);
      const blocks = row.frames ?? [row];
      const samples = blocks.map(block => Buffer.from(block.pcm_base64, "base64").readFloatLE());
      wire.push([row.session_id, ...samples]);
      if (samples.includes(.5) && (holdFault || wrongFault)) {
        const response = await route.fetch();
        assert.equal(response.status(), 409);
        const body = await response.json();
        if (wrongFault) return route.fulfill({ response, json: {
          ...body, detail: { ...body.detail, session_id: "wrong-local-session" },
        } });
        realFault = body;
        await new Promise(resolve => { releaseHeld = resolve; });
        return route.fulfill({ response });
      }
    }
    return route.continue().catch(() => undefined);
  });

  async function observe() {
    const reply = await page.request.get(new URL("/api/browser-test/observation", origin).href);
    assert.ok(reply.ok());
    return reply.json();
  }
  async function wait(probe, reason, timeout = 2300) {
    const until = performance.now() + timeout;
    while (performance.now() < until) {
      if (await probe()) return;
      await pause(15);
    }
    assert.fail(reason);
  }
  const button = name => page.getByRole("button", { name, exact: true });
  async function feed(sample, end = false) {
    await page.evaluate(({ sample, end }) => window.__voice.frames.at(-1)({
      frames: new Float32Array(1600).fill(sample).buffer, end, quietTailMs: end ? 500 : 0,
    }), { sample, end });
  }
  async function frame(sample, end = false, status = 200) {
    const accepted = page.waitForResponse(response => new URL(response.url()).pathname === base + "/pcm");
    await feed(sample, end);
    const response = await accepted;
    assert.equal(response.status(), status);
    return response.json();
  }

  await page.goto(origin.href, { waitUntil: "domcontentloaded" });
  if (!await button("Ayarlar ve araçlar").isVisible()) await button("AURA kısayolları").click();
  await button("Ayarlar ve araçlar").click();
  await button("Sesli sohbet").click();
  await button("Yerel ses hazırlığını kontrol et").click();

  const started = page.waitForResponse(response => new URL(response.url()).pathname === base && response.request().method() === "POST");
  await button(startLabel).click();
  assert.equal((await (await started).json()).acoustic_turn_reset, 1);
  await page.waitForFunction(() => window.__voice.captures === 1 && window.__voice.frames.length === 1);
  const ownSession = starts[0];
  const before = await observe();
  assert.equal((await frame(.75)).wake_detected, true);
  holdFault = true;
  await feed(.5, true);
  await wait(() => Boolean(releaseHeld), "real Core native failure was never held");
  assert.deepEqual(realFault.detail, { code: "local_acoustic_turn_lost", session_id: ownSession });

  await feed(.125, true); // Queued while the old HTTP response is held.
  releaseHeld();
  releaseHeld = undefined;
  await page.waitForFunction(() => window.__voice.inputResets.length === 1 || window.__voice.tracks[0].stops === 1);
  assert.equal(await page.evaluate(() => window.__voice.tracks[0].stops), 0,
    "the exact recognized native failure must not tear down the opted-in track");
  await feed(.375, true); // An already-enqueued Worklet message before reset ACK.
  await pause(85);
  assert.deepEqual(wire.flatMap(row => row.slice(1)), [.75, .5]);
  assert.equal(await page.evaluate(() => window.__voice.tracks[0].stops), 0);
  assert.equal((await observe()).requests, before.requests);
  assert.equal((await observe()).speech.length, before.speech.length);
  assert.equal(await page.getByText("Son sesli sohbet yanıtının süreleri", {exact:true}).count(), 0);

  await page.evaluate(() => {
    const reset = window.__voice.inputResets[0];
    if (reset.operation.discardAfterNativeTurn !== 1) throw Error("wrong local reset");
    reset.acknowledge(1);
  });
  await page.getByText("Bu sesli istek tamamlanmadı. Mikrofon açık; yeni bir istek için Hey AURA de.", { exact: true }).waitFor();
  assert.equal((await frame(.125, true)).transcript, "");
  const afterAmbient = await observe();
  assert.equal(afterAmbient.requests, before.requests);
  assert.equal(afterAmbient.catalog_checks, before.catalog_checks);
  assert.equal((await frame(.75)).wake_detected, true);
  await frame(.975, true);
  await page.waitForFunction(() => window.__voice.sources === 1);
  const after = await observe();
  assert.deepEqual(after.speech.slice(before.speech.length), ["Misket"]);
  assert.equal(after.requests, before.requests + 1);
  assert.deepEqual(starts, [ownSession]);
  assert.deepEqual(stops, []);
  assert.ok(wire.every(row => row[0] === ownSession));
  assert.equal((await page.request.post(new URL("/api/browser-test/release-atomic-writer", origin).href)).status(), 200);
  await page.evaluate(() => window.__voice.outputs.at(-1).onended());
  // Honor the real playback echo fence before issuing a new independent wake.
  for (let i = 0; i < 6; i++) { await frame(0); await pause(100); }

  // A 409 carrying another session's marker must still take the old strict
  // fail-closed path, not resume, reset, or request microphone again.
  wrongFault = true;
  assert.equal((await frame(.75)).wake_detected, true);
  await frame(.5, true, 409);
  await page.waitForFunction(() => window.__voice.tracks[0].stops === 1);
  await wait(async () => (await observe()).state === "idle", "foreign 409 did not retire the microphone");
  assert.equal(await page.evaluate(() => window.__voice.inputResets.length), 1);
  assert.equal(await page.evaluate(() => window.__voice.captures), 1);
  assert.deepEqual(starts, [ownSession]);
  assert.deepEqual(stops, [ownSession]);

  // A new explicit capture is independent. A malformed control ACK cannot
  // release its fence, even after the same typed provider error.
  holdFault = false;
  wrongFault = false;
  await button(startLabel).click();
  await page.waitForFunction(() => window.__voice.captures === 2);
  assert.notEqual(starts[1], ownSession);
  assert.equal((await frame(.75)).wake_detected, true);
  assert.equal((await frame(.5, true, 409)).detail.session_id, starts[1]);
  await page.waitForFunction(() => window.__voice.inputResets.length === 2);
  const oldWireCount = wire.length;
  await feed(.375, true);
  await page.evaluate(() => window.__voice.inputResets.at(-1).acknowledge(99));
  await page.waitForFunction(() => window.__voice.tracks[1].stops === 1);
  await wait(async () => (await observe()).state === "idle", "wrong Worklet reset ACK did not retire capture");
  assert.equal(wire.length, oldWireCount);
  assert.deepEqual(stops, starts);
  assert.equal((await observe()).requests, after.requests);
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log("PASS " + width + ": native failure reset fences old PCM before exact fresh wake; wrong marker closes unchanged consent.");
} finally {
  releaseHeld?.();
  await browser.close();
}
