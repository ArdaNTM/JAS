import assert from "node:assert/strict";
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const executablePath = process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath();

for (const [width, height, touch] of [[568, 320, false], [390, 760, true]]) {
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
      if (request.method() !== "GET") violations.push(request.method() + " " + url.pathname);
      if (url.pathname.endsWith("/contract")) return route.fulfill({ json: { contract_version: 1 } });
      // Opening the guide on the last part of the list tests real current-card recovery.
      return route.fulfill({ status: 503, json: {} });
    });
    await page.goto(origin.href, { waitUntil: "domcontentloaded" });
    await page.locator('.astral-core[data-presence="offline"]').waitFor();
    const cdp = await page.context().newCDPSession(page);
    const crest = page.getByRole("button", { name: "AURA kısayolları", exact: true });
    const panel = page.getByRole("group", { name: "Amblem rehberi", exact: true });
    const menuGuide = page.getByRole("button", { name: "Amblem durumlarını göster", exact: true });
    const reader = panel.getByRole("region", { name: "Durum açıklamaları", exact: true });
    const back = panel.getByRole("button", { name: "Geri: Kısayollara dön", exact: true });
    const current = reader.locator("[data-current=true]");
    const panelState = () => panel.evaluate(node => {
      const p = node.getBoundingClientRect(), v = visualViewport;
      const card = node.querySelector("[data-current=true] dt").getBoundingClientRect();
      const head = node.querySelector(".crest-guide-heading").getBoundingClientRect();
      const heading = node.querySelector(".crest-guide-heading h2");
      return {
        scroll: node.scrollTop, end: node.scrollHeight - node.clientHeight,
        viewport: [window.scrollX, window.scrollY, v.offsetLeft, v.offsetTop],
        sticky: getComputedStyle(heading.parentElement).position === "sticky",
        inset: Number.parseFloat(getComputedStyle(node).scrollPaddingBlockStart) || 0,
        top: p.top, bottom: p.bottom, headBottom: head.bottom,
        cardTop: card.top, cardBottom: card.bottom,
      };
    });
    const keyOn = async (target, key) => { await target.focus(); await page.keyboard.press(key); };
    const focused = target => target.evaluate(node => document.activeElement === node);
    async function launchGuide(pointer = false) {
      if (pointer) {
        await crest.locator(".crest-touch-caption").tap();
        await menuGuide.tap();
      } else {
        await keyOn(crest, "Enter");
        await keyOn(menuGuide, "Enter");
      }
      await panel.waitFor();
      assert.equal(await focused(back), true, "the way back remains the first deliberate focus");
    }
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 32, fixed: 32 } });
    await launchGuide();
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 2.35 });
    await page.waitForFunction(() => {
      const panel = document.querySelector(".crest-links"), v = visualViewport;
      const box = panel.getBoundingClientRect();
      return v.scale > 2.3 && box.height < v.height && panel.dataset.guideSticky !== undefined;
    });
    const before = await panelState();
    const guideAction = back.locator(".crest-guide-back-label");
    assert.equal(await guideAction.innerText(), "Geri");
    assert.equal(await guideAction.evaluate(el => getComputedStyle(el).whiteSpace), "nowrap");
    assert.ok((await guideAction.boundingBox()).width < (await panel.boundingBox()).width / 2);
    assert.equal(before.sticky, false, "large chrome must not consume the compact reading viewport");
    assert.equal(before.inset, 0);
    assert.equal(await reader.locator("dd").first().evaluate(el => getComputedStyle(el).fontSize), "24px");
    assert.equal(await reader.locator("dd").first().evaluate(el => getComputedStyle(el).marginInlineStart), "0px",
      "large words can use the full text column without a decorative indent");
    assert.equal(await current.getAttribute("aria-current"), "true");
    assert.match(await current.locator("dt").innerText(), /Çekirdek çevrimdışı/);
    assert.ok(before.cardTop > before.bottom, "baseline first visible rows do not include the current state");

    await page.keyboard.press("Tab");
    assert.equal(await focused(reader), true, "Tab enters the descriptions instead of leaving and closing the guide");
    const focusStyle = await reader.evaluate(el => getComputedStyle(el).outlineStyle);
    assert.notEqual(focusStyle, "none");
    const entered = await panelState();
    assert.ok(entered.scroll > 0, "first keyboard reading focus brings the current status to its reading lane");
    assert.ok(entered.cardTop >= entered.top + entered.inset - 2 && entered.cardTop < entered.bottom - 20);
    if (process.env.AURA_CREST_SCREENSHOT_DIR) {
      await page.screenshot({path: process.env.AURA_CREST_SCREENSHOT_DIR + `/crest-guide-${width}-large-current.png`});
    }
    const windowPosition = entered.viewport;
    for (const [key, moved] of [["Home", "start"], ["ArrowDown", "after"], ["PageDown", "after"], ["PageUp", "before"], ["End", "end"]]) {
      const prior = (await panelState()).scroll;
      await page.keyboard.press(key);
      const actual = await panelState();
      if (moved === "start") assert.equal(actual.scroll, 0);
      else if (moved === "end") assert.ok(Math.abs(actual.scroll - actual.end) < 2);
      else if (moved === "before") assert.ok(actual.scroll < prior);
      else assert.ok(actual.scroll > prior);
      assert.deepEqual(actual.viewport, windowPosition, "reading keys never move the surrounding HUD");
      if (key === "PageDown" && process.env.AURA_CREST_SCREENSHOT_DIR) {
        await page.screenshot({path: process.env.AURA_CREST_SCREENSHOT_DIR + `/crest-guide-${width}-large-page.png`});
      }
    }
    await page.keyboard.press("Escape");
    assert.equal(await panel.isVisible(), false);
    assert.equal(await focused(menuGuide), true);
    await page.keyboard.press("Escape");
    assert.equal(await focused(crest), true);

    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 16, fixed: 16 } });
    await launchGuide(touch);
    const roomy = await panelState();
    assert.equal(roomy.sticky, true, "a roomy guide keeps its Back control visible without consuming the reading lane");
    assert.ok(roomy.headBottom < roomy.bottom - 64);
    assert.equal(await reader.locator("dd").first().evaluate(el => getComputedStyle(el).fontSize), "12px");
    await page.keyboard.press("Tab");
    assert.equal(await focused(reader), true);
    await page.keyboard.press("Home");
    assert.equal((await panelState()).scroll, 0);
    await page.keyboard.press("Tab");
    assert.equal(await panel.isVisible(), false, "the nonmodal guide never traps keyboard users");
    assert.equal(await page.locator("#aura-text-panel").isVisible(), false);
    assert.deepEqual(violations, []);
    console.log(`PASS ${width}×${height}: browser 200% text, usable current definition at 2.35×, scoped scrolling, natural exit`);
  } finally { await browser.close(); }
}
