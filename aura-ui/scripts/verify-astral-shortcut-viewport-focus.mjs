import assert from "node:assert/strict";

const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const args = runtime?.args.filter(arg => !["--disable-web-security", "--disable-site-isolation-trials", "--allow-running-insecure-content", "--single-process"].includes(arg));
const browser = await chromium.launch({ executablePath: process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath(), args });

try {
  for (const [width, height, touch] of [[1280, 800, false], [390, 760, true]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch });
    try {
      const unexpected = [];
      await page.emulateMedia({ reducedMotion: "reduce", forcedColors: touch ? "active" : "none" });
      await page.addInitScript(() => {
        navigator.mediaDevices.getUserMedia = () => { throw Error("Unexpected native device request"); };
      });
      page.on("pageerror", error => unexpected.push(error.message));
      await page.route("**/*", route => {
        const request = route.request(), url = new URL(request.url());
        if (url.origin !== origin.origin) { unexpected.push(url.origin); return route.abort(); }
        if (!url.pathname.startsWith("/api/")) return route.continue();
        if (request.method() !== "GET") unexpected.push(request.method() + " " + url.pathname);
        return route.fulfill({ status: 503, json: {} });
      });
      await page.goto(origin.href, { waitUntil: "domcontentloaded" });
      const cdp = await page.context().newCDPSession(page);
      const crest = page.getByRole("button", { name: "AURA kısayolları", exact: true });
      const group = page.getByRole("group", { name: "AURA kısayolları", exact: true });
      const appearance = group.getByRole("button", { name: "Amblem görünümünü değiştir", exact: true });
      await crest.focus();
      await page.keyboard.press("Enter");
      await group.waitFor();
      // Real tab traversal, not layout-side focus or scripted changes to the scrollport.
      for (let i = 0; i < 6; i++) await page.keyboard.press("Tab");
      await appearance.evaluate(e => { if (document.activeElement !== e) throw Error("Expected final shortcut keyboard focus"); });

      function shortcutFocusEvidence(button) {
        const panel = button.closest(".crest-links"), rect = button.getBoundingClientRect();
        const clip = panel.getBoundingClientRect(), window = button.ownerDocument.defaultView;
        const visual = window.visualViewport, min = Math.max(clip.top, visual.offsetTop), max = Math.min(clip.bottom, visual.offsetTop + visual.height);
        const y = (Math.max(min, rect.top) + Math.min(max, rect.bottom)) / 2;
        const x = Math.max(visual.offsetLeft, rect.left) + 10;
        return {
          focused: document.activeElement === button,
          scroll: panel.scrollTop, top: rect.top, bottom: rect.bottom,
          overlap: Math.min(max, rect.bottom) - Math.max(min, rect.top),
          hit: button.contains(document.elementFromPoint(x, y)),
          viewport: [visual.offsetTop, visual.offsetLeft],
        };
      }

      const before = await appearance.evaluate(shortcutFocusEvidence);
      assert.equal(before.focused, true);
      assert.equal(before.hit, true);
      await cdp.send("Page.setFontSizes", { fontSizes: { standard: 32, fixed: 32 } });
      await page.setViewportSize(touch ? { width: 568, height: 320 } : { width: 640, height: 360 });
      if (touch) await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 2.35 });
      await page.waitForFunction(() => {
        const panel = document.querySelector(".crest-links");
        return panel.getBoundingClientRect().height <= visualViewport.height - 8
          && panel.scrollHeight > panel.clientHeight + 60;
      });
      const endpoint = await appearance.elementHandle();
      await page.waitForFunction(node => {
        const panel = node.closest(".crest-links").getBoundingClientRect();
        const rect = node.getBoundingClientRect();
        return document.activeElement === node
          && Math.min(panel.bottom, rect.bottom) - Math.max(panel.top, rect.top) >= 44;
      }, endpoint, { timeout: 3500 });
      const after = await endpoint.evaluate(shortcutFocusEvidence);
      assert.equal(after.focused, true);
      assert.ok(after.scroll > 60 && after.overlap >= 44 && after.hit, JSON.stringify(after));
      assert.deepEqual(after.viewport, before.viewport, "only the disclosure should scroll; the page/pinch window should stay put");

      if (process.env.AURA_CREST_SCREENSHOT_DIR) {
        await page.screenshot({path: process.env.AURA_CREST_SCREENSHOT_DIR + `/crest-shortcut-reflow-${width}.png`});
      }
      if (!touch) {
        const bounds = await group.boundingBox();
        await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
        await page.mouse.wheel(0, -900);
        await page.waitForFunction(panel => panel.scrollTop === 0, await group.elementHandle());
        assert.equal(await appearance.evaluate(el => document.activeElement === el), true,
          "deliberate reading scroll should not forcibly change keyboard focus");
        await page.keyboard.press("Shift+Tab");
        await page.keyboard.press("Tab");
        assert.ok((await appearance.evaluate(shortcutFocusEvidence)).hit,
          "the next intentional keyboard focus should recover the visible shortcut");
      }
      await page.keyboard.press("Enter");
      const workshop = page.getByRole("group", { name: "Amblem görünümü ayarları", exact: true });
      await workshop.waitFor();
      await page.keyboard.press("Escape");
      await group.waitFor();
      assert.equal(await appearance.evaluate(el => document.activeElement === el), true);
      await page.keyboard.press("Escape");
      await group.waitFor({ state: "hidden" });
      assert.equal(await crest.evaluate(el => document.activeElement === el), true);
      assert.equal(await page.locator("#aura-text-panel").isVisible(), false);
      assert.deepEqual(unexpected, []);
      console.log(`PASS ${width}: focused shortcut remains visible and actionable after large text/reflow; overlap ${after.overlap.toFixed(1)}px, panel scroll ${after.scroll}px`);
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
