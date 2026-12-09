/** Packaged Chromium → AURA → authorized MCP stdio → real stand-in worker.
 * Audio input and voice output are synthetic. Test dispatch order, not latency. */
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { installSyntheticAcousticCapture } from "./acoustic-capture-fixture.mjs";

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
  diagnostics: "/api/speech/live-diagnostics",
};
try {
  for (const width of [390, 1280]) {
    const context = await native.newContext({ viewport: { width, height: 800 }, serviceWorkers: "block",
      hasTouch: width < 500 });
    let pauseQuiet, release, observed;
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
      assert.equal(before.hold, false);
      assert.equal(await page.evaluate(() => window.__voice.sources), 0);
      assert.equal((await json(paths.gate + "/arm", "post")).held, true);

      observed = json(paths.diagnostics);
      observed.catch(() => {});
      await wait(async () => (await gate()).reads === before.reads + 1,
        "MCP server did not start the optional resource request");
      assert.deepEqual(spoken, []);
      await pauseQuiet();
      await frame(.75);
      await frame(.999, true);
      holdQuiet();

      // The stop gate remains closed until after foreground speech reaches
      // the native Web Audio graph. The original Core diagnostics budget in
      // this fixture is much longer; no stopwatch-based performance claim.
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
      await release();
      const after = (await json(paths.diagnostics)).piper_continuity;
      assert.deepEqual(after, { state: "ready", recovery_enabled: true, read: "observed" });
      await pauseQuiet();
      await button("Mikrofonu kapat").last().click();
      await wait(async () => (await json(paths.observation)).state === "idle",
        "the exact synthetic capture session was not retired");
      console.log(`PASS ${width}: real authorized Piper synthesis did not wait for held optional observation`);
    } finally {
      await pauseQuiet?.().catch(() => {});
      await release?.().catch(() => {});
      await observed?.catch(() => {});
      await context.close();
    }
  }
} finally { await native.close(); }
