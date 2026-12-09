/** Production browser proxy + actual Core/NDJSON/SSE, with synthetic adapters only. */
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { installSyntheticAcousticCapture } from "./acoustic-capture-fixture.mjs";

const origin = new URL(process.env.AURA_TEST_BROWSER_URL);
assert.equal(origin.protocol, "http:");
assert.equal(origin.hostname, "127.0.0.1");
const { chromium } = await import(pathToFileURL(process.env.AURA_TEST_PLAYWRIGHT).href);
const browser = await chromium.launch({ executablePath: process.env.AURA_TEST_CHROMIUM, headless: true,
  args: ["--no-sandbox", "--disable-background-networking", "--mute-audio"] });
const pause = delay => new Promise(resolve => setTimeout(resolve, delay));
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: "block" });
  await installSyntheticAcousticCapture(context, { realEventStream: true });
  const page = await context.newPage();
  const errors = [], external = [], requestText = [];
  page.setDefaultTimeout(7500);
  page.on("pageerror", error => errors.push(error.message));
  page.on("dialog", dialog => { assert.match(dialog.message(), /Kulaklıkla kullan/); void dialog.accept(); });
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin.origin) { external.push(url.origin); return route.abort(); }
    assert.equal(await route.request().headerValue("authorization"), null, "Core bearer never enters the browser");
    if (url.pathname === "/api/assistant/respond/stream") {
      assert.equal(await route.request().headerValue("x-aura-voice-terminal"), "1");
      requestText.push(route.request().postDataJSON().message);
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

  await page.goto(origin.href, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Ayarlar ve araçlar", exact: true }).click();
  await page.getByRole("button", { name: "Sesli sohbet", exact: true }).click();
  await page.getByRole("button", { name: "Yerel ses hazırlığını kontrol et", exact: true }).click();
  const start = page.getByRole("button", { name: "Hey AURA ile Türkçe sohbet başlat", exact: true });
  await start.waitFor();
  assert.equal(await page.evaluate(() => window.__voice.captures), 0);
  await start.click();
  await page.waitForFunction(() => window.__voice.frames.length === 1);
  await addressed(.1);
  await wait(async () => (await observation()).requests === 1, "first provider was not reached");
  assert.deepEqual((await observation()).speech, []);
  assert.equal(await page.evaluate(() => window.__voice.sources), 0);

  await addressed(.3);
  await wait(async () => (await observation()).retired, "aborting real browser NDJSON never retired the held Ollama socket");
  await wait(async () => (await observation()).requests === 2, "replacement did not reach provider without waiting for old EOF");
  await page.waitForFunction(() => window.__voice.sources === 1);
  const first = await observation();
  assert.deepEqual(first.speech, ["Evet."]);
  assert.equal(first.formatted_tail_released, false, "first clip must schedule before any remaining model text or terminal");
  const release = await page.request.post(new URL("/api/browser-test/release-formatted-tail", origin).href);
  assert.equal(release.status(), 200);
  assert.deepEqual(await release.json(), { released: true });
  await page.evaluate(() => window.__voice.outputs.at(-1).onended());
  await page.waitForFunction(() => window.__voice.sources === 2);
  await page.evaluate(() => window.__voice.outputs.at(-1).onended());

  const sample = await observation();
  assert.deepEqual(sample.reused, [true, true]);
  assert.equal(sample.catalog_checks, 3);
  assert.equal(sample.catalog_connection_count, 3);
  assert.deepEqual(sample.speech, ["Evet.", "Yeni yanit hazir."]);
  assert.deepEqual(requestText, ["Önce bekleyen örnek.", "Şimdi diğer örnek."]);
  assert.deepEqual(await page.evaluate(() => window.__voice.aborts.slice(0, 1)), ["Önce bekleyen örnek."]);
  assert.equal(await page.locator("#aura-text-panel").isVisible(), false);
  await pause(475);
  await addressed(.5);
  await wait(async () => (await observation()).catalog_checks === 4, "replacement tag not checked before generation");
  // An old keep-alive connection is not old authorization. A divergent digest
  // must not reach synthesis or stop the explicitly approved listening session.
  const refused = await observation();
  assert.equal(refused.requests, 2);
  assert.equal(await page.evaluate(() => window.__voice.sources), 2);
  assert.equal(refused.state, "listening");
  await addressed(.65);
  await page.waitForFunction(() => window.__voice.sources === 3);
  await page.evaluate(() => window.__voice.outputs.at(-1).onended());
  const recovered = await observation();
  assert.deepEqual(recovered.reused, [true, true, true]);
  assert.equal(recovered.catalog_checks, 5);
  assert.equal(recovered.catalog_connection_count, 5);
  assert.deepEqual(recovered.speech, ["Evet.", "Yeni yanit hazir.", "Peki."]);
  assert.deepEqual(requestText, ["Önce bekleyen örnek.", "Şimdi diğer örnek.",
    "Geçersiz modelle yanıt verme.", "Düzelince yeniden yanıtla."]);

  const diag = await (await page.request.get(new URL("/api/speech/live-diagnostics", origin).href)).json();
  assert.equal(diag.turns.outcomes.disconnected, 1);
  assert.equal(diag.turns.outcomes.model_unverified, 1);
  assert.equal(diag.turns.model_catalog_check.accepted.samples, 3);
  assert.equal(diag.turns.model_catalog_check.refused.samples, 1);
  assert.ok(!JSON.stringify(diag).includes("yalniz-sentetik"));
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  await page.getByRole("button", { name: "Mikrofonu kapat", exact: true }).last().click();
  await wait(async () => (await observation()).state === "idle", "explicit stop did not close the synthetic Core session");
  assert.equal(await page.evaluate(() => window.__voice.tracks[0].stops), 1);
  const disclosures = page.getByText("Yerel sohbet modeli ölçümleri", { exact: true });
  await disclosures.click();
  await page.getByRole("button", { name: "Ölçümleri oku", exact: true }).click();
  const accepted = page.getByText("Onaylı model kimliğini yerelde doğrulama", { exact: true });
  const denied = page.getByText("Model kimliği doğrulanamadığında geçen süre", { exact: true });
  await accepted.waitFor();
  assert.match(await accepted.evaluate(node => node.nextElementSibling.textContent), /3 ölçüm/);
  assert.match(await denied.evaluate(node => node.nextElementSibling.textContent), /1 ölçüm/);
  await disclosures.click();
  await accepted.waitFor({ state: "detached" }); // Native details toggle is delivered asynchronously.
  assert.deepEqual(errors, []);
  console.log("PASS Chromium → Vite → Core → local model: per-turn catalog/socket, old stream retired, changed model refused, local SSE recovered through the real idle Kernel bridge.");
} finally {
  await browser.close();
}
