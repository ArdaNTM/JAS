// Device-free production test, including the visual viewport after composer collapse.
import assert from "node:assert/strict";
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Use a loopback production preview.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const executablePath = process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath();

for (const [width, height] of [[390, 760], [568, 320]]) {
  const browser = await chromium.launch({ executablePath, args: runtime?.args });
  try {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: true });
    const violations = [];
    await page.emulateMedia({ reducedMotion: "reduce", forcedColors: width === 568 ? "active" : "none" });
    await page.route("**/*", route => {
      const { method, url } = { method: route.request().method(), url: new URL(route.request().url()) };
      if (url.origin !== origin.origin) { violations.push(url.origin); return route.abort(); }
      if (url.pathname.endsWith("/health")) return route.fulfill({ json: { status: "healthy", components: {} } });
      if (url.pathname.endsWith("/contract")) return route.fulfill({ json: { contract_version: 1 } });
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (method !== "GET") violations.push(method + " " + url.pathname);
      return route.fulfill({ status: 503, json: {} });
    });
    page.on("pageerror", error => violations.push(error.message));
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => { throw Error("Unexpected native device request"); };
    });
    await page.goto(origin.href, { waitUntil: "domcontentloaded" });
    const cdp = await page.context().newCDPSession(page);
    const crest = page.getByRole("button", { name: "AURA kısayolları", exact: true });
    const crestWriter = page.getByRole("button", { name: "Yazı alanına git", exact: true });
    const arrow = page.getByRole("button", { name: "Yazı panelini aç", exact: true });
    const panel = page.locator("#aura-text-panel");
    const writer = panel.getByRole("textbox", { name: "AURA sohbet mesajı", exact: true });
    const draft = "https://example.invalid/proje?korunacak=son";
    async function setScale(scale) {
      await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: scale });
      await page.waitForFunction(value => Math.abs(visualViewport.scale - value) < .02, scale);
    }
    const geometry = locator => locator.evaluate(node => {
      const rect = node.getBoundingClientRect(), viewport = visualViewport;
      const inside = (a, b, start, span) => b - a > span
        ? (a + b) / 2 >= start && (a + b) / 2 <= start + span
        : a >= start - 1 && b <= start + span + 1;
      return {
        focused: document.activeElement === node, visible: inside(rect.left, rect.right, viewport.offsetLeft, viewport.width)
          && inside(rect.top, rect.bottom, viewport.offsetTop, viewport.height),
        rect: rect.toJSON(), viewport: [viewport.offsetLeft, viewport.offsetTop, viewport.width, viewport.height],
      };
    });
    async function confirmRestoration(target) {
      await panel.waitFor({ state: "hidden" });
      const result = await geometry(target);
      assert.equal(result.focused, true, "must find the original visible trigger, not document body");
      assert.equal(result.visible, true, "real zoomed focus is clipped: " + JSON.stringify(result));
    }

    assert.equal(await panel.isVisible(), false);
    await crest.tap();
    await crestWriter.tap();
    await writer.fill(draft);
    await writer.evaluate(node => node.setSelectionRange(8, 24));
    await setScale(2.35);
    await writer.evaluate(node => node.scrollIntoView({ block: "start", inline: "start", behavior: "instant" }));
    assert.equal((await geometry(crest)).visible, false);
    await page.keyboard.press("Escape");
    await confirmRestoration(crest);
    await page.keyboard.press("Enter");
    await crestWriter.waitFor();
    await crestWriter.focus();
    await page.keyboard.press("Enter");
    assert.equal(await writer.inputValue(), draft);
    assert.deepEqual(await writer.evaluate(node => [node.selectionStart, node.selectionEnd]), [8, 24]);
    await setScale(1);
    await page.keyboard.press("Escape");
    await confirmRestoration(crest);

    await arrow.tap();
    await setScale(2.35);
    const innerClose = panel.getByRole("button", { name: "Yazıyı gizle", exact: true });
    await innerClose.evaluate(node => node.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" }));
    await innerClose.focus();
    await page.keyboard.press("Enter");
    await confirmRestoration(arrow);
    await page.keyboard.press("Enter");
    assert.equal(await writer.inputValue(), draft);
    await setScale(1);

    // If the original crest disappears when a tool route opens, use the surviving arrow.
    await page.keyboard.press("Escape");
    await crest.tap();
    await crestWriter.tap();
    await page.getByRole("button", { name: "Ayarlar ve araçlar", exact: true }).tap();
    await page.getByRole("button", { name: "Yetenek merkezi", exact: true }).tap();
    assert.equal(await crest.count(), 0);
    await writer.focus();
    await page.keyboard.press("Escape");
    await confirmRestoration(arrow);
    await page.keyboard.press("Enter");
    assert.equal(await writer.inputValue(), draft);
    assert.deepEqual(violations, []);
    console.log(`PASS ${width}×${height}: visible crest/arrow after close at 2.35×, draft and selection kept, fallback when crest disappears`);
  } finally { await browser.close(); }
}
