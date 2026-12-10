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
const profiles = [[1280, 800, "mouse"], [390, 760, "touch"], [568, 320, "keyboard"]];
const stock = process.argv.includes("--baseline-only");
try {
  for (const [width, height, input] of profiles) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: input === "touch" });
    const violations = [];
    try {
      page.setDefaultTimeout(9000);
      await page.emulateMedia({ reducedMotion: "reduce", forcedColors: width < 600 ? "active" : "none" });
      page.on("pageerror", error => violations.push(error.message));
      await page.addInitScript(() => {
        window.unexpectedCapture = 0;
        for (const name of ["getUserMedia", "getDisplayMedia"]) {
          navigator.mediaDevices[name] = () => { window.unexpectedCapture++; throw Error("Unexpected native device request"); };
        }
      });
      await page.route("**/*", route => {
        const request = route.request(), url = new URL(request.url());
        if (url.origin !== origin.origin) { violations.push(url.origin); return route.abort(); }
        if (!url.pathname.startsWith("/api/")) return route.continue();
        if (request.method() !== "GET") { violations.push(request.method() + " " + url.pathname); return route.abort(); }
        if (url.pathname === "/api/health") return route.fulfill({ json: { status:"healthy", components:{} } });
        if (url.pathname.endsWith("/contract")) return route.fulfill({ json: { contract_version:1 } });
        return route.fulfill({ status:503, json:{} });
      });
      await page.goto(origin.href, { waitUntil:"domcontentloaded" });
      const button = name => page.getByRole("button", { name, exact:true });
      const latch = page.locator(".astral-composer-toggle");
      const editor = page.getByRole("textbox", { name:"AURA sohbet mesajı",exact:true });
      const task = page.getByRole("textbox", { name:"AURA görev taslağı",exact:true });
      const panel = page.getByRole("region", { name:"AURA yazı paneli",exact:true });
      const crest = button("AURA kısayolları");
      const crestWriter = button("Yazı alanına git");
      const closeInside = button("Yazıyı gizle");
      const draft = "https://example.invalid/proje?not=kalsın";
      const activate = control => input === "mouse" ? control.click()
        : input === "touch" ? control.tap() : control.press("Enter");
      const focused = control => control.evaluate(node => document.activeElement === node);
      const selection = () => editor.evaluate(node => [node.selectionStart,node.selectionEnd]);
      const reenter = async () => {
        await activate(crest);
        assert.equal(await panel.isVisible(), true, "this must be re-entry, not a closed-to-open transition");
        await activate(crestWriter);
        assert.equal(await focused(editor), true);
        assert.equal(await crest.getAttribute("aria-expanded"), "false");
      };

      assert.equal(await panel.isVisible(), false);
      await activate(latch);
      await button("Görev / 3B").click();
      await task.fill("Yerel 3B görevini daha sonra tamamla");
      await button("Sohbet").click();
      await editor.fill(draft);
      await editor.evaluate(node => node.setSelectionRange(8, 24));
      await reenter();
      assert.equal(await editor.inputValue(), draft);
      assert.deepEqual(await selection(), [8, 24]);
      await activate(closeInside);
      await panel.waitFor({ state:"hidden" });
      assert.equal(await focused(stock ? latch : crest), true,
        "an interior dismissal must return to the stable control that most recently launched the writer");
      await page.keyboard.press("Enter");
      if (stock) {
        await panel.waitFor();
        assert.equal(await crest.getAttribute("aria-expanded"), "false");
      } else {
        await crestWriter.waitFor();
        assert.equal(await panel.isVisible(), false, "Enter after dismissal must reach emblem shortcuts rather than unexpectedly reopening chat");
        await activate(crestWriter);
      }
      assert.equal(await editor.inputValue(), draft);
      assert.deepEqual(await selection(), [8, 24]);

      await reenter();
      await activate(latch);
      await panel.waitFor({ state:"hidden" });
      assert.equal(await focused(latch), true, "using the bottom latch itself to close still keeps bottom-latch focus");
      await page.keyboard.press("Enter");
      await panel.waitFor();
      assert.equal(await editor.inputValue(), draft);
      assert.deepEqual(await selection(), [8, 24]);
      await button("Görev / 3B").click();
      assert.equal(await task.inputValue(), "Yerel 3B görevini daha sonra tamamla");
      await activate(closeInside);
      await panel.waitFor({ state:"hidden" });
      assert.equal(await focused(latch), true, "a genuinely new latch launch is not bound to the previous crest");
      assert.deepEqual(violations, []);
      assert.equal(await page.evaluate(() => window.unexpectedCapture), 0);
      console.log(`${stock?"STOCK":"PASS"} ${width}×${height} ${input}: interior close and the subsequent Enter return to ${stock?"the stale bottom latch":"the most recent crest"}; drafts retained; no device/write.`);
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
