import assert from "node:assert/strict";
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const executablePath = process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath();

for (const [width, height, absence] of [[390, 760, "null"], [568, 320, "throw"]]) {
  const browser = await chromium.launch({ executablePath, args: runtime?.args });
  try {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: width === 390 });
    await page.emulateMedia({ reducedMotion: "no-preference", forcedColors: "none" });
    let finishReply;
    const writes = [], errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(mode => {
      navigator.mediaDevices.getUserMedia = () => { throw Error("Unexpected native device request"); };
      const counters = { availability: mode, failDraw: false, acquisitions: 0, failures: 0, paints: 0, readyAtDraw: [] };
      window.crestRaster = counters;
      const request = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (...args) {
        if (args[0] === "2d" && this.matches(".astral-core > canvas")) {
          counters.acquisitions++;
          if (counters.availability === "null") return null;
          if (counters.availability === "throw") throw Error("test-only unavailable Canvas2D");
        }
        return request.apply(this, args);
      };
      const clear = CanvasRenderingContext2D.prototype.clearRect;
      CanvasRenderingContext2D.prototype.clearRect = function (...args) {
        if (this.canvas.matches(".astral-core > canvas")) {
          if (counters.failDraw) {
            counters.failures++;
            // Mutate genuine drawing state to check that recovering resets a
            // previously half-finished context, not only its CSS visibility.
            this.save();
            this.globalAlpha = 0;
            throw Error("test-only failed canvas frame");
          }
          counters.paints++;
          const host = this.canvas.parentElement;
          counters.readyAtDraw.push([
            host.dataset.crestCanvasReady, this.globalAlpha,
            getComputedStyle(this.canvas).visibility,
            getComputedStyle(host.querySelector(".astral-contrast-dial")).display,
          ]);
        }
        return clear.apply(this, args);
      };
    }, absence);
    await page.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin.origin) { errors.push(url.origin); return route.abort(); }
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (url.pathname === "/api/health") return route.fulfill({ json: { status:"healthy", components:{} } });
      if (url.pathname.endsWith("/contract")) return route.fulfill({ json: { contract_version:1 } });
      if (request.method() !== "GET") writes.push(url.pathname);
      if (url.pathname === "/api/assistant/respond/stream" && request.method() === "POST") {
        return new Promise(resolve => {
          finishReply = () => resolve(route.fulfill({
            contentType: "application/x-ndjson", body: '{"delta":"Yerel deneme tamamlandı."}\n{"done":true}\n',
          }));
        });
      }
      return route.fulfill({ status:503, json:{} });
    });
    await page.goto(origin.href, { waitUntil:"domcontentloaded" });
    const core = page.locator(".astral-core");
    const canvas = core.locator("canvas");
    const vector = core.locator(".astral-contrast-dial");
    const signal = vector.locator("[data-contrast-signal]");
    const mark = core.locator(".crest-label .crest-status-primary");
    const counters = () => page.evaluate(() => window.crestRaster);
    const failed = async () => {
      await page.locator('.astral-core[data-crest-canvas-ready="false"]').waitFor();
      assert.equal(await vector.isVisible(), true);
      assert.equal(await vector.getAttribute("aria-hidden"), "true");
      assert.equal(await canvas.evaluate(node => getComputedStyle(node).visibility), "hidden");
      assert.equal(await core.getAttribute("data-crest-rest"), "true");
    };
    const pixels = () => canvas.evaluate(node => {
      const context = node.getContext("2d");
      return context.getImageData(Math.floor(node.width / 2), Math.floor(node.height / 2), 1, 1).data[3];
    });
    const ready = async baseline => {
      await page.locator('.astral-core[data-crest-canvas-ready="true"]').waitFor();
      assert.equal(await vector.isVisible(), false);
      assert.equal(await canvas.evaluate(node => getComputedStyle(node).visibility), "visible");
      assert.ok(await pixels() > 0, "assert on genuine browser pixels, not just a successful getContext");
      assert.deepEqual((await counters()).readyAtDraw[baseline], ["false", 1, "hidden", "block"],
        "the first real recovery frame drew cleanly behind the vector; swap followed completion");
    };
    const dispatch = name => canvas.evaluate((node, type) => node.dispatchEvent(new Event(type, { cancelable:true })), name);
    await page.locator('.astral-core[data-presence="idle"]').waitFor();
    await failed();
    await page.waitForFunction(() => window.crestRaster.acquisitions > 0);
    const initial = await counters();
    await page.waitForTimeout(180);
    assert.deepEqual(await counters(), initial, "unavailable context does not create an acquisition loop");
    assert.equal(await signal.getAttribute("data-contrast-signal"), "idle");
    assert.equal(await mark.innerText(), "Hazır");
    if (process.env.AURA_CREST_SCREENSHOT_DIR) {
      await page.screenshot({path: process.env.AURA_CREST_SCREENSHOT_DIR + `/crest-${width}-no-canvas.png`});
    }

    await page.getByRole("button", { name:"Ayarlar ve araçlar", exact:true }).click();
    await page.getByRole("button", { name:"Sesli sohbet", exact:true }).click();
    const settings = page.getByRole("dialog");
    const speech = settings.getByRole("button", { name:"Yanıt sesi", exact:true });
    if (await speech.getAttribute("aria-pressed") === "true") await speech.click();
    assert.equal(await speech.getAttribute("aria-pressed"), "false");
    await settings.getByRole("button", { name:"Kapat", exact:true }).click();
    await page.getByRole("button", { name:"Yazı panelini aç", exact:true }).click();
    const writer = page.locator("#aura-text-panel");
    await writer.getByRole("textbox", { name:"AURA sohbet mesajı", exact:true }).fill("Bu yerel deneme.");
    await writer.getByRole("button", { name:"Sohbeti gönder", exact:true }).click();
    await page.locator('.astral-core[data-presence="processing"]').waitFor();
    const close = writer.getByRole("button", { name:"Yazıyı gizle", exact:true });
    await close.focus();
    await page.keyboard.press("Enter");
    await core.scrollIntoViewIfNeeded();
    await failed();
    assert.equal(await signal.getAttribute("data-contrast-signal"), "processing");
    assert.equal(await mark.innerText(), "İşliyor");
    assert.equal(await core.locator(".crest-toggle .crest-track").evaluate(el => getComputedStyle(el).animationName), "none");

    await page.evaluate(() => { window.crestRaster.availability = "real"; window.crestRaster.failDraw = true; });
    assert.equal(await dispatch("contextrestored"), true);
    await page.waitForFunction(() => window.crestRaster.failures === 1);
    await failed();
    const oneFailure = await counters();
    await page.waitForTimeout(180);
    assert.deepEqual(await counters(), oneFailure, "a failed draw does not retry each animation frame");
    await page.evaluate(() => { window.crestRaster.failDraw = false; });
    await page.setViewportSize({ width: width - 18, height });
    await ready(0);

    // Clearing the DOM bitmap is real browser behavior, even though the
    // illustration of a subsequent draw failure is injected by this test.
    const beforeDrop = await counters();
    await page.evaluate(() => { window.crestRaster.failDraw = true; });
    await canvas.evaluate(node => { node.width = 0; });
    await page.waitForFunction(prior => window.crestRaster.failures > prior, beforeDrop.failures);
    await failed();
    assert.equal(await mark.innerText(), "İşliyor");
    const beforeLost = await counters();
    assert.equal(await dispatch("contextlost"), true, "the native restoration default must not be canceled");
    await page.evaluate(() => { window.crestRaster.failDraw = false; });
    await page.setViewportSize({ width, height });
    await failed();
    await page.waitForTimeout(130);
    assert.equal((await counters()).acquisitions, beforeLost.acquisitions, "only the restore signal can clear explicit loss");
    assert.equal(await dispatch("contextrestored"), true);
    await ready(beforeLost.paints);

    await page.emulateMedia({ forcedColors:"active", colorScheme:"light", reducedMotion:"no-preference" });
    await vector.waitFor();
    assert.equal(await canvas.evaluate(node => getComputedStyle(node).visibility), "hidden");
    const settled = await counters();
    await page.waitForTimeout(130);
    assert.equal((await counters()).paints, settled.paints, "forced system palette still uses the static vector");
    await page.emulateMedia({ forcedColors:"none", reducedMotion:"no-preference" });
    await vector.waitFor({ state:"hidden" });
    await page.waitForFunction(prior => window.crestRaster.paints > prior, settled.paints);
    assert.equal(await writer.isVisible(), false);
    assert.deepEqual(writes, ["/api/assistant/respond/stream"]);
    await finishReply();
    await page.locator('.astral-core[data-presence="idle"]').waitFor();
    await page.waitForFunction(() => {
      const node = document.querySelector(".astral-core > canvas");
      return node.getContext("2d").getImageData(node.width >> 1, node.height >> 1, 1, 1).data[3] > 0;
    });
    const dimensions = await canvas.evaluate(node => ({ width: node.width, height: node.height }));
    const clears = await counters();
    // Width assignment even to its current value resets a real Canvas2D backing.
    assert.equal(await canvas.evaluate(node => {
      node.width = node.width;
      return node.getContext("2d").getImageData(node.width >> 1, node.height >> 1, 1, 1).data[3];
    }), 0);
    await page.waitForFunction(prior => window.crestRaster.paints > prior, clears.paints, { timeout: 1200 });
    await ready(clears.paints);
    assert.deepEqual(await canvas.evaluate(node => ({ width: node.width, height: node.height })), dimensions);
    assert.equal(await mark.innerText(), "Hazır");
    const repaired = await counters();
    await page.waitForTimeout(140);
    assert.deepEqual(await counters(), repaired, "internal recovery writes do not retrigger drawing while idle");
    assert.deepEqual(errors, []);
    console.log(`PASS ${width}×${height}: ${absence} context, failed paint, real bitmap loss, same-size reset, guarded restore, forced palette`);
  } finally { await browser.close(); }
}
