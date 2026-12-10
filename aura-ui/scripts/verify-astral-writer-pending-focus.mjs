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
try {
  for (const [width, height] of [[1280, 800], [390, 600], [568, 320]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 600 });
    const violations = [];
    let release, replies = 0;
    try {
      page.setDefaultTimeout(12000);
      page.on("pageerror", error => violations.push(error.message));
      await page.addInitScript(() => {
        for (const name of ["getUserMedia", "getDisplayMedia"]) {
          navigator.mediaDevices[name] = () => { throw Error("Unexpected native device request"); };
        }
      });
      await page.emulateMedia({ reducedMotion: "reduce", forcedColors: width < 600 ? "active" : "none" });
      await page.route("**/*", route => {
        const request = route.request(), url = new URL(request.url());
        if (url.origin !== origin.origin) { violations.push(url.origin); return route.abort(); }
        if (!url.pathname.startsWith("/api/")) return route.continue();
        if (url.pathname === "/api/health") return route.fulfill({ json: { status:"healthy", components:{} } });
        if (url.pathname.endsWith("/contract")) return route.fulfill({ json: { contract_version:1 } });
        if (url.pathname === "/api/assistant/respond/stream" && request.method() === "POST") {
          replies++;
          return new Promise(resolve => {
            release = () => resolve(route.fulfill({
              contentType:"application/x-ndjson", body:'{"delta":"Kısa yerel yanıt."}\n{"done":true}\n',
            }));
          });
        }
        if (request.method() !== "GET") violations.push(request.method() + " " + url.pathname);
        return route.fulfill({ status:503, json:{} });
      });
      await page.goto(origin.href, { waitUntil:"domcontentloaded" });
      const button = name => page.getByRole("button", { name, exact:true });
      await button("Ayarlar ve araçlar").click();
      await button("Sesli sohbet").click();
      const output = button("Yanıt sesi");
      if (await output.getAttribute("aria-pressed") === "true") await output.click();
      await button("Kapat").click();
      const latch = page.locator(".astral-composer-toggle");
      const editor = page.getByRole("textbox", { name:"AURA sohbet mesajı",exact:true });
      const panel = page.getByRole("region", { name:"AURA yazı paneli",exact:true });
      const crest = button("AURA kısayolları");
      const crestWriter = button("Yazı alanına git");
      const projectLink = "https://example.invalid/proje?not=kalsın";
      assert.equal(await panel.isVisible(), false);
      await latch.click();
      await button("Görev / 3B").click();
      const task = page.getByRole("textbox", { name:"AURA görev taslağı",exact:true });
      await task.fill(projectLink);
      await task.evaluate(node => node.setSelectionRange(8, 24));
      await button("Sohbet").click();
      await editor.fill("İlk kısa yanıtı ver.");
      const admitted = page.waitForRequest(request => request.method() === "POST" && new URL(request.url()).pathname === "/api/assistant/respond/stream");
      await editor.press("Enter");
      await admitted;
      await page.waitForFunction(() => document.querySelector(".astral-core").dataset.presence === "processing");
      const active = await page.evaluate(() => [document.activeElement?.tagName, document.activeElement?.getAttribute("aria-label")]);
      assert.deepEqual(active, ["TEXTAREA","AURA sohbet mesajı"], "the live editor may not drop the keyboard to the document body on Enter");
      assert.equal(await editor.getAttribute("readonly"), "");
      assert.match(await editor.evaluate(node => (node.getAttribute("aria-describedby") ?? "").split(/\s+/)
        .map(id => document.getElementById(id)?.textContent).join(" ")), /İşlem sürüyor.*düzenleyemezsin/);
      assert.equal(await button("Sohbeti gönder").isDisabled(), true);
      await page.keyboard.type("Değişmemeli");
      await page.keyboard.press("Control+z");
      await page.keyboard.press("Enter");
      assert.equal(await editor.inputValue(), "");
      assert.equal(replies, 1);
      await page.keyboard.press("Escape");
      await panel.waitFor({ state:"hidden" });
      assert.equal(await latch.evaluate(node => document.activeElement === node), true, "Escape is usable during the pending reply");
      assert.equal(await page.getByRole("region", { name:"Sohbet yanıtı", exact:true }).isVisible(), false);
      // Reopen deliberately during the wait, while keeping the other draft.
      await crest.focus();
      await page.keyboard.press("Enter");
      await crestWriter.focus();
      await page.keyboard.press("Enter");
      assert.equal(await editor.evaluate(node => document.activeElement === node && node.readOnly), true);
      await button("Görev / 3B").click();
      assert.equal(await task.inputValue(), projectLink);
      assert.deepEqual(await task.evaluate(node=>[node.selectionStart,node.selectionEnd]), [8,24]);
      assert.equal(await task.getAttribute("readonly"), "");
      // Deliberately leave the writer before the late model completion.
      await crest.focus();
      await release();
      await page.waitForFunction(() => document.querySelector(".astral-core").dataset.presence === "idle");
      assert.equal(await crest.evaluate(node => document.activeElement === node), true, "reply completion must not steal focus back from the emblem");
      assert.equal(await task.getAttribute("readonly"), null);
      await task.focus();
      await page.keyboard.press("End");
      await page.keyboard.type("X");
      assert.equal(await task.inputValue(), projectLink + "X");
      await page.keyboard.press("Control+z");
      assert.equal(await task.inputValue(), projectLink);
      await page.keyboard.press("Escape");
      await panel.waitFor({ state:"hidden" });
      assert.equal(await crest.evaluate(node => document.activeElement === node), true);
      assert.equal(await page.getByRole("region", { name:"Sohbet yanıtı", exact:true }).isVisible(), false);
      assert.equal(replies, 1);
      assert.deepEqual(violations, []);
      console.log(`PASS ${width}×${height}: Enter retains focus while waiting; Escape hides, pending text cannot change, other draft preserved, no extra requests or devices`);
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
