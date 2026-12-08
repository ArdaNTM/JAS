import assert from "node:assert/strict";
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const executablePath = process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath();

function luminance(color) {
  const values = color.match(/\d+(?:\.\d+)?/gu)?.slice(0, 3).map(Number);
  assert.equal(values?.length, 3, "the computed status colors must be explicit RGB");
  const linear = values.map(value => {
    const channel = value / 255;
    return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
  });
  return linear[0] * .2126 + linear[1] * .7152 + linear[2] * .0722;
}
function contrast(a, b) {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (light + .05) / (dark + .05);
}
const center = box => ({ x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 });
const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

for (const [width, height, touch] of [[1280, 800, false], [320, 460, true], [390, 760, true], [568, 320, true]]) {
  const browser = await chromium.launch({ executablePath, args: runtime?.args });
  try {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch });
    const violations = [];
    let offline = false, finishReply, accepted = 0;
    await page.emulateMedia({ reducedMotion: "no-preference" });
    page.on("pageerror", error => violations.push(error.message));
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => { throw Error("Unexpected native device request"); };
      window.dialPaints = 0;
      const clearRect = CanvasRenderingContext2D.prototype.clearRect;
      CanvasRenderingContext2D.prototype.clearRect = function (...args) {
        if (this.canvas.matches(".astral-core > canvas")) window.dialPaints++;
        return clearRect.apply(this, args);
      };
    });
    await page.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin.origin) { violations.push(url.origin); return route.abort(); }
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (url.pathname === "/api/health") return route.fulfill(offline ? { status: 503, json: {} } : {
        json: { status: "healthy", components: {} },
      });
      if (url.pathname.endsWith("/contract")) return route.fulfill({ json: { contract_version: 1 } });
      if (url.pathname === "/api/assistant/respond/stream" && request.method() === "POST") {
        accepted++;
        return new Promise(resolve => {
          finishReply = () => resolve(route.fulfill({
            contentType: "application/x-ndjson", body: '{"delta":"Yerel deneme tamamlandı."}\n{"done":true}\n',
          }));
        });
      }
      if (request.method() !== "GET") violations.push(request.method() + " " + url.pathname);
      return route.fulfill({ status: 503, json: {} });
    });
    await page.goto(origin.href, { waitUntil: "domcontentloaded" });
    const crest = page.locator(".astral-core");
    const symbol = page.getByRole("button", { name: "AURA kısayolları", exact: true });
    const panel = page.locator("#aura-text-panel");
    const label = crest.locator(".crest-label");
    const liveMark = label.locator("[data-signal-mark]");
    const primary = label.locator(".crest-status-primary");
    const contrastDial = crest.locator(".astral-contrast-dial");
    const contrastMark = contrastDial.locator(".astral-contrast-signal");
    const openWriter = page.getByRole("button", { name: "Yazı panelini aç", exact: true });
    const click = locator => touch ? locator.tap() : locator.click();
    async function bounds() {
      return crest.evaluate(node => {
        const rect = selector => node.querySelector(selector)?.getBoundingClientRect().toJSON();
        return {
          dial: rect("canvas"), face: rect(".crest-toggle > .sovereign-emblem"),
          hit: rect(".crest-toggle"), status: rect(".crest-label"), touch: rect(".crest-touch-caption"),
          rootHeight: document.documentElement.scrollHeight,
        };
      });
    }
    function checkGeometry(layout) {
      const { dial, face, hit, status, touch: caption } = layout;
      const d = center(dial), f = center(face);
      assert.ok(Math.abs(d.x - f.x) < 1 && Math.abs(d.y - f.y) < 1, JSON.stringify({ d, f }));
      assert.ok(face.width / dial.width <= .70, "compact artwork must not swallow the instrument");
      assert.ok(face.width >= 78 && hit.width >= 44 && hit.height >= 44);
      assert.equal(overlap(face, status), false, "status must not sit behind the artwork");
      assert.ok(status.left >= 0 && status.right <= width && status.top >= 0 && status.bottom <= height);
      if (touch) {
        assert.ok(caption.width > 0 && caption.top >= face.bottom - 1);
        assert.ok(caption.left >= hit.left - 1 && caption.right <= hit.right + 1 && caption.bottom <= hit.bottom + 1,
          "touch caption stays in the same actual button");
        assert.equal(overlap(caption, status), false);
      }
      if (width === 568) assert.ok(status.left > dial.right && Math.abs(center(status).y - d.y) < 1);
      else assert.ok(status.top > face.bottom);
    }
    async function measureLabel(text, mark) {
      assert.equal(await primary.innerText(), text);
      assert.equal(await liveMark.getAttribute("data-signal-mark"), mark);
      assert.equal(await label.getAttribute("role"), "status");
      assert.equal(await label.getAttribute("aria-atomic"), "true");
      assert.equal(await crest.locator("canvas").getAttribute("aria-hidden"), "true");
      const colors = await primary.evaluate(el => ({
        ink: getComputedStyle(el).color,
        size: Number.parseFloat(getComputedStyle(el).fontSize),
        surface: getComputedStyle(el.closest(".crest-label")).backgroundColor,
      }));
      assert.ok(colors.size >= 13);
      assert.ok(contrast(colors.ink, colors.surface) >= 7, JSON.stringify(colors));
      return colors.ink;
    }
    await page.locator('.astral-core[data-presence="idle"]').waitFor();
    await page.locator('.astral-core[data-crest-canvas-ready="true"]').waitFor();
    assert.equal(await panel.isVisible(), false);
    assert.equal(await contrastDial.isVisible(), false, "normal rendering stays on the original artwork");
    checkGeometry(await bounds());
    const idleInk = await measureLabel("Hazır", "rest");
    const arrow = await openWriter.boundingBox();
    assert.ok(arrow.y >= 0 && arrow.y + arrow.height <= height, "primary writing arrow is fully reachable on arrival");
    const track = crest.locator(".crest-toggle .crest-track");
    assert.equal(await track.evaluate(el => getComputedStyle(el).animationName), "none");
    if (touch) {
      await click(symbol.locator(".crest-touch-caption"));
    } else {
      await symbol.hover();
      checkGeometry(await bounds());
      await symbol.focus();
      await page.keyboard.press("Enter");
    }
    const links = crest.getByRole("group", { name: "AURA kısayolları", exact: true });
    await links.waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await links.isVisible(), false);
    assert.equal(await symbol.evaluate(el => document.activeElement === el), true);

    if (width === 390 || width === 568) {
      // Hold an explicit, mocked local reply to inspect the genuine processing UI.
      await click(page.getByRole("button", { name: "Ayarlar ve araçlar", exact: true }));
      await click(page.getByRole("button", { name: "Sesli sohbet", exact: true }));
      const settings = page.getByRole("dialog");
      const speech = settings.getByRole("button", { name: "Yanıt sesi", exact: true });
      if (await speech.getAttribute("aria-pressed") === "true") await click(speech);
      assert.equal(await speech.getAttribute("aria-pressed"), "false");
      await click(settings.getByRole("button", { name: "Kapat", exact: true }));
      await click(openWriter);
      await panel.getByRole("textbox", { name: "AURA sohbet mesajı", exact: true }).fill("Bu yerel deneme.");
      await click(panel.getByRole("button", { name: "Sohbeti gönder", exact: true }));
      await page.locator('.astral-core[data-presence="processing"]').waitFor();
      const close = panel.getByRole("button", { name: "Yazıyı gizle", exact: true });
      await close.focus();
      await page.keyboard.press("Enter");
      assert.equal(await panel.isVisible(), false);
      await crest.locator("canvas").scrollIntoViewIfNeeded();
      checkGeometry(await bounds());
      assert.notEqual(await measureLabel("İşliyor", "work"), idleInk);
      assert.equal(await track.evaluate(el => getComputedStyle(el).animationName), "crest-travel");
      const before = await page.evaluate(() => window.dialPaints);
      await page.waitForFunction(count => window.dialPaints >= count + 2, before);
      const forcedInks = new Set();
      for (const scheme of ["light", "dark"]) {
        await page.emulateMedia({ reducedMotion: "no-preference", forcedColors: "active", colorScheme: scheme });
        await contrastDial.waitFor();
        checkGeometry(await bounds());
        const ink = await measureLabel("İşliyor", "work");
        forcedInks.add(ink);
        assert.equal(await contrastDial.getAttribute("aria-hidden"), "true");
        assert.equal(await contrastMark.getAttribute("data-contrast-signal"), "processing");
        assert.equal(await crest.locator("canvas").evaluate(el => getComputedStyle(el).visibility), "hidden");
        assert.equal(await crest.locator(".crest-toggle .crest-metallurgy").isVisible(), false);
        assert.equal(await crest.locator(".crest-toggle .crest-contrast-face").isVisible(), true);
        const stroke = await contrastMark.evaluate(el => getComputedStyle(el).stroke);
        assert.equal(stroke, ink, "mode geometry and its text use the same user system ink");
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const paused = await page.evaluate(() => window.dialPaints);
        await page.waitForTimeout(140);
        assert.equal(await page.evaluate(() => window.dialPaints), paused, "hidden canvas must not keep repainting in forced colors");
        if (process.env.AURA_CREST_SCREENSHOT_DIR) {
          await page.screenshot({path: process.env.AURA_CREST_SCREENSHOT_DIR + `/crest-${width}-${scheme}-processing.png`});
        }
      }
      assert.equal(forcedInks.size, 2, "light and dark forced-color system palettes are both exercised");
      await page.emulateMedia({ reducedMotion: "no-preference", forcedColors: "none", colorScheme: "dark" });
      await contrastDial.waitFor({ state: "hidden" });
      const resumedAt = await page.evaluate(() => window.dialPaints);
      await page.waitForFunction(count => window.dialPaints >= count + 2, resumedAt);
      assert.equal(await track.evaluate(el => getComputedStyle(el).animationName), "crest-travel");
      await page.emulateMedia({ reducedMotion: "reduce", forcedColors: "active", colorScheme: "light" });
      checkGeometry(await bounds());
      await measureLabel("İşliyor", "work");
      assert.equal(await track.evaluate(el => getComputedStyle(el).animationName), "none");
      assert.equal(accepted, 1);
      await finishReply();
    }
    offline = true;
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator('.astral-core[data-presence="offline"]').waitFor();
    checkGeometry(await bounds());
    await measureLabel("Çekirdek çevrimdışı", "offline");
    if (await contrastDial.isVisible()) assert.equal(await contrastMark.getAttribute("data-contrast-signal"), "offline");
    assert.equal(await track.evaluate(el => getComputedStyle(el).animationName), "none");
    assert.deepEqual(violations, []);
    console.log(`PASS ${width}×${height}: centered face, independent status lane, contrast, working shortcuts and real state layout`);
  } finally { await browser.close(); }
}
