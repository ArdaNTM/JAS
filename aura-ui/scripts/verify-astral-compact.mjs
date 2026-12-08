// Run against localhost npm run preview; supply Playwright/Chromium from a test workspace.
import assert from "node:assert/strict";
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Use a loopback production preview.");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const browser = await chromium.launch({
  executablePath: process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath(), args: runtime?.args, headless: true,
});
const size = process.argv[2] === "568" ? { width: 568, height: 320 } : { width: 1280, height: 800 };
try {
  const page = await browser.newPage({ viewport: size, hasTouch: true });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort());
  await page.route("**/api/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/health") return route.fulfill({ json: { status: "healthy", components: {} } });
    return route.fulfill({ status: path.endsWith("/contract") ? 200 : 503, json: { contract_version: 1 } });
  });
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => { throw Error("Unexpected audio capture"); };
  });
  await page.goto(origin.href, { waitUntil: "domcontentloaded" });
  const crest = page.getByRole("button", { name: "AURA kısayolları" });
  const panel = page.locator(".crest-links");
  const close = panel.getByRole("button", { name: "Kısayolları kapat" });
  const guideButton = panel.getByRole("button", { name: "Amblem durumlarını göster" });
  const back = panel.getByRole("button", { name: "Kısayollara dön" });
  const checkHit = async control => assert.equal(await control.evaluate(el => {
    const r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  }), true);
  await crest.scrollIntoViewIfNeeded();
  const stablePage = await page.evaluate(() => window.scrollY);
  await crest.tap();
  const after = await panel.boundingBox();
  assert.ok(after.y >= 7 && after.y + after.height <= size.height - 7);
  for (const control of [panel.getByRole("button", { name: "Yazı alanına git" }), close, guideButton]) {
    await checkHit(control);
  }
  await close.tap();
  assert.equal(await panel.isVisible(), false);
  assert.equal(await crest.evaluate(el => el === document.activeElement), true);
  await crest.tap();
  await guideButton.tap();
  assert.equal(await back.evaluate(el => el === document.activeElement), true);
  assert.equal(await page.evaluate(() => window.scrollY), stablePage);
  await page.keyboard.press("End");
  await page.waitForFunction(() => {
    const menu = document.querySelector(".crest-links");
    return menu && menu.scrollHeight - menu.scrollTop - menu.clientHeight < 2;
  }, null, { timeout: 5000 });
  const last = panel.getByText("Hata", { exact: true });
  const lastBounds = await last.boundingBox(), guideBounds = await panel.boundingBox();
  assert.ok(lastBounds.y >= guideBounds.y && lastBounds.y + lastBounds.height <= guideBounds.y + guideBounds.height);
  assert.equal(await page.evaluate(() => window.scrollY), stablePage);
  await page.keyboard.press("Escape");
  assert.equal(await guideButton.evaluate(el => el === document.activeElement), true);
  await page.keyboard.press("Escape");
  assert.equal(await crest.evaluate(el => el === document.activeElement), true);
  assert.equal(await page.locator("#aura-text-panel").isVisible(), false);
  assert.deepEqual(errors, []);
  console.log(`PASS ${size.width}×${size.height}: menu y${Math.round(after.y)}–${Math.round(after.y + after.height)}; page scroll unchanged`);
} finally { await browser.close(); }
