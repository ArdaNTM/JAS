import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const restricted = new Set(["--disable-web-security", "--disable-site-isolation-trials", "--allow-running-insecure-content", "--single-process"]);
const browser = await chromium.launch({
  executablePath: process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath(),
  args: runtime?.args.filter(arg => !restricted.has(arg.split("=")[0])),
});
const stock = process.argv.includes("--baseline-only");
const evidence = process.env.AURA_EVIDENCE_DIR;
if (evidence) await mkdir(evidence, { recursive: true });

async function check(width, height) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 500 });
  const errors = [];
  let releaseFirst;
  const firstPending = new Promise(resolve => { releaseFirst = resolve; });
  let calls = 0;
  try {
    page.setDefaultTimeout(7500);
    await page.emulateMedia({ reducedMotion: "reduce", forcedColors: width < 500 ? "active" : "none", colorScheme: "dark" });
    await page.addInitScript(() => {
      for (const name of ["getUserMedia", "getDisplayMedia"]) {
        navigator.mediaDevices[name] = () => { throw Error("Unexpected native device request"); };
      }
    });
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin.origin) { errors.push(url.origin); return route.abort(); }
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (request.method() !== "GET") { errors.push(request.method() + " " + url.pathname); return route.abort(); }
      if (url.pathname === "/api/health") {
        const order = ++calls;
        if (order === 1) {
          await firstPending;
          return route.fulfill({ status: 503, json: {} });
        }
        if (order === 2) return route.fulfill({ json: { status: "degraded", components: { inference: { status: "unavailable" } } } });
        if (order === 3) return route.fulfill({ json: { status: "healthy", components: { inference: { status: "healthy" } } } });
        return route.fulfill({ status: 503, json: {} });
      }
      if (url.pathname.endsWith("/contract")) return route.fulfill({ json: { contract_version: 1 } });
      return route.fulfill({ status: 503, json: {} });
    });
    await page.goto(origin.href, { waitUntil: "domcontentloaded" });
    const core = page.locator(".astral-core");
    const brand = page.locator(".astral-brand");
    const label = core.locator(".crest-status-primary");
    const mode = value => page.locator('.astral-core[data-presence="' + value + '"]').waitFor();
    await mode("checking");
    const served = () => page.waitForResponse(response => {
      const path = new URL(response.url()).pathname;
      return path === "/api/health";
    });
    const limitedReply = await served();
    assert.equal(limitedReply.status(), 200);
    await mode(stock ? "offline" : "limited");
    assert.equal(await label.innerText(), stock ? "Çekirdek çevrimdışı" : "Çekirdek sınırlı çalışıyor");
    assert.equal(await brand.getAttribute("data-connection"), stock ? "offline" : "limited");
    if (!stock) {
      assert.equal(await brand.locator("small").innerText(), "Çekirdek sınırlı");
      const sameToolsRow = await brand.evaluate(node => {
        const utility = node.parentElement.querySelector(".astral-home-utility-toggle");
        const top = node.getBoundingClientRect(), button = utility.getBoundingClientRect();
        return Math.abs((top.top + top.bottom) / 2 - (button.top + button.bottom) / 2) <= 2;
      });
      assert.equal(sameToolsRow, true, "the native limited cue keeps the quiet masthead and tools in one row");
    }
    if (evidence) await page.screenshot({ path: join(evidence, `health-limited-${stock ? "stock" : "fixed"}-${width}.png`) });
    if (!stock) {
      assert.equal(await core.locator(".crest-label [data-signal-mark]").getAttribute("data-signal-mark"), "limited");
      assert.equal(await core.locator(".crest-seal-limited").isVisible(), true);
      assert.equal(await core.locator(".crest-toggle").evaluate(target => target.getAnimations({ subtree: true }).length), 0);
      if (width < 500) assert.equal(await core.locator(":scope > .astral-contrast-dial [data-contrast-signal]").getAttribute("data-contrast-signal"), "limited");
    }
    await mode("idle");
    assert.equal(await brand.getAttribute("data-connection"), "online");
    await core.evaluate(node => {
      window.seenHealthModes = [];
      new MutationObserver(() => window.seenHealthModes.push(node.dataset.presence))
        .observe(node, { attributes: true, attributeFilter: ["data-presence"] });
    });
    const old = served();
    releaseFirst();
    assert.equal((await old).status(), 503, "an older status actually reached the browser");
    if (stock) {
      await mode("offline");
      console.log(`STOCK ${width}: HTTP 200 degraded declared offline; old failure overwrote newer healthy`);
      return;
    }
    // A real fourth failure, unlike the stale first one, must change the label.
    // Wait a render turn after the delayed response, then verify the complete
    // mutation record until the scheduled, newer failure actually arrives.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.deepEqual(await page.evaluate(() => window.seenHealthModes), []);
    const currentFailure = await served();
    assert.equal(currentFailure.status(), 503);
    await mode("offline");
    assert.deepEqual(await page.evaluate(() => window.seenHealthModes), ["offline"]);
    assert.equal(await brand.getAttribute("data-connection"), "offline");
    assert.equal(await label.innerText(), "Çekirdek çevrimdışı");
    assert.equal(await page.locator("#aura-text-panel").isVisible(), false);
    assert.deepEqual(errors, []);
    console.log(`PASS ${width}: delayed health ordering, reachable-limited, restored, real offline; quiet by default and no capture`);
  } finally { releaseFirst(); await page.close(); }
}

try { await Promise.all([check(1280, 800), check(390, 760)]); }
finally { await browser.close(); }
