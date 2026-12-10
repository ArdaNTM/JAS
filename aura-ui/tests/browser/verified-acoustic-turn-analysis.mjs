/** Exact AURA UI + real loopback Core and synthetic Ollama/Piper/recognizer.
 * Download contains stage durations only. Never invoke a physical device. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { installSyntheticAcousticCapture } from "./acoustic-capture-fixture.mjs";

async function verify() {
const origin = new URL(process.env.AURA_TEST_BROWSER_URL);
assert.equal(origin.protocol, "http:");
assert.equal(origin.hostname, "127.0.0.1");
const stock = process.argv.includes("--expect-old-missing-turn-analysis");
const rejectPanel = process.argv.includes("--reject-turn-panel");
const width = Number(process.env.AURA_TEST_VIEWPORT_WIDTH ?? "1280");
assert.ok(width === 390 || width === 1280);
const { chromium } = await import(pathToFileURL(process.env.AURA_TEST_PLAYWRIGHT).href);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const browser = await chromium.launch({ executablePath: process.env.AURA_TEST_CHROMIUM, headless: true,
  args: ["--no-sandbox", "--disable-background-networking", "--mute-audio"] });
let context, stopQuiet;
try {
  context = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: width < 500,
    acceptDownloads: true, serviceWorkers: "block" });
  await installSyntheticAcousticCapture(context, { realEventStream: true, realWavDecode: true });
  const page = await context.newPage();
  page.setDefaultTimeout(7500);
  const errors = [], external = [], violations = [], modelTurns = [];
  let panelRequests = 0, releaseHealthyAck, heldHealthyAck = false;
  let delayHealthyAck = false;
  page.on("pageerror", error => errors.push(error.message));
  page.on("dialog", dialog => { assert.match(dialog.message(), /Kulaklıkla kullan/); void dialog.accept(); });
  await page.route("**/*", async route => {
    const req = route.request();
    if (new URL(req.url()).origin !== origin.origin) { external.push(req.url()); return route.abort(); }
    if (await req.headerValue("authorization") !== null) violations.push("a bearer reached browser traffic");
    const path = new URL(req.url()).pathname;
    if (path === "/api/assistant/respond/stream" && req.method() === "POST") modelTurns.push(req.postDataJSON());
    if (/\/assets\/LocalAcousticTurnTrace-[^/]+\.js$/u.test(path)) {
      panelRequests++;
      if (rejectPanel) return route.abort();
    }
    // Strip no server fields. Delay delivery of the actual healthy Core
    // acknowledgement past native source end, not the source itself.
    if (delayHealthyAck && path === "/api/speech/sessions/speak" && req.method() === "POST") {
      delayHealthyAck = false;
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      heldHealthyAck = true;
      await new Promise(resolve => { releaseHealthyAck = resolve; });
      return route.fulfill({ response }).catch(() => undefined);
    }
    return route.continue();
  });
  const button = name => page.getByRole("button", { name, exact: true });
  const trace = name => page.getByText("Son sesli turun aşamaları: " + name, { exact: true });
  const oldDownload = button("Yerel ses ölçümünü indir");
  const download = button("Sesli tur aşamalarını indir");
  async function observe() {
    const response = await page.request.get(new URL("/api/browser-test/observation", origin).href);
    assert.equal(response.status(), 200);
    return response.json();
  }
  async function wait(probe, contextName) {
    const deadline = performance.now() + 4200;
    while (performance.now() < deadline) {
      if (await probe()) return;
      await delay(30);
    }
    assert.fail(contextName);
  }
  async function frame(sample, end = false) {
    const next = page.waitForResponse(item => item.url().endsWith("/api/speech/sessions/pcm") &&
      item.request().postDataJSON()?.end === end);
    await page.evaluate(({ sample, end }) => window.__voice.frames.at(-1)({
      frames:new Float32Array(1600).fill(sample).buffer, end, quietTailMs:end ? 500 : 0,
    }), { sample,end });
    assert.equal((await next).status(), 200);
  }
  function keepQuiet() {
    const stopped = Promise.withResolvers();
    const ticker = (async () => {
      while (await Promise.race([delay(190).then(() => true), stopped.promise])) await frame(0);
    })();
    ticker.catch(() => undefined);
    stopQuiet = async () => { stopped.resolve(false); stopQuiet = undefined; await ticker; };
  }
  async function addressed(sample) {
    await stopQuiet?.();
    await frame(.75);
    await frame(sample, true);
    keepQuiet();
  }
  async function readTrace(result, labels, expected, absent) {
    const summary = trace(labels);
    await summary.waitFor();
    if (await summary.evaluate(node => !node.parentElement.open)) await summary.click();
    assert.equal(await page.getByText("Yalnız görülen yazılım aşamaları listelenir. Hoparlörden ne duyulduğu ölçülmez.",
      { exact:true }).count(), 1);
    const saved = page.waitForEvent("download");
    await download.click();
    const document = await saved;
    assert.equal(document.suggestedFilename(), "aura-yerel-ses-turu.json");
    const bytes = await readFile(await document.path(), "utf8");
    assert.ok(bytes.length < 2048);
    assert.doesNotMatch(bytes, /İlk ses boş|Yarim kalan|Yeni yanıt sağlam|yalniz-sentetik|session_id|speech_request_id|audio_base64|https?:|Bearer|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-/iu);
    const receipt = JSON.parse(bytes);
    assert.deepEqual(Object.keys(receipt), ["format", "birim", "kapsam", "cihaz_olcumu", "sonuc", "sessizlik_esigi",
      "son_paketten_taninan_metne", "taninan_metinden_istek_kabulune", "istek_kabulunden_sona", "asamalar",
      "ilk_grafik_bekleme_dagilimi", "ilk_grafik_kabul_edildi", ...(expected.includes("first-text") ? ["yerel_cekirdek"] : [])]);
    assert.equal(receipt.format, "aura.yerel-akustik-tur.v1");
    assert.equal(receipt.birim, "ms");
    assert.equal(receipt.cihaz_olcumu, false);
    assert.equal(receipt.sonuc, result);
    assert.equal(receipt.sessizlik_esigi, 500);
    for (const key of ["son_paketten_taninan_metne", "taninan_metinden_istek_kabulune", "istek_kabulunden_sona"]) {
      assert.ok(Number.isFinite(receipt[key]) && receipt[key] >= 0);
    }
    const names = receipt.asamalar.map(point => point.ad);
    assert.equal(new Set(names).size, names.length);
    assert.ok(expected.every(stage => names.includes(stage)));
    assert.ok(absent.every(stage => !names.includes(stage)));
    let last = 0;
    for (const point of receipt.asamalar) {
      assert.deepEqual(Object.keys(point), ["ad", "kabulden_sonra"]);
      assert.ok(Number.isFinite(point.kabulden_sonra) && point.kabulden_sonra >= last
        && point.kabulden_sonra <= receipt.istek_kabulunden_sona);
      last = point.kabulden_sonra;
    }
    const rows = receipt.ilk_grafik_bekleme_dagilimi;
    assert.ok(rows.every(row => Number.isFinite(row.sure) && row.sure >= 0));
    const graph = receipt.asamalar.find(point => point.ad === "audio-graph");
    assert.equal(receipt.ilk_grafik_kabul_edildi, Boolean(graph));
    assert.ok(Math.abs(rows.reduce((total,row) => total + row.sure, 0) - (
      receipt.son_paketten_taninan_metne + receipt.taninan_metinden_istek_kabulune
        + (graph?.kabulden_sonra ?? receipt.istek_kabulunden_sona))) <= .005);
    assert.ok(!rows.some(row => row.ad === "tts-ack" || row.ad === "model-terminal"));
    if (!graph) assert.equal(rows.at(-1).ad, "unresolved-at-stop");
    const core = receipt.yerel_cekirdek;
    if (expected.includes("first-text")) {
      assert.deepEqual(Object.keys(core), ["kabulden_modele","model_katalog_kontrolu","model_baslangicindan_ilk_metne"]);
      assert.ok(Object.values(core).every(value => Number.isSafeInteger(value) && value >= 0));
      assert.ok(core.model_katalog_kontrolu <= core.kabulden_modele, "catalog is an inner admission stage");
    } else assert.equal(core, undefined, "a refused model cannot fabricate Core first-text metrics");
    // Never print or retain the transcript. Report order and outcome only.
    console.log("Trace " + result + ": " + names.join(" → "));
    return receipt;
  }

  await page.goto(origin.href, { waitUntil:"domcontentloaded" });
  assert.equal(await page.evaluate(() => window.__voice.captures), 0);
  const settings = button("Ayarlar ve araçlar");
  if (!await settings.isVisible()) await button("AURA kısayolları").click();
  await settings.click();
  await button("Sesli sohbet").click();
  await button("Yerel ses hazırlığını kontrol et").click();
  const start = button("Hey AURA ile Türkçe sohbet başlat");
  await start.click();
  await page.waitForFunction(() => window.__voice.frames.length === 1);
  assert.equal(await download.count(), 0, "capture alone is not a trace");
  assert.equal((await observe()).requests, 0);
  assert.equal(panelRequests, 0, "current diagnostic UI code doesn't load during consent or capture");

  await addressed(.99);
  await page.getByText("İlk yanıt sesi oynatılamadı.", { exact:true }).first().waitFor();
  await wait(async () => (await observe()).silent_provider_closed, "native held model failed to retire");
  const silent = await observe();
  assert.equal(silent.silent_ack_waiting, true);
  assert.equal(silent.silent_ack_released, false);
  assert.equal(await page.evaluate(() => window.__voice.sources), 0, "digital silence is not playback");
  assert.equal(await oldDownload.count(), 0, "failed reply cannot unlock the completed receipt");
  if (stock) {
    assert.equal(await trace("Seslendirme veya oynatma tamamlanmadı").count(), 0);
    assert.equal(await download.count(), 0);
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    assert.deepEqual(violations, []);
    console.log("BASELINE native acoustic turn analysis: first matched packet failed, but all diagnostic download was unavailable.");
    return;
  }
  if (rejectPanel) {
    await page.getByText("Bu ölçüm bölümü yüklenemedi. Ses oturumu etkilenmedi.",{exact:true}).waitFor();
    assert.equal(panelRequests,1);
    assert.equal(await download.count(),0);
  } else {
    await readTrace("audio-error", "Seslendirme veya oynatma tamamlanmadı",
      ["model-request","first-text","tts-request","audio-event"], ["model-terminal","tts-ack","audio-graph","first-end"]);
    assert.equal(panelRequests,1);
  }

  // A new addressed final can open while the old failed audio response
  // has still never acknowledged. Its separate receipt is not the old one.
  delayHealthyAck = !rejectPanel;
  await addressed(.999);
  await page.waitForFunction(() => window.__voice.sources === 1);
  assert.equal(await download.count(), 0, "a new in-flight reply does not expose the previous trace");
  assert.equal((await observe()).recovery_context_valid, true);
  assert.equal((await observe()).silent_ack_released, false);
  assert.equal((await page.request.post(new URL("/api/browser-test/release-silent-ack", origin).href)).status(), 200);
  await page.evaluate(() => window.__voice.outputs.at(-1).onended());
  if (!rejectPanel) {
    await wait(() => heldHealthyAck && releaseHealthyAck, "the current healthy Core ACK must really be held");
    assert.equal(await trace("Yanıt tamamlandı").count(),0,"natural end alone is not a successful receipt");
    releaseHealthyAck();
    const completed = await readTrace("complete", "Yanıt tamamlandı",
      ["model-request","first-text","model-terminal","tts-request","tts-ack","audio-event","audio-graph","first-end"], []);
    assert.ok(completed.asamalar.findIndex(point=>point.ad === "first-end") < completed.asamalar.findIndex(point=>point.ad === "tts-ack"),
      "trace must report real order when the exact valid ACK arrives last");
  }
  assert.equal(modelTurns.length, 2);
  assert.deepEqual(modelTurns[1].history, []);
  assert.equal(await page.evaluate(() => window.__voice.stoppedSources), 0);

  if (rejectPanel) {
    assert.equal(await page.evaluate(() => window.__voice.captures), 1);
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    assert.deepEqual(violations, []);
    console.log(`PASS ${width}: rejected optional trace chunk did not alter native voice recovery or capture.`);
    return;
  }

  await delay(510); // genuine production echo guard; no bypass or new microphone
  await addressed(.1);
  await wait(async () => (await observe()).requests === 3, "held model did not start");
  // First accepted text is shown before a speakable sentence can exist.
  await page.getByText("Tanıma sonrası ilk yanıt metni", { exact:true }).waitFor({ state:"attached" });
  await button("Kes ve dinle").last().click();
  await wait(async () => (await observe()).retired, "manual cut didn't close actual model socket");
  await readTrace("cut", "Sesli tur kesildi", ["model-request","first-text"],
    ["model-terminal","tts-request","tts-ack","audio-event","audio-graph","first-end"]);
  assert.equal(await oldDownload.count(), 0);
  assert.equal(await page.evaluate(() => window.__voice.captures), 1);

  const refused = await page.request.post(new URL("/api/browser-test/refuse-next-trace-catalog", origin).href);
  assert.deepEqual(await refused.json(),{ refuse_next:true });
  await addressed(.5);
  await readTrace("model-error", "Yerel model yanıtı tamamlanmadı", ["model-request"],
    ["first-text","model-terminal","tts-request","tts-ack","audio-event","audio-graph","first-end"]);
  assert.equal((await observe()).requests,3,"the refused model is never contacted");
  assert.equal(await oldDownload.count(), 0);

  await stopQuiet?.();
  await button("Mikrofonu kapat").last().click();
  await wait(async () => (await observe()).state === "idle", "explicit stop did not retire the approved Core session");
  assert.equal(await download.count(), 0, "closed session cannot preserve the old local trace");
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  assert.deepEqual(violations, []);
  console.log(`PASS ${width}: exact native failure/recovery/cut traces expose only measured software stages and clear on capture close.`);
} finally { await stopQuiet?.().catch(() => undefined); await context?.close(); await browser.close(); }

}
await verify();
