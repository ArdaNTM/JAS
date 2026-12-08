import assert from "node:assert/strict";
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const executablePath = process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath();

for (const [width, height, touch] of [[390, 760, true], [568, 320, false]]) {
  const browser = await chromium.launch({ executablePath, args: runtime?.args });
  try {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch });
    const violations = [];
    await page.emulateMedia({ reducedMotion: "reduce", forcedColors: width === 568 ? "active" : "none" });
    page.on("pageerror", error => violations.push(error.message));
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => { throw Error("Unexpected native device request"); };
    });
    await page.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin.origin) { violations.push(url.origin); return route.abort(); }
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (url.pathname === "/api/health") return route.fulfill({ json: { status: "healthy", components: {} } });
      if (url.pathname.endsWith("/contract")) return route.fulfill({ json: { contract_version: 1 } });
      if (request.method() !== "GET") violations.push(request.method() + " " + url.pathname);
      return route.fulfill({ status: 503, json: {} });
    });
    await page.goto(origin.href, { waitUntil: "domcontentloaded" });
    await page.locator('.astral-core[data-presence="idle"]').waitFor();
    const cdp = await page.context().newCDPSession(page);
    const crest = page.getByRole("button", { name: "AURA kısayolları", exact: true });
    const caption = crest.locator(".crest-touch-caption");
    const help = page.locator(".crest-activation-hint");
    const description = crest.locator(".crest-activation-description");
    const status = page.locator(".crest-label");
    const primary = status.locator(".crest-status-primary");
    const links = page.locator(".crest-links");
    const viewer = page.locator("#aura-text-panel");
    const size = locator => locator.evaluate(el => Number.parseFloat(getComputedStyle(el).fontSize));
    const geometry = locator => locator.evaluate(el => {
      const r = el.getBoundingClientRect(), v = visualViewport;
      return { bounds: r.toJSON(), viewport: [v.offsetLeft, v.offsetTop, v.width, v.height],
        inside: r.left >= v.offsetLeft - 1 && r.right <= v.offsetLeft + v.width + 1
          && r.top >= v.offsetTop - 1 && r.bottom <= v.offsetTop + v.height + 1 };
    });
    const defaultSize = await size(primary);
    const defaultHelp = await size(help);
    const defaultCaption = await size(caption);
    assert.equal(await help.isVisible(), false);

    // CDP changes real Chromium default font preference, not site-injected styles.
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 32, fixed: 32 } });
    assert.equal(await size(page.locator("html")), 32);
    assert.equal(await size(primary), defaultSize * 2);
    assert.equal(await size(help), defaultHelp * 2);
    if (touch) {
      assert.equal(await size(caption), defaultCaption * 2);
      assert.ok((await status.boundingBox()).y >= (await caption.boundingBox()).y + (await caption.boundingBox()).height);
      await caption.tap();
      await links.waitFor();
      const entry = links.getByRole("button", { name: "Yazı alanına git", exact: true });
      assert.equal(await size(entry), 26);
      assert.ok((await entry.boundingBox()).height >= 44);
      await links.getByRole("button", { name: "Kısayolları kapat", exact: true }).tap();
      assert.equal(await viewer.isVisible(), false);
    } else {
      await crest.hover();
      await help.waitFor();
      assert.equal((await geometry(help)).inside, true);
      await page.keyboard.press("Escape");
      await help.waitFor({ state: "hidden" });
    }

    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 2.35 });
    await page.waitForFunction(() => visualViewport.scale > 2.3);
    await crest.evaluate(el => el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" }));
    await page.keyboard.press("Tab");
    await crest.focus();
    await help.waitFor();
    const actual = await geometry(help);
    assert.equal(actual.inside, true, "visible label must fit the actual zoomed viewport: " + JSON.stringify(actual));
    assert.equal(await crest.getAttribute("aria-describedby"), await description.getAttribute("id"));
    assert.match(await description.innerText(), /Yazı, ses ayarları, amblem durumları ve görünüm/);
    assert.equal(await help.getAttribute("aria-hidden"), "true");
    if (width === 568) {
      assert.equal(await help.getAttribute("data-hint-compact"), "true");
      assert.equal(await help.getAttribute("data-hint-interactive"), "false");
      assert.equal(await help.evaluate(el => getComputedStyle(el).pointerEvents), "none",
        "the overlap-safe keyboard hint cannot take the crest's hit area");
    }
    await page.keyboard.press("Escape");
    assert.equal(await help.isVisible(), false);
    assert.equal(await crest.evaluate(el => document.activeElement === el), true);
    assert.equal(await crest.getAttribute("aria-expanded"), "false");
    assert.deepEqual((await geometry(crest)).viewport, actual.viewport, "dismissing the hint must not pan the user");
    await page.keyboard.press("Enter");
    await links.waitFor();
    assert.equal(await help.isVisible(), false);
    assert.equal(await size(links.getByRole("button", { name: "Yazı alanına git", exact: true })), 26);
    await page.keyboard.press("Escape");
    await links.waitFor({ state: "hidden" });
    assert.equal(await viewer.isVisible(), false);
    assert.deepEqual(violations, []);
    console.log(`PASS ${width}×${height}: browser-native 200% text, unclipped keyboard/hover hint at 2.35× and no focus/scroll changes`);
  } finally { await browser.close(); }
}
