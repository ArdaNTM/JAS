/** Packaged Chromium → loopback Vite → actual Core with synthetic audio/providers only. */
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { installSyntheticAcousticCapture } from "./acoustic-capture-fixture.mjs";

const origin = new URL(process.env.AURA_TEST_BROWSER_URL);
assert.equal(origin.protocol, "http:");
assert.equal(origin.hostname, "127.0.0.1");
const width = Number(process.env.AURA_TEST_VIEWPORT_WIDTH);
assert.ok([1280,390].includes(width));
const { chromium } = await import(pathToFileURL(process.env.AURA_TEST_PLAYWRIGHT).href);
const browser = await chromium.launch({ executablePath: process.env.AURA_TEST_CHROMIUM, headless: true,
  args: ["--no-sandbox", "--disable-background-networking", "--mute-audio"] });
const endpoint = {
  sessions: "/api/speech/sessions", readiness: "/api/speech/health",
  diagnostics: "/api/speech/live-diagnostics", pcm: "/api/speech/sessions/pcm",
  speak: "/api/speech/sessions/speak", answer: "/api/assistant/respond/stream",
};
const release = () => Promise.withResolvers();
const pause = delay => new Promise(resolve => setTimeout(resolve, delay));
const optional = { comparison: /^\/assets\/LocalAcousticComparison-.*\.js$/,
  model: /^\/assets\/LiveVoiceDiagnostics-.*\.js$/ };
const safePost = new Set([endpoint.sessions, endpoint.pcm, endpoint.pcm + "-batch", endpoint.speak, endpoint.answer,
  "/api/speech/sessions/latency"]);

try {
  const context = await browser.newContext({ viewport: { width, height: 860 }, serviceWorkers: "block",
    hasTouch: width === 390, forcedColors: width === 390 ? "active" : "none", reducedMotion: "reduce" });
  const firstAcknowledged = release(), comparisonJs = release(), modelJs = release(), reportRead = release();
  const comparisonRequested = release(), modelRequested = release();
  const acknowledge = release();
  const precommitStarted = release(), precommitProceed = release(), precommitCommitted = release();
  const precommitAcknowledge = release();
  const nativeReplyComputed = release(), nativeReplyDelivery = release(), nativeReplacementSent = release();
  let silent = false;
  let quietFrames = Promise.resolve();
  try {
    await installSyntheticAcousticCapture(context, { realEventStream: true, realWavDecode: true });
    await context.addInitScript(() => {
      Object.defineProperty(navigator.mediaDevices, "getDisplayMedia", { value: async () => {
        throw Error("No display or real hardware is authorized in this fixture.");
      } });
    });
    const page = await context.newPage();
    const outside = [], errors = [], starts = [], retirements = [], reads = [], assets = [], pcm = [], responses = [], writes = [];
    let confirmations = 0;
    page.setDefaultTimeout(7500);
    page.on("pageerror", error => errors.push(error.message));
    page.on("dialog", dialog => {
      confirmations++;
      assert.match(dialog.message(), /Kulaklıkla kullan.*mikrofon.*Hey AURA/iu);
      void dialog.accept();
    });
    await page.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url()), method = request.method(), pathname = url.pathname;
      if (url.origin !== origin.origin) { outside.push(url.origin); return route.abort(); }
      assert.equal(await request.headerValue("authorization"), null, "Core bearer is never exposed to Chromium");
      for (const [key, matcher] of Object.entries(optional)) {
        if (matcher.test(pathname)) {
          assets.push(key);
          (key === "comparison" ? comparisonRequested : modelRequested).resolve();
          await (key === "comparison" ? comparisonJs : modelJs).promise;
          return route.continue().catch(() => undefined);
        }
      }
      if (pathname === endpoint.readiness && method === "GET") reads.push("readiness");
      if (pathname === endpoint.diagnostics && method === "GET") {
        reads.push("diagnostics");
        await reportRead.promise;
        return route.continue().catch(() => undefined);
      }
      if (pathname === endpoint.sessions && method === "POST") {
        const start = request.postDataJSON();
        assert.equal(start.confirmed, true);
        assert.equal(start.acoustic_chat, true);
        starts.push(start.session_id);
        if (starts.length === 1) {
          // Reserve exactly once in the actual Core, then deliver that
          // success only after the user has canceled the provisional UI.
          const response = await route.fetch();
          assert.ok(response.ok());
          const data = await response.json();
          assert.equal(data.session_id, start.session_id);
          assert.equal(data.state, "listening");
          assert.equal(data.acoustic_start_ready, 1);
          firstAcknowledged.resolve();
          await acknowledge.promise;
          return route.fulfill({ response });
        }
        if (starts.length === 2) {
          precommitStarted.resolve();
          await precommitProceed.promise;
          const response = await route.fetch();
          assert.ok(response.ok());
          assert.equal((await response.json()).session_id, start.session_id);
          precommitCommitted.resolve();
          await precommitAcknowledge.promise;
          return route.fulfill({ response });
        }
        if (starts.length === 3) {
          const response = await route.fetch();
          assert.equal(response.status(), 409);
          const failure = await response.json();
          assert.match(failure.detail, /hazırlığı iptal edildi/iu);
          nativeReplyComputed.resolve();
          await nativeReplyDelivery.promise;
          return route.fulfill({ response });
        }
        if (starts.length === 4) nativeReplacementSent.resolve();
      }
      if (method === "DELETE" && pathname.startsWith(endpoint.sessions + "/")) {
        retirements.push(decodeURIComponent(pathname.slice(endpoint.sessions.length + 1)));
      } else if (method !== "GET" && !safePost.has(pathname)) {
        writes.push(method + " " + pathname);
        return route.abort();
      }
      if (pathname === endpoint.pcm || pathname === endpoint.pcm + "-batch") pcm.push(request.postDataJSON());
      if (pathname === endpoint.answer) responses.push(request.postDataJSON().message);
      return route.continue();
    });

    const button = name => page.getByRole("button", { name, exact: true });
    const start = button("Hey AURA ile Türkçe sohbet başlat");
    const cancel = button("Başlatmayı iptal et");
    const stop = button("Mikrofonu kapat");
    const comparison = page.getByText("Kayıtlı ses ölçümlerini karşılaştır", { exact: true });
    const model = page.getByText("Yerel sohbet modeli ölçümleri", { exact: true });
    const loading = page.getByText("Ölçüm bölümü yükleniyor…", { exact: true });
    const compareFile = page.getByLabel("Önceki ölçüm", { exact: true });
    const readReport = button("Ölçümleri oku");
    const status = async () => {
      const response = await page.request.get(new URL("/api/browser-test/observation", origin).href);
      assert.equal(response.status(), 200);
      return response.json();
    };
    const device = () => page.evaluate(() => ({
      captures: window.__voice.captures, frames: window.__voice.frames.length, sources: window.__voice.sources,
      stoppedSources: window.__voice.stoppedSources, stoppedTracks: window.__voice.tracks.map(track => track.stops),
      closedPorts: window.__voice.closed,
    }));
    async function frame(sample, end) {
      const ack = page.waitForResponse(item => new URL(item.url()).pathname === endpoint.pcm
        && item.request().postDataJSON()?.end === end);
      await page.evaluate(({ sample, end }) => window.__voice.frames.at(-1)({
        frames: new Float32Array(1600).fill(sample).buffer, end, quietTailMs: end ? 500 : 0,
      }), { sample, end });
      assert.equal((await ack).status(), 200);
    }
    const delivered = key => page.waitForResponse(response => optional[key].test(new URL(response.url()).pathname) && response.ok());

    const baseline = await status();
    assert.equal(baseline.state, "idle");
    await page.goto(origin.href, { waitUntil: "domcontentloaded" });
    await button("Ayarlar ve araçlar").click();
    await button("Sesli sohbet").click();
    await comparison.waitFor();
    assert.deepEqual(assets, []);
    assert.deepEqual(reads, []);
    assert.equal(await start.count(), 0, "acoustic selection requires an explicit readiness check");
    await button("Yerel ses hazırlığını kontrol et").click();
    await start.waitFor();
    await start.click();
    await firstAcknowledged.promise;
    await cancel.waitFor();
    assert.equal((await status()).state, "listening");
    assert.deepEqual(await device(), { captures: 0, frames: 0, sources: 0, stoppedSources: 0, stoppedTracks: [], closedPorts: 0 });
    await comparison.press("Enter");
    await loading.waitFor();
    await comparisonRequested.promise;
    assert.deepEqual(assets, ["comparison"]);
    assert.equal(await compareFile.count(), 0);
    await comparison.press("Enter");
    await loading.waitFor({ state: "detached" });
    assert.equal(await comparison.evaluate(node => document.activeElement === node), true);
    const stopPending = page.waitForResponse(item => item.request().method() === "DELETE"
      && new URL(item.url()).pathname === endpoint.sessions + "/" + starts[0]);
    await cancel.click();
    await cancel.waitFor({ state: "detached" });
    const comparisonDelivered = delivered("comparison");
    comparisonJs.resolve();
    await comparisonDelivered;
    assert.equal(await compareFile.count(), 0);
    assert.equal((await stopPending).status(), 200, "cancel must retire the reserved session before its start acknowledgment arrives");
    assert.equal((await status()).state, "idle");
    assert.equal((await device()).captures, 0, "late approved response must never open canceled capture");
    await comparison.press("Enter");
    await compareFile.waitFor();
    await comparison.press("Enter");
    await compareFile.waitFor({ state: "detached" });
    assert.deepEqual(reads, ["readiness"]);
    assert.deepEqual(responses, []);
    assert.deepEqual(pcm, []);

    await start.click();
    await precommitStarted.promise;
    await cancel.waitFor();
    const beforeCore = page.waitForResponse(item => item.request().method() === "DELETE"
      && new URL(item.url()).pathname === endpoint.sessions + "/" + starts[1]);
    await cancel.click();
    assert.equal((await beforeCore).status(), 404, "the first retirement can reach local Core before POST");
    assert.equal((await status()).state, "idle");
    assert.equal((await device()).captures, 0);
    precommitProceed.resolve();
    await precommitCommitted.promise;
    assert.equal((await status()).state, "listening");
    assert.equal((await device()).captures, 0, "precommit race never opens the canceled microphone");
    const afterCore = page.waitForResponse(item => item.request().method() === "DELETE"
      && new URL(item.url()).pathname === endpoint.sessions + "/" + starts[1]);
    precommitAcknowledge.resolve();
    assert.equal((await afterCore).status(), 200, "late ACK retries a previously missing exact id only");
    assert.equal((await status()).state, "idle");
    assert.equal((await device()).captures, 0);

    const testControl = async name => {
      const result = await page.request.post(new URL("/api/browser-test/" + name, origin).href);
      assert.equal(result.status(), 200);
    };
    await testControl("hold-recognizer-setup");
    await start.click();
    await cancel.waitFor();
    // The real Core has received the POST and owns its native preparation
    // mutex, yet it has not started an acoustic session.
    const nativeDeadline = Date.now() + 4000;
    while (!(await status()).recognizer_setup_entered) {
      assert.ok(Date.now() < nativeDeadline, "Core never entered the controlled setup");
      await pause(25);
    }
    assert.equal((await status()).state, "idle");
    const nativeCancel = page.waitForResponse(item => item.request().method() === "DELETE"
      && new URL(item.url()).pathname === endpoint.sessions + "/" + starts[2]);
    await cancel.click();
    assert.equal((await nativeCancel).status(), 200, "exact accepted pending setup can retire before commit");
    assert.equal((await device()).captures, 0);
    await start.click();
    await nativeReplacementSent.promise;
    assert.equal((await status()).state, "idle");
    assert.equal((await device()).captures, 0);
    await testControl("release-recognizer-setup");
    await nativeReplyComputed.promise;
    await stop.waitFor();
    await page.waitForFunction(() => window.__voice.frames.length === 1);
    const activeId = starts[3];
    assert.notEqual(activeId, starts[0]);
    assert.equal((await status()).state, "listening");
    assert.deepEqual((await device()).stoppedTracks, [0]);
    assert.deepEqual(retirements, [starts[0], starts[1], starts[1], starts[2]],
      "replacement started while both retired responses were still withheld");
    acknowledge.resolve();
    nativeReplyDelivery.resolve();
    assert.deepEqual(reads, ["readiness"], "authoritative start must not read health again");
    await model.press("Enter");
    await loading.waitFor();
    await modelRequested.promise;
    await frame(.75, false);
    await frame(1.16, true); // Use the fixture's finite real response and normal Core speech path.
    await page.waitForFunction(() => window.__voice.sources === 1);
    silent = true;
    quietFrames = (async () => {
      while (silent) {
        await pause(120);
        if (silent) await frame(0, false);
      }
    })();
    quietFrames.catch(() => {});
    const live = await status();
    assert.equal(live.requests, baseline.requests + 1);
    assert.deepEqual(live.speech, [...baseline.speech, "İlk ses onaylandı."],
      "Core synthesized its local fixture while the chunk was held");
    assert.equal(assets.filter(value => value === "model").length, 1);
    assert.equal(await readReport.count(), 0);
    await model.press("Enter");
    await loading.waitFor({ state: "detached" });
    const modelDelivered = delivered("model");
    modelJs.resolve();
    await modelDelivered;
    assert.equal(await readReport.count(), 0, "late module delivery cannot mount closed diagnostics");
    await model.press("Enter");
    await readReport.waitFor();
    assert.deepEqual(reads, ["readiness"]);
    const reading = page.waitForRequest(item => new URL(item.url()).pathname === endpoint.diagnostics);
    await readReport.click();
    await reading;
    const readCanceled = page.waitForEvent("requestfailed", { predicate: item =>
      new URL(item.url()).pathname === endpoint.diagnostics && item.failure()?.errorText === "net::ERR_ABORTED" });
    await model.press("Enter");
    await readCanceled;
    reportRead.resolve();
    await model.press("Enter");
    await readReport.waitFor();
    assert.deepEqual(reads, ["readiness", "diagnostics"]);
    assert.deepEqual((await device()).stoppedTracks, [0], "optional UI cannot release or recreate authorized capture");
    assert.equal(await stop.isVisible(), true);

    silent = false;
    await quietFrames;
    const exactDeletion = page.waitForResponse(item => item.request().method() === "DELETE"
      && new URL(item.url()).pathname === endpoint.sessions + "/" + activeId);
    await stop.click();
    assert.equal((await exactDeletion).status(), 200);
    assert.equal((await status()).state, "idle");
    const finished = await device();
    assert.deepEqual(finished, { captures: 1, frames: 1, sources: 1, stoppedSources: 1, stoppedTracks: [1], closedPorts: 1 });
    const count = pcm.length;
    await page.evaluate(() => window.__voice.frames.at(-1)({
      frames: new Float32Array(1600).fill(.75).buffer, end: true, quietTailMs: 500,
    }));
    await model.press("Enter");
    await model.press("Enter");
    await readReport.waitFor();
    assert.equal(pcm.length, count, "stale worklet delivery after explicit stop cannot send audio");
    assert.ok(pcm.length >= 2 && pcm.every(item => item.session_id === activeId));
    assert.deepEqual(retirements, [starts[0], starts[1], starts[1], starts[2], starts[3]]);
    assert.equal(starts.length, 4);
    assert.equal(confirmations, 4);
    assert.deepEqual(assets, ["comparison", "model"]);
    assert.deepEqual(reads, ["readiness", "diagnostics"]);
    assert.equal(responses.length, 1, "only the explicit synthetic utterance reached inference");
    assert.deepEqual(await device(), finished);
    assert.deepEqual(outside, []);
    assert.deepEqual(errors, []);
    assert.deepEqual(writes, []);
    console.log(`PASS ${width}: actual Core retired before network admission, during native setup, and after commit; only current explicit start captured.`);
  } finally {
    silent = false;
    firstAcknowledged.resolve();
    precommitProceed.resolve();
    precommitAcknowledge.resolve();
    nativeReplyDelivery.resolve();
    comparisonJs.resolve();
    modelJs.resolve();
    reportRead.resolve();
    acknowledge.resolve();
    await context.close();
    await quietFrames.catch(() => undefined);
  }
} finally { await browser.close(); }
