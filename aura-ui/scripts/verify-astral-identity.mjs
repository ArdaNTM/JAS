// Run against localhost npm run preview; use browser tooling from a test workspace.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Use a loopback production preview.");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const browser = await chromium.launch({
  executablePath: process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath(), args: runtime?.args, headless: true,
});
const size = process.argv[2] === "390" ? { width:390, height:760 } : { width:1280, height:800 };
const snapshotFolder = process.env.AURA_EVIDENCE_DIR;
const baseline = process.env.AURA_COMPARE_BASELINE === "1";
try {
  const page = await browser.newPage({ viewport: size, hasTouch: true });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort());
  await page.route("**/api/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.includes("/api/assistant/respond")) return new Promise(resolve => page.once("close", resolve));
    if (path === "/api/health") return route.fulfill({ json: { status:"healthy", components:{} } });
    return route.fulfill({ status: path.endsWith("/contract") ? 200 : 503, json:{ contract_version:1 } });
  });
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => { throw Error("Unexpected audio capture"); };
    window.dialStats = [];
    window.dialPaintCount = 0;
    let last = null;
    const target = CanvasRenderingContext2D.prototype;
    for (const method of ["clearRect", "stroke", "fillText"]) {
      const original = target[method];
      target[method] = function (...args) {
        if (this.canvas.matches(".astral-core canvas")) {
          if (method === "clearRect") {
            window.dialPaintCount++;
            if (last && window.dialStats.length < 300) window.dialStats.push(last);
            last = { stroke:0, fillText:0 };
          } else if (last) last[method]++;
        }
        return original.apply(this, args);
      };
    }
  });
  await page.goto(origin.href, { waitUntil:"domcontentloaded" });
  await page.locator('[data-presence="idle"]').waitFor();
  await page.evaluate(() => document.fonts.ready);
  const crest = page.getByRole("button", { name:"AURA kısayolları" });
  const writer = page.locator("#aura-text-panel");
  assert.equal(await writer.isVisible(), false);
  const symbol = await crest.boundingBox();
  assert.ok(symbol.width >= 44 && symbol.x >= 0 && symbol.x + symbol.width <= size.width);
  if (snapshotFolder) {
    await mkdir(snapshotFolder, { recursive:true });
    await page.screenshot({ path:join(snapshotFolder, (baseline ? "before" : "after") + "-idle-" + size.width + ".png"), timeout:12000 });
  }
  await page.getByRole("button", { name:"Yazı panelini aç", exact:true }).tap();
  await writer.getByRole("textbox").fill("Kısa bir yanıt hazırla");
  await writer.getByRole("button", { name:"Sohbeti gönder" }).tap();
  await page.waitForFunction(() => ["processing","responding"].includes(document.querySelector(".astral-core").dataset.presence));
  await writer.getByRole("button",{name:"Yazıyı gizle"}).tap();
  await crest.scrollIntoViewIfNeeded();
  await page.waitForFunction(() => window.dialStats.length >= 12);
  const stats = await page.evaluate(() => window.dialStats.slice(-8));
  assert.equal(stats.length, 8);
  const highest = Math.max(...stats.map(frame => frame.stroke));
  const labels = Math.max(...stats.map(frame => frame.fillText));
  if (!baseline) { assert.ok(highest <= 12, "track should remain batched"); assert.equal(labels,0); }
  if (snapshotFolder) {
    await page.screenshot({ path:join(snapshotFolder, (baseline ? "before" : "after") + "-working-" + size.width + ".png"), timeout:12000 });
  }
  await page.emulateMedia({ reducedMotion:"reduce" });
  await page.waitForTimeout(100);
  const reducedFrames = await page.evaluate(() => window.dialPaintCount);
  await page.waitForTimeout(240);
  assert.equal(await page.evaluate(() => window.dialPaintCount), reducedFrames);
  assert.equal(await page.locator(".crest-track").evaluate(el => getComputedStyle(el).animationName), "none");
  assert.deepEqual(errors, []);
  console.log(`PASS ${size.width}×${size.height}: at most ${highest} ring strokes and ${labels} canvas labels per working frame, reduced motion static`);
} finally { await browser.close(); }
