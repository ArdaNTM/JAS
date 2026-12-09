/** Exact addressed replay through built AURA and real Core/loopback.
 * Synthetic PCM input and native offline audio scheduling, no physical devices. */
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { installSyntheticAcousticCapture } from "./acoustic-capture-fixture.mjs";

const origin = new URL(process.env.AURA_TEST_BROWSER_URL);
assert.equal(origin.protocol, "http:");
assert.equal(origin.hostname, "127.0.0.1");
const { chromium } = await import(pathToFileURL(process.env.AURA_TEST_PLAYWRIGHT).href);
const native = await chromium.launch({ executablePath: process.env.AURA_TEST_CHROMIUM, headless: true,
  args: ["--no-sandbox", "--disable-background-networking", "--mute-audio"] });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const omitted = "Tekrarlayabileceğim tamamlanmış bir sesli yanıt yok.";
const initial = "Önce taslağı seç.";
const next = "Sonra gerçekten istediğin değişikliği belirt.";

try {
  for (const width of [390, 1280]) {
    const context = await native.newContext({ viewport: { width, height: 800 }, hasTouch: width < 500,
      serviceWorkers: "block", acceptDownloads: true });
    let pauseQuiet;
    try {
      await installSyntheticAcousticCapture(context, { realEventStream: true, realWavDecode: true });
      const page = await context.newPage();
      await page.emulateMedia({ reducedMotion: "reduce", forcedColors: width < 500 ? "active" : "none" });
      page.setDefaultTimeout(7500);
      const issues = [], generated = [], clips = [];
      let mismatchNextAck = false;
      let wrongAcknowledgedSession = false;
      let heldClipRoute;
      let releaseHeldClip;
      let retiredWithoutSending = false;
      let holdNextClip = false;
      page.on("pageerror", error => issues.push(error.message));
      page.on("dialog", dialog => {
        if (!/Kulaklıkla kullan/u.test(dialog.message())) issues.push("unexpected dialog");
        void dialog.accept();
      });
      await page.route("**/*", async route => {
        const request = route.request(), url = new URL(request.url());
        if (url.origin !== origin.origin) { issues.push("external request"); return route.abort(); }
        if (await request.headerValue("authorization") !== null) issues.push("Core bearer escaped renderer proxy");
        if (request.method() === "POST") {
          if (url.pathname === "/api/assistant/respond/stream") generated.push(request.postDataJSON());
          if (url.pathname === "/api/speech/sessions/speak") {
            clips.push(request.postDataJSON());
            if (mismatchNextAck) {
              mismatchNextAck = false;
              const response = await route.fetch();
              const body = await response.json();
              assert.equal(response.status(), 200);
              assert.equal(body.session_id, clips.at(-1).session_id);
              // Hold before returning the bad ACK until the exact SSE audio
              // is in the real decoder. If ACK wins before decoding starts,
              // the unresolved *fixture* hold could belong to the next turn.
              await page.waitForFunction(() => typeof window.__voice.releaseHeldDecode === "function");
              wrongAcknowledgedSession = true;
              return route.fulfill({ response, json: { ...body, session_id: "fixture-wrong-session" } });
            }
            if (holdNextClip) {
              holdNextClip = false;
              heldClipRoute = request;
              await new Promise(resolve => { releaseHeldClip = resolve; });
              // The real browser must abort the held exact speak request.
              // Never send this synthetic held request upstream after the handoff.
              await route.abort().catch(() => undefined);
              return;
            }
          }
        }
        return route.continue();
      });

      const button = name => page.getByRole("button", { name, exact: true });
      page.on("requestfailed", request => {
        if (request === heldClipRoute && request.failure()?.errorText === "net::ERR_ABORTED") {
          retiredWithoutSending = true;
        }
      });
      const get = async endpoint => {
        const result = await page.request.get(new URL(endpoint, origin).href);
        assert.equal(result.status(), 200);
        return result.json();
      };
      const observe = () => get("/api/browser-test/observation");
      const diagnostics = () => get("/api/speech/live-diagnostics");
      async function wait(check, why) {
        const deadline = performance.now() + 2550;
        while (performance.now() < deadline) {
          if (await check()) return;
          await pause(40);
        }
        assert.fail(why);
      }
      async function frame(sample, end = false) {
        const pending = page.waitForResponse(response => response.url().endsWith("/api/speech/sessions/pcm")
          && response.request().postDataJSON()?.end === end);
        await page.evaluate(({ sample, end }) => window.__voice.frames.at(-1)({
          frames: new Float32Array(1600).fill(sample).buffer, end, quietTailMs: end ? 500 : 0,
        }), { sample, end });
        assert.equal((await pending).status(), 200);
      }
      function holdQuiet() {
        let run = true;
        const pump = (async () => {
          while (run) { await pause(230); if (run) await frame(0); }
        })();
        pump.catch(() => {});
        pauseQuiet = async () => { run = false; await pump; };
      }
      async function addressed(sample) {
        await pauseQuiet?.();
        await frame(.75);
        await frame(sample, true);
        holdQuiet();
      }
      async function ended(index) {
        await page.waitForFunction(count => typeof window.__voice.outputs[count]?.onended === "function", index);
        await page.evaluate(count => window.__voice.outputs[count].onended(), index);
      }
      async function afterEcho() {
        // Wait for the production acoustic guard rather than injecting false
        // silence or overriding browser time. Keep real 100ms frame shape.
        await pause(510);
      }

      await page.goto(origin.href, { waitUntil: "domcontentloaded" });
      const settings = button("Ayarlar ve araçlar");
      if (!await settings.isVisible()) await button("AURA kısayolları").click();
      await settings.click();
      await button("Sesli sohbet").click();
      await button("Yerel ses hazırlığını kontrol et").click();
      const start = button("Hey AURA ile Türkçe sohbet başlat");
      const stop = button("Mikrofonu kapat");
      await start.click();
      await page.waitForFunction(() => window.__voice.frames.length === 1);
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      const first = await observe();
      const modelBefore = (await diagnostics()).turns.model_catalog_check.accepted.samples;

      // Cut actual audio before even the first clip naturally ends. The
      // already generated two-sentence output cannot become a replay source.
      await addressed(.964);
      await page.waitForFunction(() => window.__voice.sources === 1);
      await page.getByRole("banner").getByRole("button", { name: "Kes ve dinle", exact: true }).click();
      await wait(async () => await page.evaluate(() => window.__voice.stoppedSources >= 1), "audio cut never retired first source");
      await afterEcho();
      const speechBeforeMissing = (await observe()).speech.length;
      await addressed(1.22);
      await wait(async () => (await observe()).speech.at(-1) === omitted, "cut source must be ineligible for replay");
      await ended(1);
      assert.deepEqual((await observe()).speech.slice(speechBeforeMissing), [omitted]);
      assert.equal((await observe()).requests, first.requests + 1);
      assert.equal(generated.length, 1);
      await afterEcho();

      // One actual complete local response, then re-synthesize its original
      // speech chunks. A replay must not become an extra model call or a
      // timing sample for the first meaningful generated response.
      await addressed(.964);
      await ended(2);
      await ended(3);
      await afterEcho();
      const complete = await observe();
      assert.deepEqual(complete.speech.slice(-2), [initial, next]);
      assert.equal(complete.requests, first.requests + 2);
      const priorClips = clips.slice(-2);
      await addressed(1.228); // Explicit polite alias uses the same scoped source.
      await ended(4);
      await ended(5);
      const repeated = await observe();
      assert.deepEqual(repeated.speech.slice(complete.speech.length), [initial, next]);
      assert.equal(repeated.requests, complete.requests);
      assert.equal(generated.length, 2);
      assert.equal((await diagnostics()).turns.model_catalog_check.accepted.samples, modelBefore + 2);
      assert.notEqual(clips.at(-2).speech_request_id, priorClips[0].speech_request_id);
      assert.notEqual(clips.at(-1).speech_request_id, priorClips[1].speech_request_id);
      assert.equal(clips.at(-1).session_id, priorClips[1].session_id);
      assert.equal(await page.locator("#aura-text-panel").isVisible(), false);
      assert.ok(!await page.getByText(initial, { exact: true }).count(), "no spoken answer in the rendered transcript");
      await afterEcho();

      // Deliver native Core audio but hold its real decoder; a different
      // acknowledged session cannot let this replay start or queue its tail.
      mismatchNextAck = true;
      await page.evaluate(() => {
        window.__voice.releaseHeldDecode = null;
        window.__voice.holdNextDecode = true;
      });
      const beforeMismatch = await observe();
      await addressed(1.22);
      await wait(async () => wrongAcknowledgedSession, "replay didn't exercise the exact native acknowledgement");
      await page.getByText("Önceki sesli yanıt tekrar oynatılamadı.", { exact: true }).first().waitFor();
      await page.evaluate(() => {
        window.__voice.releaseHeldDecode();
        window.__voice.releaseHeldDecode = null;
      });
      assert.equal(await page.evaluate(() => window.__voice.sources), 6, "wrong scoped ACK must not start native output");
      assert.deepEqual((await observe()).speech.slice(beforeMismatch.speech.length), [initial]);
      assert.equal(generated.length, 2);
      await afterEcho();

      // With the first replay POST held before acknowledgement, a genuinely
      // new addressed acoustic final must retire that exact browser ticket.
      // The next model receives only the one naturally completed original pair.
      holdNextClip = true;
      await addressed(1.22);
      await wait(async () => Boolean(heldClipRoute && releaseHeldClip), "first replay clip was not pending");
      assert.equal((await observe()).requests, complete.requests);
      await addressed(.968);
      await wait(async () => retiredWithoutSending, "new addressed turn didn't retire the exact unplayed repeat");
      releaseHeldClip();
      await ended(6);
      assert.equal((await observe()).speech.at(-1), "Önce hangi taslağı seçtiğini söyle.");
      assert.equal(generated.length, 3);
      assert.deepEqual(generated[2].history, [
        { role: "user", content: "Önce tasarımın iki aşamasını anlat." },
        { role: "assistant", content: initial + " " + next },
      ]);
      await pauseQuiet();
      await stop.last().click();
      await wait(async () => (await observe()).state === "idle", "explicit local capture stop did not close the exact session");
      assert.deepEqual(issues, []);
      console.log(`PASS ${width}: cut is ineligible; same-session acoustic replay and follow-up use exact speech without new Ollama turn or transcript`);
    } finally { await pauseQuiet?.().catch(() => {}); await context.close(); }
  }
} finally { await native.close(); }
