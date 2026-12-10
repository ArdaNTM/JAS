import assert from "node:assert/strict";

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
try {
  for (const [width, height] of [[430, 280], [390, 760], [1280, 800]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 600 });
    const violations = [];
    try {
      page.setDefaultTimeout(9000);
      await page.emulateMedia({ reducedMotion:"reduce", forcedColors:width < 600 ? "active" : "none" });
      page.on("pageerror", error => violations.push(error.message));
      await page.addInitScript(() => {
        for (const name of ["getUserMedia", "getDisplayMedia"]) {
          navigator.mediaDevices[name] = () => { throw Error("Unexpected native device request"); };
        }
      });
      await page.route("**/*", route => {
        const request = route.request(), url = new URL(request.url());
        if (url.origin !== origin.origin) { violations.push(url.origin); return route.abort(); }
        if (!url.pathname.startsWith("/api/")) return route.continue();
        if (request.method() !== "GET") { violations.push(request.method()); return route.abort(); }
        if (url.pathname.endsWith("/contract")) return route.fulfill({ json:{ contract_version:1 } });
        return route.fulfill({ status:503, json:{} });
      });
      await page.goto(origin.href, { waitUntil:"domcontentloaded" });
      await page.locator('.astral-core[data-presence="offline"]').waitFor();
      const cdp = await page.context().newCDPSession(page);
      const button = name => page.getByRole("button", { name, exact:true });
      const crest = button("AURA kısayolları");
      const guide = button("Amblem durumlarını göster");
      const appearance = button("Amblem görünümünü değiştir");
      const frames = () => page.evaluate(() => new Promise(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))));
      const labelGeometry = locator => locator.evaluate(node => {
        const panel = node.closest(".crest-links"), rect = panel.getBoundingClientRect();
        const bounds = node.getBoundingClientRect(), viewport = visualViewport;
        const firstGlyph = new Range();
        firstGlyph.setStart(node.firstChild, 0);
        firstGlyph.setEnd(node.firstChild, 1);
        const first = firstGlyph.getBoundingClientRect();
        return {
          focused:document.activeElement===node,
          top:Math.max(rect.top+1,viewport.offsetTop),
          bottom:Math.min(rect.bottom-1,viewport.offsetTop+viewport.height),
          itemTop:bounds.top, itemBottom:bounds.bottom, firstTop:first.top, firstBottom:first.bottom,
          scroll:panel.scrollTop,
          viewport:[scrollX,scrollY,viewport.offsetLeft,viewport.offsetTop],
        };
      });
      await crest.press("Enter");
      await guide.press("Enter");
      const reader = page.getByRole("region", { name:"Durum açıklamaları", exact:true });
      await reader.waitFor();
      await cdp.send("Page.setFontSizes", { fontSizes:{ standard:32, fixed:32 } });
      await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor:2.35 });
      await page.waitForFunction(() => visualViewport.scale>2.3 &&
        document.querySelector(".crest-links")?.dataset.guideSticky!==undefined);
      await frames();
      await page.keyboard.press("Tab");
      assert.equal(await reader.evaluate(node => document.activeElement===node), true);
      await page.keyboard.press("End");
      const outcomes = [];
      for (const target of [guide,appearance]) {
        if (target===appearance) await appearance.press("Enter");
        const view = await page.evaluate(() => [scrollX,scrollY,visualViewport.offsetLeft,visualViewport.offsetTop]);
        await page.keyboard.press("Escape");
        await frames();
        const state = await labelGeometry(target);
        assert.equal(state.focused,true,"Escape returns to the corresponding existing shortcut, not body");
        assert.deepEqual(state.viewport,view,"realignment scrolls only the panel, not the HUD");
        const leadingReadable=state.firstTop>=state.top-2&&state.firstBottom<=state.bottom+2;
        if (width===430) {
          assert.ok(state.itemBottom-state.itemTop > state.bottom-state.top, "430px fixture needs a truly oversized multiline control");
          assert.equal(leadingReadable,!stock,"an oversized shortcut must reveal its first word, not just its bottom");
        } else {
          assert.equal(leadingReadable,true,"a normally sized shortcut retains its readable leading word");
        }
        outcomes.push(Math.round(state.firstTop-state.top));
      }
      await page.keyboard.press("Escape");
      assert.equal(await crest.evaluate(node => document.activeElement===node),true);
      assert.equal(await crest.getAttribute("aria-expanded"),"false");
      assert.equal(await page.locator("#aura-text-panel").isVisible(),false);
      assert.deepEqual(violations,[]);
      console.log(`${stock?"STOCK":"PASS"} ${width}×${height}: return shortcut leading text offsets ${outcomes.join("/")}; no HUD pan, devices or writes.`);
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
