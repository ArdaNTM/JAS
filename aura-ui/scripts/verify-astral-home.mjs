// Run against localhost npm run preview; supply Playwright/Chromium from a test workspace.
import assert from "node:assert/strict";
import { changeLamp, parseLampDesign } from "../src/components/lampDesign.ts";
import { serializeLampProject } from "../src/components/lampProject.ts";
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Use a loopback production preview.");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const browser = await chromium.launch({
  executablePath: process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath(), args: runtime?.args, headless: true,
});
const width = process.argv[2] === "320" ? 320 : 1280;
const height = width === 320 ? 568 : 800;
try {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: true });
  const errors = [], writes = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort());
  await page.route("**/api/**", route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    if (req.method() !== "GET") writes.push(req.method() + " " + path);
    if (path === "/api/health") return route.fulfill({ json: { status: "healthy", components: {} } });
    if (path.endsWith("/contract")) return route.fulfill({ json: { contract_version: 1 } });
    return route.fulfill({ status: 503, json: {} });
  });
  await page.addInitScript(() => {
    window.mediaRequests = 0;
    navigator.mediaDevices.getUserMedia = () => { window.mediaRequests++; throw Error("Unexpected capture"); };
  });
  await page.goto(origin.href, { waitUntil: "domcontentloaded" });
  const toggle = page.getByRole("button", { name: "Yazı panelini aç" });
  await page.locator('[data-presence="idle"]').waitFor();
  const bounds = await toggle.boundingBox();
  assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= height, "main write control should fit without scrolling");
  assert.ok(bounds.height >= 44 && bounds.x >= 0 && bounds.x + bounds.width <= width);
  const panel = page.locator("#aura-text-panel");
  const imports = panel.getByRole("region", { name: "Yerel 3B taslakları" });
  const lampTitle = "Düzenlenebilir masa lambası taslağı";
  const robotTitle = "Düzenlenebilir robot taslağı";
  assert.equal(await panel.isVisible(), false);
  assert.equal(await page.getByText(lampTitle, { exact: true }).isVisible(), false);
  assert.equal(await page.getByText(robotTitle, { exact: true }).isVisible(), false);
  if (process.env.AURA_HOME_SCREENSHOT) await page.screenshot({ path: process.env.AURA_HOME_SCREENSHOT, timeout: 8000 });
  await toggle.tap();
  assert.equal(await imports.isVisible(), false);
  const chat = panel.getByRole("textbox", { name: "AURA sohbet mesajı" });
  await chat.fill("https://example.invalid/aura");
  await panel.getByRole("button", { name: "Görev / 3B", exact: true }).tap();
  await imports.waitFor();
  assert.equal(await imports.getByText(robotTitle, { exact: true }).isVisible(), true);
  await imports.getByText(lampTitle, { exact: true }).tap();
  const lamp = changeLamp(null, parseLampDesign("Bir kırmızı masa lambası tasarla"));
  const syntheticLamp = {
    name: "sentetik-lamba.json", mimeType: "application/json", buffer: Buffer.from(serializeLampProject(lamp.current)),
  };
  const lampInput = imports.getByLabel("Yerel lamba taslağı dosyasını seç");
  await lampInput.setInputFiles(syntheticLamp);
  const apply = imports.getByRole("button", { name: "Bu lamba taslağını uygula" });
  await apply.waitFor();
  assert.equal(await page.locator(".astral-stage-projection").isVisible(), false);
  await panel.getByRole("button", { name: "Yazıyı gizle" }).tap();
  assert.equal(await imports.isVisible(), false);
  await toggle.tap();
  await apply.waitFor(); // A pending local import survives merely hiding/reopening the text panel.
  await apply.focus();
  await page.keyboard.press("Enter");
  await page.locator(".astral-stage-projection").waitFor();
  const workspace = page.getByRole("group", { name: "Çalışma alanı işlemleri" });
  assert.equal(await workspace.evaluate(el => document.activeElement === el), true, "local import restores focus to the opened workspace");
  await page.keyboard.press("Tab");
  assert.equal(await workspace.getByRole("button", { name: "Yazı alanına git" }).evaluate(el => document.activeElement === el), true);
  const activeLamp = page.locator(".astral-bottom > details").getByText(lampTitle, { exact: true });
  await activeLamp.waitFor();
  await panel.getByRole("button", { name: "Sohbet", exact: true }).tap();
  assert.equal(await chat.inputValue(), "https://example.invalid/aura");
  assert.equal(await activeLamp.isVisible(), true);
  await panel.getByRole("button", { name: "Yazıyı gizle" }).tap();
  const closeScene = workspace.getByRole("button", { name: "3B çalışma alanını kapat" });
  await closeScene.focus();
  await page.keyboard.press("Enter");
  await page.locator('[data-presence="idle"]').waitFor();
  assert.equal(await panel.isVisible(), false, "closing the scene must not open a hidden composer");
  assert.equal(await toggle.evaluate(el => document.activeElement === el), true);
  await page.keyboard.press("Enter");
  assert.equal(await chat.inputValue(), "https://example.invalid/aura");
  // If the writer was already open, closing the scene should return to that same draft.
  await panel.getByRole("button", { name: "Görev / 3B", exact: true }).tap();
  await imports.getByText(lampTitle, { exact: true }).tap();
  await lampInput.setInputFiles(syntheticLamp);
  await apply.tap();
  await workspace.waitFor();
  await panel.getByRole("button", { name: "Sohbet", exact: true }).tap();
  await closeScene.focus();
  await page.keyboard.press("Enter");
  await page.locator('[data-presence="idle"]').waitFor();
  assert.equal(await panel.isVisible(), true);
  assert.equal(await chat.evaluate(el => document.activeElement === el), true);
  assert.equal(await chat.inputValue(), "https://example.invalid/aura");
  assert.ok(!writes.some(req => /assistant\/respond|tasks\/plan|speech\/sessions/.test(req)));
  assert.equal(await page.evaluate(() => window.mediaRequests), 0);
  assert.deepEqual(errors, []);
  console.log(`PASS ${width}×${height}; bottom of initial write control: ${Math.round(bounds.y + bounds.height)}px`);
} finally { await browser.close(); }
