import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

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
const evidence = process.env.AURA_EVIDENCE_DIR;
if (evidence) await mkdir(evidence, { recursive: true });

try {
  for (const [width, height] of [[1280, 800], [390, 760]]) {
    const touch = width === 390;
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch });
    const violations = [];
    try {
      const exercise = touch ? ["touch", "keyboard"] : ["mouse", "keyboard"];
      page.setDefaultTimeout(9000);
      if (touch) await page.emulateMedia({ reducedMotion: "reduce", forcedColors: "active", colorScheme: "dark" });
      await page.addInitScript(() => {
        for (const name of ["getUserMedia", "getDisplayMedia"]) {
          navigator.mediaDevices[name] = () => { throw Error("Unexpected native device request"); };
        }
      });
      page.on("pageerror", error => violations.push(error.message));
      await page.route("**/*", route => {
        const { method, url } = { method: route.request().method(), url: new URL(route.request().url()) };
        if (url.origin !== origin.origin) { violations.push(url.origin); return route.abort(); }
        if (!url.pathname.startsWith("/api/")) return route.continue();
        if (method !== "GET") { violations.push(method + " " + url.pathname); return route.abort(); }
        if (url.pathname === "/api/health") return route.fulfill({ json: { status: "healthy", components: {} } });
        if (url.pathname.endsWith("/contract")) return route.fulfill({ json: { contract_version: 1 } });
        return route.fulfill({ status: 503, json: {} });
      });
      await page.goto(origin.href, { waitUntil: "domcontentloaded" });
      const cdp = await page.context().newCDPSession(page);
      const button = name => page.getByRole("button", { name, exact: true });
      const crest = button("AURA kısayolları");
      const crestWriter = button("Yazı alanına git");
      const latch = page.locator(".astral-composer-toggle");
      const panel = page.locator("#aura-text-panel");
      const editor = panel.getByRole("textbox", { name: "AURA sohbet mesajı", exact: true });
      const draft = "https://example.invalid/proje?not=korunsun";
      const activate = async (control, method) => {
        if (method === "touch") return control.tap();
        if (method === "mouse") return control.click();
        await control.focus();
        await page.keyboard.press("Enter");
      };
      const pointerTarget = control => control.evaluate(node => {
        const box = node.getBoundingClientRect();
        const viewport = visualViewport;
        const x = box.left + box.width / 2, y = box.top + box.height / 2;
        const horizontal = x > viewport.offsetLeft && x < viewport.offsetLeft + viewport.width;
        const vertical = y > viewport.offsetTop && y < viewport.offsetTop + viewport.height;
        if (!horizontal || !vertical || !node.contains(document.elementFromPoint(x, y))) return null;
        return true;
      });
      assert.equal(await panel.isVisible(), false);
      for (const method of exercise) {
        await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
        await activate(crest, method);
        await activate(crestWriter, method);
        await editor.waitFor();
        await editor.fill(draft);
        await editor.evaluate(node => node.setSelectionRange(8, 24));
        if (method === "keyboard") {
          await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 2.35 });
          await page.waitForFunction(() => Math.abs(visualViewport.scale - 2.35) < .02);
        }
        await latch.evaluate(node => node.scrollIntoView({ block: "center", inline: "center", behavior: "instant" }));
        assert.ok(await pointerTarget(latch), "the latch is visible before closing");
        await activate(latch, method);
        await panel.waitFor({ state: "hidden" });
        assert.equal(await latch.getAttribute("aria-expanded"), "false");
        assert.equal(await (stock ? crest : latch).evaluate(node => document.activeElement === node), true);
        if (evidence) await page.screenshot({ path: join(evidence, `latch-${stock ? "stock" : "fixed"}-${width}-${method}.png`) });
        if (stock) {
          await page.keyboard.press("Enter");
          assert.equal(await panel.isVisible(), false);
          await crestWriter.waitFor();
          await page.keyboard.press("Escape");
          console.log(`STOCK ${width} ${method}: focus moved to crest; Enter opened shortcuts instead of writer`);
          continue;
        }
        assert.ok(await pointerTarget(latch), "persistent collapsed latch stays within the zoomed viewport");
        await page.keyboard.press("Enter");
        await editor.waitFor();
        assert.equal(await editor.inputValue(), draft);
        assert.deepEqual(await editor.evaluate(node => [node.selectionStart, node.selectionEnd]), [8, 24]);
        await page.keyboard.press("Escape");
        await panel.waitFor({ state: "hidden" });
        assert.equal(await latch.evaluate(node => document.activeElement === node), true, "writer reopened from latch returns to latch on Escape");
      }

      if (!stock) {
        // Escape from a writer opened at the crest still goes back to that crest.
        await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
        await activate(crest, "keyboard");
        await activate(crestWriter, "keyboard");
        await page.keyboard.press("Escape");
        await panel.waitFor({ state: "hidden" });
        assert.equal(await crest.evaluate(node => document.activeElement === node), true);
        assert.deepEqual(violations, []);
        console.log(`PASS ${width}: ${exercise.join("/")} latch and 2.35× keyboard keeps visible focus, opens with Enter, preserves draft/selection; crest Escape unchanged`);
      }
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
