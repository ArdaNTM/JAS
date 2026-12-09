import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const blocked = new Set(["--disable-web-security", "--disable-site-isolation-trials", "--allow-running-insecure-content", "--single-process"]);
const browser = await chromium.launch({
  executablePath: process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath(),
  args: runtime?.args.filter(arg => !blocked.has(arg.split("=")[0])),
});
const baseline = process.argv.includes("--baseline-only");
const evidence = process.env.AURA_EVIDENCE_DIR;
if (evidence) await mkdir(evidence, { recursive: true });

try {
  for (const [width, height] of [[1280, 800], [390, 760]]) {
    for (const reachable of [true, false]) {
      const touch = width === 390;
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch });
      const faults = [];
      let releaseFirst, firstSeen, failNext = false;
      const pending = new Promise(resolve => { releaseFirst = resolve; });
      const seen = new Promise(resolve => { firstSeen = resolve; });
      let probes = 0;
      try {
        await page.emulateMedia({ reducedMotion: "reduce", forcedColors: touch ? "active" : "none", colorScheme: "dark" });
        await page.addInitScript(() => {
          window.sensorRequests = 0;
          for (const key of ["getUserMedia", "getDisplayMedia"]) {
            navigator.mediaDevices[key] = () => { window.sensorRequests++; throw Error("Unexpected native device request"); };
          }
        });
        page.on("pageerror", error => faults.push(error.message));
        await page.route("**/*", async route => {
          const request = route.request(), url = new URL(request.url());
          if (url.origin !== origin.origin) { faults.push(url.origin); return route.abort(); }
          if (!url.pathname.startsWith("/api/")) return route.continue();
          if (request.method() !== "GET") { faults.push(request.method() + " " + url.pathname); return route.abort(); }
          if (url.pathname === "/api/health") {
            if (++probes === 1) {
              firstSeen();
              await pending;
              if (!reachable) return route.fulfill({ status: 503, json: {} });
            } else if (failNext) return route.fulfill({ status: 503, json: {} });
            return route.fulfill({ json: { status: "healthy", components: {} } });
          }
          if (url.pathname.endsWith("/contract")) return route.fulfill({ json: { contract_version: 1 } });
          return route.fulfill({ status: 503, json: {} });
        });
        await page.goto(origin.href, { waitUntil: "domcontentloaded" });
        await seen;
        const core = page.locator(".astral-core");
        const mast = page.locator(".astral-brand");
        const label = core.locator(".crest-status-primary");
        const mark = core.locator(".crest-label [data-signal-mark]");
        await label.waitFor();
        const text = "Çekirdek bağlantısı kontrol ediliyor";
        assert.equal(await core.getAttribute("data-presence"), baseline ? "offline" : "checking");
        assert.equal(await label.innerText(), baseline ? "Çekirdek çevrimdışı" : text);
        assert.equal(await mast.getAttribute("data-connection"), baseline ? null : "checking");
        if (evidence && reachable) await page.screenshot({ path: join(evidence, `checking-${baseline ? "stock" : "fixed"}-${width}.png`) });
        if (baseline) {
          releaseFirst();
          console.log(`STOCK ${width}: declares offline before health reply (${reachable ? "later healthy" : "later failed"})`);
          continue;
        }
        assert.equal(await mark.getAttribute("data-signal-mark"), "checking");
        assert.equal(await core.locator(".crest-seal-checking").isVisible(), true);
        assert.equal(await core.locator(".crest-toggle").evaluate(node => node.getAnimations({ subtree: true }).length), 0);
        if (touch) assert.equal(await core.locator(":scope > .astral-contrast-dial [data-contrast-signal]").getAttribute("data-contrast-signal"), "checking");
        assert.equal(await page.locator("#aura-text-panel").isVisible(), false);
        assert.equal(await page.evaluate(() => window.sensorRequests), 0);
        releaseFirst();
        if (reachable) {
          await page.locator('.astral-core[data-presence="idle"]').waitFor();
          assert.equal(await label.innerText(), "Hazır");
          assert.equal(await mast.getAttribute("data-connection"), "online");
          failNext = true;
        }
        await page.locator('.astral-core[data-presence="offline"]').waitFor({ timeout: 8000 });
        assert.equal(await label.innerText(), "Çekirdek çevrimdışı");
        assert.equal(await mast.getAttribute("data-connection"), "offline");
        assert.equal(await mark.getAttribute("data-signal-mark"), "offline");
        failNext = false;
        await page.locator('.astral-core[data-presence="idle"]').waitFor({ timeout: 8000 });
        assert.equal(await label.innerText(), "Hazır");
        assert.deepEqual(faults, []);
        console.log(`PASS ${width}: initial probe pending, ${reachable ? "ready → later disconnect" : "initial failed"}, poll recovery; no capture`);
      } finally {
        releaseFirst();
        await page.close();
      }
    }
  }
} finally { await browser.close(); }
