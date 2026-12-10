/** Production browser proxy + actual Core/NDJSON/SSE, with synthetic adapters only. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { pathToFileURL, fileURLToPath } from "node:url";
import { installSyntheticAcousticCapture } from "./acoustic-capture-fixture.mjs";
import { inspectLocalAcousticImports } from "./local-acoustic-import.mjs";

const origin = new URL(process.env.AURA_TEST_BROWSER_URL);
assert.equal(origin.protocol, "http:");
assert.equal(origin.hostname, "127.0.0.1");
const { chromium } = await import(pathToFileURL(process.env.AURA_TEST_PLAYWRIGHT).href);
const browser = await chromium.launch({ executablePath: process.env.AURA_TEST_CHROMIUM, headless: true,
  args: ["--no-sandbox", "--disable-background-networking", "--mute-audio"] });
const pause = delay => new Promise(resolve => setTimeout(resolve, delay));
let stopFixtureSilence = async () => {};
const releaseRedundantRead = Promise.withResolvers();
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: "block" });
  await installSyntheticAcousticCapture(context, { realEventStream: true, realWavDecode: true });
  // Count actual bundled React render commits, not UI mutations or timings.
  // Inspect only the synthetic marker, never save component state or audio.
  await context.addInitScript(() => {
    window.__fixtureReact = { commits: 0, renderers: 0, sawRawAssistantPhrase: false };
    const stats = window.__fixtureReact;
    window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      supportsFiber: true,
      inject() { return ++stats.renderers; },
      onCommitFiberRoot(_renderer, root) {
        stats.commits++;
        for (const pending = [root.current]; pending.length > 0;) {
          const fiber = pending.pop();
          if (!fiber) continue;
          if (fiber.tag === 0) {
            for (let hook = fiber.memoizedState; hook; hook = hook.next) {
              if (Array.isArray(hook.memoizedState) && hook.memoizedState.some(row => row?.role === "assistant"
                && typeof row.content === "string" && row.content.includes("Bugün **iki**"))) {
                stats.sawRawAssistantPhrase = true;
              }
            }
          }
          if (fiber.child) pending.push(fiber.child);
          if (fiber.sibling) pending.push(fiber.sibling);
        }
      },
    };
  });
  const page = await context.newPage();
  const errors = [], external = [], requestText = [], speechRequests = [], outgoingCuts = [];
  let delayDuplicateRead = false;
  let delayedReads = 0;
  let alterNextAcousticAck;
  let alteredAcousticAck = false;
  let legacyMismatch = false;
  let legacyReads = 0;
  page.setDefaultTimeout(7500);
  page.on("pageerror", error => errors.push(error.message));
  page.on("dialog", dialog => { assert.match(dialog.message(), /Kulaklıkla kullan/); void dialog.accept(); });
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin.origin) { external.push(url.origin); return route.abort(); }
    assert.equal(await route.request().headerValue("authorization"), null, "Core bearer never enters the browser");
    if (delayDuplicateRead && url.pathname === "/api/speech/health" && route.request().method() === "GET") {
      delayedReads++;
      await releaseRedundantRead.promise;
      return route.continue().catch(() => undefined);
    }
    if (alterNextAcousticAck && url.pathname === "/api/speech/sessions" && route.request().method() === "POST") {
      const mode = alterNextAcousticAck;
      alterNextAcousticAck = undefined;
      const response = await route.fetch();
      const body = await response.json();
      alteredAcousticAck = response.ok() && body.acoustic_chat === true && body.acoustic_start_ready === 1;
      if (mode === "unknown") return route.fulfill({ response, json: { ...body, acoustic_start_ready: 2 } });
      if (mode === "incomplete") {
        delete body.pcm_batch_max;
        return route.fulfill({ response, json: body });
      }
      delete body.acoustic_start_ready;
      legacyMismatch = true;
      return route.fulfill({ response, json: body });
    }
    if (legacyMismatch && url.pathname === "/api/speech/health" && route.request().method() === "GET") {
      legacyMismatch = false;
      legacyReads++;
      const response = await route.fetch();
      const body = await response.json();
      return route.fulfill({ response, json: { ...body, sherpa_onnx: { ...body.sherpa_onnx, asr_language: "en" } } });
    }
    if (url.pathname === "/api/speech/sessions/speak") speechRequests.push(route.request().postDataJSON());
    if (url.pathname === "/api/speech/sessions/interrupt") outgoingCuts.push(route.request().postDataJSON());
    if (url.pathname === "/api/assistant/respond/stream") {
      const body = route.request().postDataJSON();
      assert.equal(await route.request().headerValue("x-aura-voice-terminal"), body.live_voice ? "1" : null);
      requestText.push(body.message);
    }
    return route.continue();
  });
  const observation = async () => {
    const reply = await page.request.get(new URL("/api/browser-test/observation", origin).href);
    assert.equal(reply.status(), 200);
    return reply.json();
  };
  const wait = async (probe, label) => {
    const until = performance.now() + 2100;
    while (performance.now() < until) {
      if (await probe()) return;
      await pause(20);
    }
    assert.fail(label);
  };
  async function frame(sample, end) {
    const received = page.waitForResponse(reply => reply.url().endsWith("/api/speech/sessions/pcm")
      && reply.request().postDataJSON()?.end === end);
    await page.evaluate(({ sample, end }) => window.__voice.frames.at(-1)({
      frames: new Float32Array(1600).fill(sample).buffer, end, quietTailMs: end ? 500 : 0,
    }), { sample, end });
    assert.equal((await received).status(), 200);
  }
  async function addressed(sample) {
    await frame(.75, false);
    await frame(sample, true);
  }
  function keepFixtureQuiet() {
    // Actual capture continuously supplies frames during file/UI checks.
    // Keep that behavior without lengthening or bypassing the watchdog.
    const complete = Promise.withResolvers();
    const quiet = (async () => {
      while (await Promise.race([pause(240).then(() => true), complete.promise])) await frame(0, false);
    })();
    quiet.catch(() => {});
    stopFixtureSilence = async () => {
      complete.resolve(false);
      await quiet;
    };
  }

  await page.goto(origin.href, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Ayarlar ve araçlar", exact: true }).click();
  await page.getByRole("button", { name: "Sesli sohbet", exact: true }).click();
  await page.getByRole("button", { name: "Yerel ses hazırlığını kontrol et", exact: true }).click();
  const receiptButton = page.getByRole("button", { name: "Yerel ses ölçümünü indir", exact: true });
  const receiptPaths = [];
  async function localReceipt() {
    const saved = page.waitForEvent("download");
    await receiptButton.click();
    const item = await saved;
    assert.equal(item.suggestedFilename(), "aura-ses-olcum.json");
    const path = await item.path();
    receiptPaths.push(path);
    const content = await readFile(path, "utf8");
    assert.ok(content.length < 4096);
    assert.ok(!/(yalniz-sentetik|Yarim kalan|Evet|Yeni yanit|Peki|127\.0\.0\.1|https?:|Bearer|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-)/iu.test(content));
    const result = JSON.parse(content);
    assert.deepEqual(Object.keys(result), [
      "bicim", "birim", "kapsam", "cihaz_olcumu", "son_sesli_blok_tahmini_aktarimi_iceriyor", "asamalar", "ayri_olcum",
    ]);
    assert.equal(result.bicim, "aura.yerel-akustik-olcum.v1");
    assert.equal(result.birim, "ms");
    assert.equal(result.cihaz_olcumu, false);
    assert.deepEqual(Object.keys(result.ayri_olcum), ["ilk_istekten_sunucu_dogrulamasina"]);
    assert.ok(Object.values(result.asamalar).every(item => typeof item === "number" && Number.isFinite(item) && item >= 0));
    const stages = result.asamalar;
    assert.ok(Math.abs(stages.son_sesli_bloktan_oynatma_kabulune_tahmin - (
      stages.sessizlik_esigi + (stages.son_paketin_tarayıcıya_aktarımı ?? 0)
      + stages.son_paketten_taninan_metne + stages.taninan_metinden_oynatma_kabulune
    )) <= .002, "ack is reported separately, not added to the total");
    return result;
  }

  const start = page.getByRole("button", { name: "Hey AURA ile Türkçe sohbet başlat", exact: true });
  await start.waitFor();
  assert.equal(await page.evaluate(() => window.__voice.captures), 0);
  // Only an extra independent readiness GET is stalled. The actual
  // Core session still verifies its configured model and prepares capture.
  delayDuplicateRead = true;
  await start.click();
  await wait(async () => page.evaluate(() => window.__voice.frames.length === 1),
    "explicit local start waits improperly on duplicate browser readiness GET");
  await addressed(.1);
  await wait(async () => (await observation()).requests === 1, "first provider was not reached");
  assert.deepEqual((await observation()).speech, []);
  assert.equal(await page.evaluate(() => window.__voice.sources), 0);

  await addressed(.3);
  keepFixtureQuiet();
  await wait(async () => (await observation()).retired, "aborting real browser NDJSON never retired the held Ollama socket");
  await wait(async () => (await observation()).requests === 2, "replacement did not reach provider without waiting for old EOF");
  await page.waitForFunction(() => window.__voice.sources === 1);
  const first = await observation();
  assert.deepEqual(first.speech, ["Evet."]);
  assert.equal(first.formatted_tail_released, false, "first clip must schedule before any remaining model text or terminal");
  assert.equal(delayedReads, 0, "the current Core start uses one reviewed POST, not an extra browser GET");
  delayDuplicateRead = false;
  releaseRedundantRead.resolve();
  const replyTimes = page.getByText("Son sesli sohbet yanıtının süreleri", { exact: true });
  await replyTimes.click();
  const firstSignal = page.getByText("İlk ses dosyasındaki belirgin sinyalin başlangıcı (yaklaşık)", { exact: true });
  assert.equal(await firstSignal.count(), 0, "a scheduled but unqualified clip is not a successful diagnosis");
  assert.equal(await receiptButton.count(), 0, "playback which has not ended cannot be exported");
  const release = await page.request.post(new URL("/api/browser-test/release-formatted-tail", origin).href);
  assert.equal(release.status(), 200);
  assert.deepEqual(await release.json(), { released: true });
  await page.evaluate(() => window.__voice.outputs.at(-1).onended());
  await firstSignal.waitFor();
  assert.equal(await receiptButton.count(), 0, "an independently finished first clip must not unlock an incomplete reply receipt");
  await page.waitForFunction(() => window.__voice.sources === 2);
  await page.evaluate(() => window.__voice.outputs.at(-1).onended());
  assert.match(await firstSignal.evaluate(node => node.nextElementSibling.textContent), /^100 ms$/u);
  const eventWait = page.getByText("İlk ses isteğinden ilk ses paketinin tarayıcıya gelişine", { exact: true });
  const eventSchedule = page.getByText("İlk ses paketinden tarayıcının oynatmayı kabul etmesine", { exact: true });
  assert.match(await eventWait.evaluate(node => node.nextElementSibling.textContent), /^\d+ ms$/u);
  assert.match(await eventSchedule.evaluate(node => node.nextElementSibling.textContent), /^\d+ ms$/u);
  const firstReceipt = await localReceipt();
  const stages = firstReceipt.asamalar;
  const textToRequest = stages.istem_kabulunden_ilk_seslendirme_istegine
    - stages.istem_kabulunden_ilk_yanit_metnine;
  const comparison = fileURLToPath(new URL("../../../core/scripts/compare_local_acoustic_receipts.py", import.meta.url));
  const printed = execFileSync(process.env.AURA_TEST_PYTHON, ["-B", comparison, "--temel", receiptPaths.at(-1)], { encoding: "utf8", timeout: 5000 });
  assert.match(printed, /Tanınan metinden istem kabulüne \(hesaplanan\):/u);
  const row = printed.match(/İlk metinden seslendirme isteğine \(hesaplanan\): (\d+(?:,\d+)?) ms/u);
  assert.ok(row);
  assert.ok(Math.abs(Number(row[1].replace(",", ".")) - textToRequest) < .001);
  const estimatedFirstOffset = 10 * Math.round(22050 / 100) * 1000 / 22050; // 10 ms PCM scan windows.
  assert.ok(Math.abs(firstReceipt.asamalar.ilk_dosyada_belirgin_sinyalin_konumu - estimatedFirstOffset) < .001);
  assert.equal(firstReceipt.asamalar.ilk_dosyada_atlanan_kesin_sessizlik, 50);


  const sample = await observation();
  assert.deepEqual(sample.reused, [true, true]);
  assert.equal(sample.catalog_checks, 3);
  assert.equal(sample.catalog_connection_count, 3);
  assert.deepEqual(sample.speech, ["Evet.", "Yeni yanit hazir."]);
  assert.deepEqual(requestText, ["Önce bekleyen örnek.", "Şimdi diğer örnek."]);
  assert.deepEqual(await page.evaluate(() => window.__voice.aborts.slice(0, 1)), ["Önce bekleyen örnek."]);
  assert.equal(await page.locator("#aura-text-panel").isVisible(), false);
  await pause(475);
  await stopFixtureSilence();
  await addressed(.5);
  await wait(async () => (await observation()).catalog_checks === 4, "replacement tag not checked before generation");
  // An old keep-alive connection is not old authorization. A divergent digest
  // must not reach synthesis or stop the explicitly approved listening session.
  const refused = await observation();
  assert.equal(refused.requests, 2);
  assert.equal(await page.evaluate(() => window.__voice.sources), 2);
  assert.equal(refused.state, "listening");
  await receiptButton.waitFor({ state: "detached" });
  await addressed(.65);
  keepFixtureQuiet();
  await wait(async () => (await observation()).speech.length >= 3, "committed reply did not reach local synthesis");
  assert.equal((await observation()).speech[2], "Memnuniyetle yardımcı olurum.",
    "first Piper request must not wait for the already-completed explanation");
  await page.waitForFunction(() => window.__voice.sources === 3);
  const completedPrefix = await observation();
  assert.equal(completedPrefix.retry_sent_terminal, true);
  assert.equal(completedPrefix.explanation_audio_released, false);
  assert.equal(completedPrefix.speech[2], "Memnuniyetle yardımcı olurum.");
  const releaseAudio = await page.request.post(new URL("/api/browser-test/release-explanation-audio", origin).href);
  assert.equal(releaseAudio.status(), 200);
  assert.deepEqual(await releaseAudio.json(), { released: true });
  await page.evaluate(() => window.__voice.outputs.at(-1).onended());
  await page.waitForFunction(() => window.__voice.sources === 4);
  await page.evaluate(() => window.__voice.outputs.at(-1).onended());
  const nextTimes = page.getByText("Son sesli sohbet yanıtının süreleri", { exact: true });
  await nextTimes.waitFor();
  if (!await nextTimes.evaluate(node => node.parentElement.open)) await nextTimes.click();
  const nextReceipt = await localReceipt();
  assert.equal(nextReceipt.asamalar.ilk_dosyada_belirgin_sinyalin_konumu, 0);
  assert.equal("ilk_dosyada_atlanan_kesin_sessizlik" in nextReceipt.asamalar, false);
  assert.equal(nextReceipt.asamalar.sessizlik_esigi, firstReceipt.asamalar.sessizlik_esigi);
  assert.notDeepEqual(nextReceipt.asamalar, firstReceipt.asamalar);
  const compare = fileURLToPath(new URL("../../../core/scripts/compare_local_acoustic_receipts.py",import.meta.url));
  const evidence = execFileSync(process.env.AURA_TEST_PYTHON,[compare,"--temel",receiptPaths[0],"--aday",receiptPaths[1]],
    {encoding:"utf8",timeout:10_000});
  assert.match(evidence,/100,227 → 0 ms \(−100,227 ms\)/u);
  assert.match(evidence,/toplama eklenmedi/u);
  assert.match(evidence,/Kesin dijital sessizlik atlama ayrı bir yazılım ölçümüdür; toplama eklenmedi/u);
  assert.match(evidence,/isteğe bağlı aşamalar karşılaştırılmadı/u);
  assert.doesNotMatch(evidence,/kesin dijital sessizlik: 50 → 0/u);

  assert.match(evidence,/Gerçek hoparlör başlangıcı/u);
  const repeatSummary = execFileSync(process.env.AURA_TEST_PYTHON,[compare,"--sicak",...receiptPaths],
    {encoding:"utf8",timeout:10_000});
  assert.match(repeatSummary,/Sıcak etiketli grup: 2 makbuz/u);
  assert.match(repeatSummary,/etiketlerini kullanıcı belirler/u);
  assert.match(repeatSummary,/atlanan kesin dijital sessizlik: 1\/2 ölçüm/u);
  assert.match(repeatSummary,/dağılımın üst ucu doğrulanmadı/u);
  assert.doesNotMatch(repeatSummary,/gözlemsel P95/u);
  for (const fullPath of receiptPaths) assert.ok(!repeatSummary.includes(fullPath));

  await inspectLocalAcousticImports(page, origin, receiptPaths);

  await stopFixtureSilence();
  const recovered = await observation();
  assert.deepEqual(recovered.reused, [true, true, true]);
  assert.equal(recovered.catalog_checks, 5);
  assert.equal(recovered.catalog_connection_count, 5);
  assert.deepEqual(recovered.speech, [
    "Evet.", "Yeni yanit hazir.", "Memnuniyetle yardımcı olurum.", "İkinci açıklamayı da birlikte gözden geçirebiliriz.",
  ]);
  assert.deepEqual(requestText, ["Önce bekleyen örnek.", "Şimdi diğer örnek.",
    "Geçersiz modelle yanıt verme.", "Düzelince yeniden yanıtla."]);

  keepFixtureQuiet();
  await pause(475);
  await stopFixtureSilence();
  await addressed(.9);
  keepFixtureQuiet();
  await wait(async () => (await observation()).paragraph_partial_sent, "fragmented paragraph was not submitted by Core");
  await pause(50);
  assert.equal((await observation()).speech.length, 4, "single newline and incomplete CRLF cannot start speech");
  const releaseBoundary = await page.request.post(new URL("/api/browser-test/release-bare-paragraph-boundary", origin).href);
  assert.equal(releaseBoundary.status(), 200);
  await wait(async () => (await observation()).speech.at(-1) === "Hayır",
    "model-generated complete negative response must not wait on remaining explanation");
  await page.waitForFunction(() => window.__voice.sources === 5);
  assert.equal((await observation()).paragraph_tail_released, false);
  assert.equal((await page.request.post(new URL("/api/browser-test/release-bare-paragraph-tail", origin).href)).status(), 200);
  await page.evaluate(() => window.__voice.outputs.at(-1).onended());
  await page.waitForFunction(() => window.__voice.sources === 6);
  await page.evaluate(() => window.__voice.outputs.at(-1).onended());
  assert.deepEqual((await observation()).speech.slice(-2), ["Hayır", "Bu koşulda farklı çalışır."]);
  await stopFixtureSilence();

  keepFixtureQuiet();
  await pause(475);
  await stopFixtureSilence();
  await addressed(.975);
  keepFixtureQuiet();
  await wait(async () => (await observation()).atomic_body_sent, "complete short answer never reached the actual ASGI writer");
  await wait(async () => (await observation()).speech.at(-1) === "Misket",
    "already committed short answer must not require a separate writer turn");
  await page.waitForFunction(() => window.__voice.sources === 7);
  const packet = await observation();
  assert.equal(packet.atomic_has_terminal, true);
  assert.equal(packet.atomic_writer_released, false);
  assert.equal((await page.request.post(new URL("/api/browser-test/release-atomic-writer", origin).href)).status(), 200);
  await page.evaluate(() => window.__voice.outputs.at(-1).onended());
  await stopFixtureSilence();

  keepFixtureQuiet();
  await pause(475);
  await stopFixtureSilence();
  await addressed(.99);
  keepFixtureQuiet();
  const silentWarning = page.getByText("Gelen ses parçası tamamen sessizdi ve oynatılmadı.", { exact: true });
  await silentWarning.waitFor();
  await wait(async () => (await observation()).silent_ack_waiting, "silent clip ACK was never held");
  await wait(async () => (await observation()).silent_provider_closed,
    "a matched invalid first clip must retire the native text stream without model EOF");
  const warnings = await observation();
  assert.equal(warnings.silent_ack_released, false);
  await page.getByText("İlk yanıt sesi oynatılamadı.", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.__voice.sources), 7, "digital-zero does not become guessed speech");
  const failedRequest = speechRequests.find(row => row.text === "İlk ses boş.");
  assert.ok(failedRequest);
  // There is no physical echo, but observe the exact production quiet fence.
  await pause(475);
  await stopFixtureSilence();
  await addressed(.999);
  keepFixtureQuiet();
  await wait(async () => (await observation()).recovery_context_valid,
    "a fresh addressed turn must proceed before the unavailable old ACK");
  await page.waitForFunction(() => window.__voice.sources === 8);
  assert.deepEqual(await page.evaluate(() => window.__voice.ttsAborts), [failedRequest.speech_request_id]);
  assert.equal((await observation()).silent_ack_released, false);
  assert.notEqual(speechRequests.at(-1).speech_request_id, failedRequest.speech_request_id);
  assert.equal(speechRequests.at(-1).text, "Yeni yanıt sağlam.");
  assert.equal((await page.request.post(new URL("/api/browser-test/release-silent-ack", origin).href)).status(), 200);
  await pause(80);
  assert.equal(await page.evaluate(() => window.__voice.stoppedSources), 0, "late old ACK cannot stop new playback");
  await page.evaluate(() => window.__voice.outputs.at(-1).onended());
  await stopFixtureSilence();

  const retiredClips = [failedRequest.speech_request_id];
  for (const [index, stage, sample, Turkish] of [
    [0, "synthesis", 1.02, "Bu ilk klip bekliyor."],
    [1, "decode", 1.06, "Bu ses verisi hazırlanıyor."],
  ]) {
    keepFixtureQuiet();
    await pause(475);
    await stopFixtureSilence();
    if (stage === "decode") await page.evaluate(() => { window.__voice.holdNextDecode = true; });
    await addressed(sample);
    keepFixtureQuiet();
    await wait(async () => (await observation()).cut[stage].synthesis_started, "old true addressed output never started");
    if (stage === "decode") {
      await page.waitForFunction(() => typeof window.__voice.releaseHeldDecode === "function");
      assert.equal((await observation()).cut.decode.ack_waiting, true, "decoded ready arrived before HTTP ACK");
    }
    const remoteCut = speechRequests.at(-1);
    assert.equal(remoteCut.text, Turkish);
    const cut = async target => {
      const response = await page.request.post(new URL("/api/speech/sessions/interrupt", origin).href, {data: {
        session_id: remoteCut.session_id, confirmed: true, target_speech_request_id: target,
        interrupt_request_id: randomUUID(),
      }});
      assert.equal(response.status(), 200);
      return response.json();
    };
    assert.equal((await cut(randomUUID())).applied, false, "an unrelated cut may not retire this turn");
    assert.equal((await observation()).cut[stage].provider_closed, false);
    assert.equal((await cut(remoteCut.speech_request_id)).applied, true);
    await wait(async () => (await observation()).cut[stage].ack_waiting, "the cancelled old TTS ACK wasn't held");
    await wait(async () => (await observation()).cut[stage].provider_closed,
      stage + ": exact nonlocal-ui cut must stop the active original inference without old HTTP ACK or model EOF");
    assert.equal((await observation()).cut[stage].ack_released, false);
    assert.equal(await page.evaluate(() => window.__voice.sources), 8 + index, "pre-start cut can never schedule its target");
    await stopFixtureSilence();
    await addressed(.999);
    keepFixtureQuiet();
    await page.waitForFunction(expected => window.__voice.sources === expected, 9 + index);
    assert.equal((await observation()).recovery_context_valid, true);
    assert.equal((await cut(remoteCut.speech_request_id)).applied, false, "the stale target has no authority over the successor");
    assert.equal((await page.request.post(new URL("/api/browser-test/release-cut-ack/" + stage, origin).href)).status(), 200);
    if (stage === "decode") await page.evaluate(() => window.__voice.releaseHeldDecode());
    await pause(80);
    assert.equal(await page.evaluate(() => window.__voice.stoppedSources), 0);
    retiredClips.push(remoteCut.speech_request_id);
    assert.deepEqual(await page.evaluate(() => window.__voice.ttsAborts), retiredClips);
    await page.evaluate(() => window.__voice.outputs.at(-1).onended());
    await stopFixtureSilence();
  }

  keepFixtureQuiet();
  await pause(475);
  await stopFixtureSilence();
  await addressed(1.10);
  keepFixtureQuiet();
  await wait(async () => (await observation()).replacement_synthesis_started,
    "actual first TTS request must be pending with complete model text");
  const pendingFirst = speechRequests.at(-1);
  assert.equal(pendingFirst.text, "Önce bunu söyleyeceğim.");
  assert.equal(await page.evaluate(() => window.__voice.sources), 10);
  const oldRequests = (await observation()).requests;
  await pause(250); // Ambient samples do not acquire a new spoken turn.
  assert.equal((await observation()).requests, oldRequests);
  assert.equal((await observation()).replacement_synthesis_ended, false);
  await stopFixtureSilence();
  await addressed(.999);
  keepFixtureQuiet();
  await wait(async () => (await observation()).requests === oldRequests + 1,
    "fresh verified wake should replace the still-inaudible earlier turn without old HTTP ACK");
  await wait(async () => (await observation()).replacement_synthesis_ended,
    "original TTS client and Core operation must be retired");
  await page.waitForFunction(() => window.__voice.sources === 11);
  const afterReplacement = await observation();
  assert.equal(afterReplacement.recovery_context_valid, true);
  assert.ok(!afterReplacement.speech.includes("Bu ikinci cümleyi söylemeyeceğim."));
  assert.equal(speechRequests.at(-1).text, "Yeni yanıt sağlam.");
  assert.equal(speechRequests.at(-1).session_id, pendingFirst.session_id);
  assert.notEqual(speechRequests.at(-1).speech_request_id, pendingFirst.speech_request_id);
  retiredClips.push(pendingFirst.speech_request_id);
  assert.deepEqual(await page.evaluate(() => window.__voice.ttsAborts), retiredClips);
  assert.equal(await page.evaluate(() => window.__voice.stoppedSources), 0);
  await page.evaluate(() => window.__voice.outputs.at(-1).onended());
  await stopFixtureSilence();

  keepFixtureQuiet();
  await pause(475);
  await stopFixtureSilence();
  await page.evaluate(() => {
    window.__voice.releaseHeldDecode = null;
    window.__voice.holdNextDecode = true;
  });
  const acknowledgedText = ["İlk ses onaylandı.", "İkinci ses de sırada."];
  const ackWaiters = acknowledgedText.map(text => page.waitForResponse(response =>
    response.url().endsWith("/api/speech/sessions/speak") && response.request().postDataJSON().text === text));
  const cutsBeforeReplacement = outgoingCuts.length;
  await addressed(1.20);
  keepFixtureQuiet();
  const acknowledgedOldClips = await Promise.all(ackWaiters);
  for (const response of acknowledgedOldClips) {
    assert.equal(response.status(), 200);
    await response.finished();
  }
  await page.waitForFunction(() => typeof window.__voice.releaseHeldDecode === "function");
  const oldClips = acknowledgedOldClips.map(response => response.request().postDataJSON());
  assert.equal(oldClips[0].session_id, oldClips[1].session_id);
  assert.notEqual(oldClips[0].speech_request_id, oldClips[1].speech_request_id);
  const ackedRequestCount = (await observation()).requests;
  assert.equal(await page.evaluate(() => window.__voice.sources), 11);
  await stopFixtureSilence();
  await addressed(.999);
  keepFixtureQuiet();
  await wait(async () => (await observation()).requests === ackedRequestCount + 1,
    "fresh same-session final was lost although neither acknowledged clip had started");
  await page.waitForFunction(() => window.__voice.sources === 12);
  await wait(async () => outgoingCuts.length === cutsBeforeReplacement + 1,
    "only the latest exact superseded server clip is targeted");
  assert.equal(outgoingCuts.at(-1).target_speech_request_id, oldClips[1].speech_request_id);
  assert.equal(outgoingCuts.at(-1).session_id, oldClips[1].session_id);
  assert.equal(speechRequests.at(-1).text, "Yeni yanıt sağlam.");
  assert.equal(speechRequests.at(-1).session_id, oldClips[1].session_id);
  assert.equal((await observation()).recovery_context_valid, true);
  await page.evaluate(() => window.__voice.releaseHeldDecode());
  await pause(100);
  assert.equal(await page.evaluate(() => window.__voice.sources), 12,
    "releasing native decode must never start either retired clip");
  assert.deepEqual(await page.evaluate(() => window.__voice.ttsAborts), retiredClips);
  assert.equal(await page.evaluate(() => window.__voice.stoppedSources), 0);
  await page.evaluate(() => window.__voice.outputs.at(-1).onended());
  await stopFixtureSilence();

  keepFixtureQuiet();
  await pause(475);
  const oldClient = page.request.post(new URL("/api/assistant/respond/stream", origin).href, {
    headers: { "X-AURA-Voice-Terminal": "1", "X-AURA-Voice-Terminal-Write": "1" },
    data: { message: "Yalıtılmış bekleyen istemci.", conversation_only: true, live_voice: true },
  });
  oldClient.catch(() => {});
  await wait(async () => (await observation()).stalled_client_write, "actual terminal writer was not held before delivery");
  assert.equal((await observation()).stalled_client_release, false);
  await stopFixtureSilence();
  await addressed(.999);
  keepFixtureQuiet();
  await wait(async () => (await observation()).speech.at(-1) === "Yeni yanıt sağlam."
      && (await observation()).stalled_client_provider_closed,
    "a real newly addressed turn must reach synthesis before the other committed terminal can be sent");
  await page.waitForFunction(() => window.__voice.sources === 13);
  assert.equal((await observation()).stalled_client_release, false);
  assert.ok(!(await observation()).speech.includes("Teras"));
  assert.equal((await page.request.post(new URL("/api/browser-test/release-stalled-terminal", origin).href)).status(), 200);
  const old = await oldClient;
  assert.equal(old.status(), 200);
  const retained = (await old.text()).trim().split("\n").map(row => JSON.parse(row));
  assert.deepEqual(retained[0], { delta: "Teras" });
  assert.equal(retained[1].voice_terminal, 1);
  assert.equal(await page.evaluate(() => window.__voice.stoppedSources), 0);
  await page.evaluate(() => window.__voice.outputs.at(-1).onended());
  await stopFixtureSilence();

  for (const [index, fixture] of [
    { name: "uncertainty", sample: .94, request: "Bunu kesin biliyor musun?", first: "Bilmiyorum",
      tail: "Bunu mevcut bağlamdan çıkaramam." },
    { name: "list", sample: .952, request: "Sırayla iki adımı söyle.", first: "Önce dosyayı aç.",
      tail: "Sonra taslağı incele." },
    { name: "dash-list", sample: .95025, request: "İki kısa madde ver.", first: "Önce kâğıdı katla.",
      tail: "Ardından kenarları hizala." },
    { name: "plus-list", sample: .95075, request: "İki ayrı öneri ver.", first: "Artı işaretli aracı seç.",
      tail: "Sonra önizlemeyi aç." },
    { name: "dot-list", sample: .95125, request: "İş sırasını noktalarla numaralandır.", first: "Birinci parçayı işaretle.",
      tail: "İkinci parçayı incele." },
    { name: "paren-list", sample: .95175, request: "İş sırasını parantezle numaralandır.", first: "Önce çizgiyi belirle.",
      tail: "Sonra ölçüyü kaydet." },
    { name: "inline-emphasis", sample: .9535, request: "Kaç seçeneğimiz var?", first: "Bugün iki seçeneğimiz var.",
      tail: "İkisini de kısaca açıklayabilirim." },
    { name: "greeting", sample: .955, request: "Bugün selamlaşalım.", first: "Günaydın",
      tail: "Dün açık bıraktığımız iki konudan önce hangisine dönelim?" },
  ].entries()) {
    const sourceCount = 13 + index * 2;
    const evidence = async () => (await observation()).standalone[fixture.request];
    const release = async (stage) => (await page.request.post(
      new URL(`/api/browser-test/standalone/${fixture.name}/${stage}`, origin).href)).status();
    keepFixtureQuiet();
    await pause(475);
    await stopFixtureSilence();
    await addressed(fixture.sample);
    keepFixtureQuiet();
    let beforePrivate;
    if (fixture.name === "inline-emphasis") {
      await wait(async () => (await observation()).private_delta_entered, "Core never reached private fragment gate");
      await pause(75); // Settle already-started UI/status updates before the controlled fragment burst.
      beforePrivate = await page.evaluate(() => window.__fixtureReact.commits);
      assert.ok(await page.evaluate(() => window.__fixtureReact.renderers));
      assert.equal((await page.request.post(new URL("/api/browser-test/release-private-deltas", origin).href)).status(), 200);
    }
    await wait(async () => (await evidence()).partial_sent, "the native wire did not reach its incomplete paragraph");
    await pause(130);
    assert.equal(await page.evaluate(() => window.__voice.sources), sourceCount,
      "one incomplete Markdown/line boundary is not authority to speak");
    assert.ok(!(await observation()).speech.includes(fixture.first));
    if (beforePrivate !== undefined) {
      const commits = await page.evaluate(() => window.__fixtureReact);
      const duringPrivate = commits.commits - beforePrivate;
      console.log("Private acoustic fragment burst: actual React commits =", duringPrivate,
        "raw private assistant text stored in React =", commits.sawRawAssistantPhrase);
      assert.equal(commits.sawRawAssistantPhrase, false, "private assistant text entered React chat state");
      assert.ok(duringPrivate <= 3, "private model fragments caused unnecessary cockpit commits");
    }
    assert.equal(await release("boundary"), 200);
    await wait(async () => (await observation()).speech.at(-1) === fixture.first,
      `a verified ${fixture.name} answer must reach synthesis before any model tail`);
    await page.waitForFunction(count => window.__voice.sources === count, sourceCount + 1);
    assert.equal((await evidence()).tail_released, false);
    assert.equal(await release("tail"), 200);
    await page.evaluate(() => window.__voice.outputs.at(-1).onended());
    await page.waitForFunction(count => window.__voice.sources === count, sourceCount + 2);
    assert.deepEqual((await observation()).speech.slice(-2), [fixture.first, fixture.tail]);
    await page.evaluate(() => window.__voice.outputs.at(-1).onended());
    await stopFixtureSilence();
  }

  // At this point both clips of the greeting were naturally ended. Repeating
  // is a same-session listening action: native local synthesis tickets, no
  // Ollama dialog and no article/output written to the optional panel.
  const beforeReplay = await observation();
  const beforeBrowserReplay = requestText.slice();
  keepFixtureQuiet();
  await pause(475);
  await stopFixtureSilence();
  await addressed(1.228); // "Son yanıtını bir daha söyler misin?"
  keepFixtureQuiet();
  await wait(async () => {
    const current = await observation();
    return current.requests > beforeReplay.requests || current.speech.length > beforeReplay.speech.length;
  }, "addressed polite replay did not reach either local path");
  assert.equal((await observation()).requests, beforeReplay.requests, "polite explicit replay must not call Ollama");
  await page.waitForFunction(() => window.__voice.sources === 30);
  await page.evaluate(() => window.__voice.outputs.at(-1).onended());
  await page.waitForFunction(() => window.__voice.sources === 31);
  assert.deepEqual((await observation()).speech.slice(beforeReplay.speech.length), beforeReplay.speech.slice(-2));
  assert.equal((await observation()).requests, beforeReplay.requests);
  assert.deepEqual(requestText, beforeBrowserReplay, "the native replay did not call any assistant endpoint");
  assert.notEqual(speechRequests.at(-2).speech_request_id, speechRequests.at(-1).speech_request_id);
  assert.equal(speechRequests.at(-2).session_id, speechRequests.at(-1).session_id);
  assert.ok(!(await page.locator("#aura-text-panel").isVisible()), "replaying speech cannot reveal chat");
  await page.evaluate(() => window.__voice.outputs.at(-1).onended());
  await stopFixtureSilence();

  const diag = await (await page.request.get(new URL("/api/speech/live-diagnostics", origin).href)).json();
  assert.equal(diag.turns.outcomes.disconnected, 4);
  assert.equal(diag.turns.outcomes.model_unverified, 1);
  assert.equal(diag.turns.model_catalog_check.accepted.samples, 25);
  assert.equal(diag.turns.model_catalog_check.refused.samples, 1);
  assert.ok(!JSON.stringify(diag).includes("yalniz-sentetik"));
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  await page.getByRole("button", { name: "Mikrofonu kapat", exact: true }).last().click();
  await wait(async () => (await observation()).state === "idle", "explicit stop did not close the synthetic Core session");
  assert.equal(await page.evaluate(() => window.__voice.tracks[0].stops), 1);
  // A new microphone session must not retrieve the old session's words.
  await start.click();
  await wait(async () => (await observation()).state === "listening"
    && await page.evaluate(() => window.__voice.frames.length === 2), "fresh acoustic replay session did not start");
  // The retired output may still be audible after the user deliberately
  // stops it. Preserve, and let the existing echo fence expire on this run.
  keepFixtureQuiet();
  await pause(475);
  await stopFixtureSilence();
  const nextSessionBefore = await observation();
  await addressed(1.22);
  keepFixtureQuiet();
  await wait(async () => (await observation()).speech.at(-1) === "Tekrarlayabileceğim tamamlanmış bir sesli yanıt yok.",
    "new session must use the no-completed-answer notice instead of the prior answer");
  await page.waitForFunction(() => window.__voice.sources === 32);
  assert.equal((await observation()).requests, nextSessionBefore.requests);
  assert.equal((await observation()).speech.length, nextSessionBefore.speech.length + 1);
  assert.notEqual(speechRequests.at(-1).session_id, speechRequests.at(-2).session_id);
  await page.evaluate(() => window.__voice.outputs.at(-1).onended());
  await stopFixtureSilence();
  keepFixtureQuiet();
  await pause(475);
  await stopFixtureSilence();
  const limitBriefBefore=await observation();
  await addressed(1.234);
  keepFixtureQuiet();
  await wait(async ()=>(await observation()).speech.at(-1)==="Hayır.",
    "the verified limit terminal dropped a complete unspaced one-word reply");
  await page.waitForFunction(()=>window.__voice.sources===33);
  const limitBriefDelivered=await observation();
  assert.equal(limitBriefDelivered.requests,limitBriefBefore.requests+1);
  assert.deepEqual(limitBriefDelivered.speech.slice(limitBriefBefore.speech.length),["Hayır."]);
  await page.evaluate(()=>window.__voice.outputs.at(-1).onended());
  await pause(475);
  await stopFixtureSilence();
  await addressed(1.22);
  keepFixtureQuiet();
  await wait(async ()=>(await observation()).speech.at(-1)==="Tekrarlayabileceğim tamamlanmış bir sesli yanıt yok.",
    "a limited reply must not become replayable completed context");
  await page.waitForFunction(()=>window.__voice.sources===34);
  assert.equal((await observation()).requests,limitBriefDelivered.requests);
  assert.equal((await observation()).speech.length,limitBriefDelivered.speech.length+1);
  await page.evaluate(()=>window.__voice.outputs.at(-1).onended());
  await stopFixtureSilence();
  keepFixtureQuiet();
  await pause(475);
  await stopFixtureSilence();
  const emphaticPrompt = "Kısa bir yanıtla devam edelim mi?";
  const releaseEmphatic = async stage => page.request.post(new URL("/api/browser-test/standalone/emphatic/" + stage, origin).href);
  const emphaticBefore = await observation();
  await addressed(1.236);
  keepFixtureQuiet();
  await wait(async () => (await observation()).standalone[emphaticPrompt].partial_sent, "the native model never sent the emphatic prefix");
  assert.equal((await observation()).speech.length, emphaticBefore.speech.length, "an undelimited fragment must not start audio");
  assert.equal((await releaseEmphatic("boundary")).status(), 200);
  await wait(async () => (await observation()).speech.at(-1) === "Evet!",
    "a verified emphatic answer must reach synthesis before any model tail");
  await page.waitForFunction(() => window.__voice.sources === 35);
  assert.equal((await observation()).standalone[emphaticPrompt].tail_released, false);
  assert.equal((await releaseEmphatic("tail")).status(), 200);
  await page.evaluate(() => window.__voice.outputs.at(-1).onended());
  await page.waitForFunction(() => window.__voice.sources === 36);
  const emphaticAfter = await observation();
  assert.deepEqual(emphaticAfter.speech.slice(emphaticBefore.speech.length), ["Evet!", "İkinci seçeneğe birlikte bakalım."]);
  assert.equal(emphaticAfter.requests, emphaticBefore.requests + 1);
  assert.equal(emphaticAfter.catalog_checks, emphaticBefore.catalog_checks + 1);
  const firstObservation = page.getByText("İlk ses paketinden tarayıcının oynatmayı kabul etmesine", { exact: true });
  await replyTimes.waitFor();
  if (!await replyTimes.evaluate(node => node.parentElement.open)) await replyTimes.click();
  await firstObservation.waitFor();
  const firstGraphEvidence = await firstObservation.evaluate(node => node.nextElementSibling.textContent);
  const cutsBeforeObservedTail = outgoingCuts.length;
  assert.equal(await receiptButton.count(), 0);
  await page.getByRole("button", { name: "Kes ve dinle", exact: true }).last().click();
  await wait(() => outgoingCuts.length === cutsBeforeObservedTail + 1, "same-session later clip was not cut");
  assert.equal(outgoingCuts.at(-1).target_speech_request_id, speechRequests.at(-1).speech_request_id);
  await firstObservation.waitFor();
  assert.equal(await firstObservation.evaluate(node => node.nextElementSibling.textContent), firstGraphEvidence);
  assert.equal(await receiptButton.count(), 0, "cut tail must not qualify a full-reply download");
  assert.ok(!(await page.locator("#aura-text-panel").isVisible()), "first observation must remain in diagnostics only");
  await stopFixtureSilence();
  await page.getByRole("button", { name: "Mikrofonu kapat", exact: true }).last().click();
  await wait(async () => (await observation()).state === "idle", "the fresh replay session was not independently closed");

  const capturesAfterValid = await page.evaluate(() => window.__voice.captures);
  const turnsBeforeUnknown = (await observation()).requests;
  for (const mode of ["unknown", "incomplete"]) {
    alteredAcousticAck = false;
    alterNextAcousticAck = mode;
    await start.click();
    await wait(async () => alteredAcousticAck, "the authenticated Core did not acknowledge a provisional session");
    await page.getByText(/Yerel çekirdek Türkçe akustik sohbeti doğrulamadı/u).waitFor();
    await wait(async () => (await observation()).state === "idle",
      "non-matching readiness marker must retire provisional Core session");
    assert.equal(await page.evaluate(() => window.__voice.captures),capturesAfterValid);
    assert.equal((await observation()).requests,turnsBeforeUnknown);
    assert.equal(legacyReads,0,"an unknown or incomplete marker cannot downgrade to a legacy read");
  }
  alteredAcousticAck = false;
  alterNextAcousticAck = "legacy";
  await start.click();
  await page.getByText(/Yerel Türkçe akustik sohbet bu kurulumda hazır değil/u).waitFor();
  assert.equal(alteredAcousticAck,true);
  assert.equal(legacyReads,1,"only the absent marker requests exact legacy readiness");
  await wait(async () => (await observation()).state === "idle","mismatched legacy locale must retire provisional Core session");
  assert.equal(await page.evaluate(() => window.__voice.captures),capturesAfterValid);
  assert.equal((await observation()).requests,turnsBeforeUnknown);
  const disclosures = page.getByText("Yerel sohbet modeli ölçümleri", { exact: true });
  await disclosures.click();
  await page.getByRole("button", { name: "Ölçümleri oku", exact: true }).click();
  const accepted = page.getByText("Onaylı model kimliğini yerelde doğrulama", { exact: true });
  const denied = page.getByText("Model kimliği doğrulanamadığında geçen süre", { exact: true });
  await accepted.waitFor();
  assert.match(await accepted.evaluate(node => node.nextElementSibling.textContent), /27 ölçüm/);
  assert.match(await denied.evaluate(node => node.nextElementSibling.textContent), /1 ölçüm/);
  await disclosures.click();
  await accepted.waitFor({ state: "detached" }); // Native details toggle is delivered asynchronously.
  await page.keyboard.press("Escape");
  const typed = "Son yanıtını bir daha söyler misin?";
  const typedFirst = "Yazılı ilk bölüm.";
  const typedTail = " İkinci bölüm de geldi.";
  await page.getByRole("button", { name: "Yazı panelini aç", exact: true }).click();
  await page.getByRole("button", { name: "Sohbet", exact: true }).click();
  await page.locator("#aura-text-panel textarea:visible").fill(typed);
  await page.getByRole("button", { name: "Sohbeti gönder", exact: true }).click();
  await page.getByText(typedFirst, { exact: true }).first().waitFor();
  assert.equal((await observation()).typed_tail_release, false, "visible typed first delta must render before EOF");
  assert.equal((await page.request.post(new URL("/api/browser-test/release-typed-tail", origin).href)).status(), 200);
  await page.getByText(typedFirst + typedTail, { exact: true }).first().waitFor();
  assert.deepEqual(errors, []);
  console.log("PASS Chromium → Vite → Core → local model: per-turn catalog/socket, old stream retired, changed model refused, local SSE recovered through the real idle Kernel bridge.");
} finally {
  releaseRedundantRead.resolve();
  await stopFixtureSilence().catch(() => {});
  await browser.close();
}
