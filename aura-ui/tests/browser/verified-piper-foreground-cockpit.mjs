/** Packaged Chromium → AURA → authorized MCP stdio → real stand-in worker.
 * Audio input and voice output are synthetic. Test dispatch order, not latency. */
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { installSyntheticAcousticCapture } from "./acoustic-capture-fixture.mjs";

// This fixture holds exact one-shot synthetic events. Run each viewport
// against a fresh Core process to avoid carrying provider state across runs.
const width = Number(process.env.AURA_TEST_VIEWPORT_WIDTH);
assert.ok([390, 1280].includes(width), "Set an isolated 390 or 1280 viewport");
const origin = new URL(process.env.AURA_TEST_BROWSER_URL);
assert.equal(origin.protocol, "http:");
assert.equal(origin.hostname, "127.0.0.1");
const { chromium } = await import(pathToFileURL(process.env.AURA_TEST_PLAYWRIGHT).href);
const native = await chromium.launch({ executablePath: process.env.AURA_TEST_CHROMIUM, headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-background-networking", "--mute-audio"] });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const paths = {
  gate: "/api/browser-test/piper-priority",
  observation: "/api/browser-test/observation",
  projection: "/api/browser-test/voice-projection",
  diagnostics: "/api/speech/live-diagnostics",
};
try {
  {
    const context = await native.newContext({ viewport: { width, height: 800 }, serviceWorkers: "block",
      hasTouch: width < 500 });
    let pauseQuiet, release, releaseQueue, observed;
    try {
      await installSyntheticAcousticCapture(context, { realEventStream: true, realWavDecode: true });
      const page = await context.newPage();
      await page.emulateMedia({ reducedMotion: "reduce", forcedColors: width < 500 ? "active" : "none" });
      page.setDefaultTimeout(7500);
      const issues = [], input = [], spoken = [];
      page.on("pageerror", error => issues.push(error.message));
      page.on("dialog", dialog => { assert.match(dialog.message(), /Kulaklıkla kullan/u); void dialog.accept(); });
      await page.route("**/*", async route => {
        const req = route.request(), url = new URL(req.url());
        if (url.origin !== origin.origin) { issues.push("network outside loopback"); return route.abort(); }
        if (await req.headerValue("authorization") !== null) issues.push("backend bearer leaked");
        if (req.method() === "POST") {
          if (url.pathname === "/api/assistant/respond/stream") input.push(req.postDataJSON());
          if (url.pathname === "/api/speech/sessions/speak") spoken.push(req.postDataJSON());
        }
        return route.continue();
      });

      const button = name => page.getByRole("button", { name, exact: true });
      const local = suffix => new URL(suffix, origin).href;
      async function json(path, method = "get") {
        const response = await page.request[method](local(path));
        assert.equal(response.status(), 200);
        return response.json();
      }
      const gate = () => json(paths.gate);
      release = () => json(paths.gate + "/release", "post");
      releaseQueue = () => json(paths.projection + "/release", "post");
      async function wait(probe, reason) {
        const deadline = performance.now() + 3000;
        while (performance.now() < deadline) {
          if (await probe()) return;
          await pause(35);
        }
        assert.fail(reason);
      }
      async function frame(sample, end = false) {
        const reply = page.waitForResponse(r => r.url().endsWith("/api/speech/sessions/pcm")
          && r.request().postDataJSON()?.end === end);
        await page.evaluate(({ sample, end }) => window.__voice.frames.at(-1)({
          frames: new Float32Array(1600).fill(sample).buffer, end, quietTailMs: end ? 500 : 0,
        }), { sample, end });
        assert.equal((await reply).status(), 200);
      }
      function holdQuiet() {
        let run = true;
        const pump = (async () => {
          while (run) { await pause(230); if (run) await frame(0); }
        })();
        pump.catch(() => {});
        pauseQuiet = async () => { run = false; await pump; };
      }

      await page.goto(origin.href, { waitUntil: "domcontentloaded" });
      const settings = button("Ayarlar ve araçlar");
      if (!await settings.isVisible()) await button("AURA kısayolları").click();
      await settings.click();
      await button("Sesli sohbet").click();
      await button("Yerel ses hazırlığını kontrol et").click();
      await button("Hey AURA ile Türkçe sohbet başlat").click();
      await page.waitForFunction(() => window.__voice.frames.length === 1);
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      holdQuiet();
      const before = await gate();
      const spokenBefore = (await json(paths.observation)).speech.length;
      assert.equal(before.hold, false);
      assert.equal(await page.evaluate(() => window.__voice.sources), 0);
      assert.equal((await json(paths.gate + "/arm", "post")).held, true);

      observed = json(paths.diagnostics);
      observed.catch(() => {});
      await wait(async () => (await gate()).reads === before.reads + 1,
        "MCP server did not start the optional resource request");
      assert.deepEqual(spoken, []);
      assert.deepEqual(await json(paths.projection + "/arm", "post"), { ok: true });
      assert.deepEqual(await json(paths.projection),
        { in_flight: true, queued_entered: false, drained: false });
      await pauseQuiet();
      await frame(.75);
      const ack = page.waitForResponse(r => r.url().endsWith("/api/speech/sessions/speak")
        && r.request().postDataJSON()?.text === "Yeni yanıt sağlam.");
      ack.catch(() => {});
      await frame(.999, true);
      holdQuiet();

      // Wait until authorized synthesis has actually returned; no audio can
      // reach the player yet because one real dispatch is already in flight.
      try {
        await wait(async () => (await json(paths.observation)).speech.length > spokenBefore,
          "Authorized speech did not return while the EventBus notification was held");
      } catch (error) {
        console.error("Synthetic foreground fixture state", width,
          await json(paths.observation), await gate(), await json(paths.projection), input, spoken);
        throw error;
      }
      const acknowledged = await ack;
      assert.equal(acknowledged.status(), 200);
      assert.equal((await acknowledged.json()).speech_request_id, spoken[0].speech_request_id);
      assert.equal(await page.evaluate(() => window.__voice.sources), 0);
      assert.deepEqual(await json(paths.projection + "/release-in-flight", "post"), { ok: true });

      // The queued NORMAL notification and optional Piper read remain held
      // until after foreground audio starts in the native graph.
      await page.waitForFunction(() => window.__voice.sources === 1, null, { timeout: 3500 });
      const during = await gate();
      assert.equal(during.hold, true);
      assert.equal(during.listings, before.listings + 1);
      assert.deepEqual(during.worker_events.slice(before.worker_events.length), ["synthesize"]);
      assert.equal(input.length, 1);
      assert.equal(spoken.length, 1);
      assert.equal(spoken[0].text, "Yeni yanıt sağlam.");
      assert.equal((await json(paths.observation)).speech.at(-1), "Yeni yanıt sağlam.");
      const diagnostics = (await observed).piper_continuity;
      assert.deepEqual(diagnostics, { state: "unconfirmed", recovery_enabled: null, read: "provider_busy" });
      assert.equal((await gate()).hold, true, "preemption must not release diagnostic fixture");
      assert.equal(await page.locator("#aura-text-panel").isVisible(), false);
      assert.deepEqual(issues, []);
      await page.evaluate(() => window.__voice.outputs[0].onended());
      await wait(async () => (await json(paths.projection)).queued_entered,
        "Ordinary queued work was not dispatched after the audio");
      assert.equal((await json(paths.projection)).drained, false);
      await releaseQueue();
      await release();
      const after = (await json(paths.diagnostics)).piper_continuity;
      assert.deepEqual(after, { state: "ready", recovery_enabled: true, read: "observed" });
      await pauseQuiet();
      await button("Mikrofonu kapat").last().click();
      await wait(async () => (await json(paths.observation)).state === "idle",
        "the exact synthetic capture session was not retired");
      console.log(`PASS ${width}: authorized Piper audio reached Web Audio before queued HUD work and optional observation`);
    } finally {
      await pauseQuiet?.().catch(() => {});
      await releaseQueue?.().catch(() => {});
      await release?.().catch(() => {});
      await observed?.catch(() => {});
      await context.close();
    }
  }
} finally { await native.close(); }
