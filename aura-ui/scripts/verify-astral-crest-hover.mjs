import assert from "node:assert/strict";
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const executablePath = process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath();

function centersAcross(trigger, hint) {
  const hintAbove = hint.y + hint.height <= trigger.y;
  assert.ok(hintAbove || hint.y >= trigger.y + trigger.height, "hoverable help must not cover the trigger");
  const x = trigger.x + trigger.width / 2;
  const hX = hint.x + hint.width / 2;
  const from = hintAbove ? trigger.y : trigger.y + trigger.height;
  const to = hintAbove ? hint.y + hint.height : hint.y;
  return Array.from({ length: 5 }, (_, i) => {
    const fraction = (i + 1) / 6;
    return { x: x + fraction * (hX - x), y: from + fraction * (to - from) };
  });
}
function center(box) {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

for (const [width, height, pointer, enlarged] of [[568, 320, "mouse", false], [1280, 800, "pen", true]]) {
  const browser = await chromium.launch({ executablePath, args: runtime?.args });
  try {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: pointer === "pen" });
    const violations = [];
    await page.emulateMedia({ reducedMotion: "reduce", forcedColors: enlarged ? "active" : "none" });
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => { throw Error("Unexpected native device request"); };
      window.lastRealHover = null;
      document.addEventListener("pointermove", e => {
        if (e.isTrusted) window.lastRealHover = e.pointerType;
      });
    });
    page.on("pageerror", error => violations.push(error.message));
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
    const cdp = await page.context().newCDPSession(page);
    if (enlarged) await cdp.send("Page.setFontSizes", { fontSizes: { standard: 32, fixed: 32 } });
    const crest = page.getByRole("button", { name: "AURA kısayolları", exact: true });
    const hint = page.locator(".crest-activation-hint");
    const writer = page.locator("#aura-text-panel");
    const tooltipHit = point => page.evaluate(({ x, y }) =>
      !!document.elementFromPoint(x, y)?.closest(".crest-activation-hint"), point);
    const move = ({ x, y }) => pointer === "mouse" ? page.mouse.move(x, y)
      : cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", pointerType: pointer, x, y });
    const tapAt = async ({ x, y }) => {
      if (pointer === "mouse") return page.mouse.click(x, y);
      const common = { pointerType: pointer, x, y, button: "left", clickCount: 1 };
      await cdp.send("Input.dispatchMouseEvent", { ...common, type: "mousePressed" });
      await cdp.send("Input.dispatchMouseEvent", { ...common, type: "mouseReleased" });
    };
    async function readHintWithoutFocus() {
      const trigger = await crest.boundingBox();
      await move(center(trigger));
      await hint.waitFor();
      assert.equal(await page.evaluate(() => window.lastRealHover), pointer);
      assert.equal(await crest.evaluate(el => document.activeElement === el), false);
      assert.equal(await hint.getAttribute("data-hint-interactive"), "true");
      const bounds = await hint.boundingBox();
      const transit = centersAcross(trigger, bounds);
      assert.equal(await tooltipHit(transit[2]), false, "crossing space is not an invisible hit-target overlay");
      for (const point of transit) {
        await move(point);
        assert.equal(await hint.isVisible(), true);
      }
      // Reading must not depend on a timer expiring in the gap.
      await page.waitForTimeout(425);
      assert.equal(await hint.isVisible(), true);
      const destination = center(bounds);
      await move(destination);
      assert.equal(await tooltipHit(destination), true);
      assert.equal(await hint.isVisible(), true);
      return { trigger, destination, bounds };
    }
    assert.equal(await writer.isVisible(), false);
    assert.equal(await hint.isVisible(), false);
    const first = await readHintWithoutFocus();
    await tapAt(first.destination);
    assert.equal(await crest.getAttribute("aria-expanded"), "false", "reading help never opens the shortcut menu");
    assert.equal(await crest.evaluate(el => document.activeElement === el), false, "help is not a second focus target");
    assert.equal(await hint.isVisible(), true);
    await page.keyboard.press("Escape");
    assert.equal(await hint.isVisible(), false, "Escape dismisses pointer-only help");
    await move({ x: first.destination.x + 4, y: first.destination.y });
    assert.equal(await hint.isVisible(), false, "the same hover session cannot reopen it away from the button");

    await readHintWithoutFocus();
    await move({ x: width - 8, y: height - 8 });
    assert.equal(await hint.isVisible(), false, "leaving the precise region releases the tooltip");
    await move(center(await crest.boundingBox()));
    await hint.waitFor();
    await tapAt(center(await crest.boundingBox()));
    assert.equal(await crest.getAttribute("aria-expanded"), "true", "the genuine crest remains clickable");
    assert.equal(await hint.isVisible(), false);
    await page.keyboard.press("Escape");
    assert.equal(await crest.getAttribute("aria-expanded"), "false");
    assert.equal(await writer.isVisible(), false);
    if (width === 568) {
      // The writer is not bound to a viewport overlay; opening it creates a
      // genuinely scrollable layout where the crest can sit at the top edge.
      await move({ x: width - 8, y: height - 8 });
      const open = page.getByRole("button", { name: "Yazı panelini aç", exact: true });
      await open.focus();
      await page.keyboard.press("Enter");
      const editor = writer.getByRole("textbox", { name: "AURA sohbet mesajı", exact: true });
      await editor.fill("Gönderilmemiş bağlantı: https://example.invalid/proje");
      await crest.evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top - 9));
      const flowed = await readHintWithoutFocus();
      assert.ok(flowed.bounds.y >= flowed.trigger.y + flowed.trigger.height,
        "an actual viewport-edge placement must allow reading below the crest");
      // Resize the native browser viewport while the mouse is parked.
      // Blur the editor first so Chromium's own caret reveal does not pan
      // the crest away; the underlying unsent text must remain untouched.
      await editor.blur();
      await move(center(await crest.boundingBox()));
      const before = await hint.boundingBox();
      const lastPoint = center(await crest.boundingBox());
      const narrower = width - 28;
      await page.setViewportSize({ width: narrower, height });
      await page.waitForFunction(left => {
        const node = document.querySelector(".crest-activation-hint");
        const box = node?.getBoundingClientRect();
        const trigger = document.querySelector(".crest-toggle")?.getBoundingClientRect();
        return node?.dataset.hintInteractive === "true" && Math.abs(box.left - left) > 10 && trigger
          && Math.abs((box.left + box.right) / 2 - (trigger.left + trigger.right) / 2) < 1;
      }, before.x);
      const refreshed = await hint.boundingBox();
      assert.ok(refreshed.x >= 0 && refreshed.x + refreshed.width <= narrower);
      assert.equal(await page.evaluate(({ x, y }) =>
        !!document.elementFromPoint(x, y)?.closest(".crest-toggle"), lastPoint), true,
      "the parked pointer still belongs to the actual button");
      assert.equal(await editor.inputValue(), "Gönderilmemiş bağlantı: https://example.invalid/proje");
      assert.equal(await writer.isVisible(), true);
      await writer.getByRole("button", { name: "Yazıyı gizle", exact: true }).focus();
      await page.keyboard.press("Enter");
      assert.equal(await writer.isVisible(), false);
    }
    assert.deepEqual(violations, []);
    console.log(`PASS ${width}×${height} ${pointer}: bounded hover transfer, readable non-activating help, Escape/exit dismissal`);
  } finally { await browser.close(); }
}
