// Run against localhost npm run preview; use browser tooling from a test workspace.
import assert from "node:assert/strict";
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Use a loopback production preview.");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const browser = await chromium.launch({
  executablePath: process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath(), args: runtime?.args, headless: true,
});
const size = process.argv[2] === "320" ? { width: 320, height: 568 } : { width: 1280, height: 800 };
try {
  const page = await browser.newPage({ viewport: size, hasTouch: true });
  const externalRequests = [], fontLoads = [], errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.protocol.startsWith("http") && url.origin !== origin.origin) externalRequests.push(url.hostname);
  });
  page.on("response", response => {
    if (response.status() === 200 && response.request().resourceType() === "font") fontLoads.push(response.url());
  });
  await page.route("**/*", route => new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort());
  await page.route("**/api/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/health") return route.fulfill({ json: { status: "healthy", components: {} } });
    return route.fulfill({ status: path.endsWith("/contract") ? 200 : 503, json: { contract_version: 1 } });
  });
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => { throw Error("Unexpected audio capture"); };
  });
  await page.goto(origin.href, { waitUntil: "load" });
  await page.locator('[data-presence="idle"]').waitFor();
  assert.deepEqual(externalRequests, [], "production startup should not contact external font services");
  const writer = page.getByRole("button", { name: "Yazı panelini aç", exact: true });
  const writerRect = await writer.boundingBox();
  assert.ok(writerRect.y >= 0 && writerRect.y + writerRect.height <= size.height);
  const crest = page.getByRole("button", { name: "AURA kısayolları" });
  await crest.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Amblem durumlarını göster" }).tap();
  const heading = page.getByRole("heading", { name: "Amblem durumları" });
  await heading.waitFor();
  const tests = await page.evaluate(async () => {
    const sample = "iİı ğĞüÜşŞöÖçÇ";
    const nodes = [];
    for (const [family, weights] of [["DM Sans", [400, 500, 600, 700]], ["Space Grotesk", [500, 600, 700]]]) {
      for (const weight of weights) {
        const node = document.createElement("span");
        node.id = "font-probe-" + family.toLowerCase().replace(" ", "-") + "-" + weight;
        node.setAttribute("aria-hidden", "true");
        node.style.cssText = "position:absolute;left:0;top:0;pointer-events:none;opacity:0.01;font-size:16px";
        node.style.fontFamily = '"' + family + '", sans-serif';
        node.style.fontWeight = String(weight);
        node.textContent = sample;
        document.body.append(node);
        const faces = await document.fonts.load(weight + ' 16px "' + family + '"', sample);
        nodes.push({ id: node.id, family, ready: faces.length >= 2 && faces.every(face => face.status === "loaded") });
      }
    }
    await document.fonts.ready;
    return nodes;
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  const { root } = await cdp.send("DOM.getDocument");
  for (const probe of [...tests, { id: null, family: "Space Grotesk", ready: true }]) {
    assert.equal(probe.ready, true, probe.id);
    const selector = probe.id ? "#" + probe.id : ".crest-guide h2";
    const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector });
    const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
    // CDP reports the internal masters of the pinned variable files, not their CSS family aliases.
    const expectedInternalFamily = probe.family === "DM Sans" ? "DM Sans 9pt" : "Space Grotesk Light";
    assert.ok(fonts.length > 0 && fonts.every(font => font.isCustomFont && font.familyName === expectedInternalFamily),
      "missing or fallback glyphs for " + selector + ": " + JSON.stringify(fonts));
    if (probe.id) assert.equal(fonts.reduce((sum, font) => sum + font.glyphCount, 0), 14);
  }
  assert.equal(new Set(fontLoads.filter(url => url.includes(".woff2"))).size, 4);
  assert.ok(fontLoads.every(url => new URL(url).origin === origin.origin));
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  assert.equal(await crest.evaluate(el => document.activeElement === el), true);
  assert.equal(await page.locator("#aura-text-panel").isVisible(), false);
  assert.deepEqual(externalRequests, []);
  assert.deepEqual(errors, []);
  console.log(`PASS ${size.width}×${size.height}: no external request; 7 weight probes with Turkish glyphs, actual crest heading, focus and reflow verified`);
} finally { await browser.close(); }
