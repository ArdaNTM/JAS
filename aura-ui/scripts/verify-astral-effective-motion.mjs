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
const stock = process.argv.includes("--baseline-only");

try {
  for (const [width, height] of [[1280, 800], [390, 760]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 500 });
    const violations = [];
    try {
      page.setDefaultTimeout(10000);
      await page.emulateMedia({ reducedMotion: "no-preference", forcedColors: "none" });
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
      const core = page.locator(".astral-core");
      const workshop = page.getByRole("region", { name: "Amblem görünümü", exact: true });
      const installed = workshop.locator(".crest-motion-current");
      const saved = name => workshop.getByRole("radio", { name, exact: true }).locator("..").locator(".crest-profile-applied");
      const toggle = button("Amblemi ve halkaları sabitle");
      const play = button("Örneği oynat");
      const manual = button("Sonraki");
      const demo = workshop.locator(".crest-motion-demo-frame");
      const key = async locator => { await locator.focus(); await page.keyboard.press("Enter"); };
      const mode = value => page.locator('.astral-core[data-crest-motion="' + value + '"]').waitFor();
      const shown = () => toggle.evaluate(node => document.getElementById(node.getAttribute("aria-describedby")).textContent.trim());
      const zoom = async value => {
        await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: value });
        await page.waitForFunction(scale => Math.abs(visualViewport.scale - scale) < .02, value);
      };

      await mode("flow");
      await key(crest);
      await key(button("Amblem görünümünü değiştir"));
      await key(button("Hareket"));
      const draft = workshop.getByRole("radio", { name: "Odak", exact: true });
      await draft.focus();
      await page.keyboard.press("Space");
      assert.equal(await draft.isChecked(), true);
      assert.equal(await saved("Akış").innerText(), "Etkin");
      await page.emulateMedia({ reducedMotion: "reduce", forcedColors: "none" });
      await mode("still");
      if (stock) {
        assert.equal(await saved("Akış").innerText(), "Etkin", "stock contradicts stopped native motion");
        assert.equal(await installed.count(), 0);
        await page.emulateMedia({ reducedMotion: "no-preference", forcedColors: "active" });
        await mode("flow");
        assert.equal(await core.locator(":scope > canvas").isHidden(), true);
        assert.equal(await saved("Akış").innerText(), "Etkin");
        console.log(`STOCK ${width}: Akış remains marked active under both native fixed-output conditions`);
        continue;
      }

      assert.equal(await installed.innerText(), "Gerçek amblem: Sabit. Sistem ayarı hareketi azaltıyor.");
      assert.equal(await saved("Akış").innerText(), "Seçim");
      assert.equal(await saved("Sabit").innerText(), "Etkin");
      assert.equal(await draft.isChecked(), true, "the native OS change cannot rewrite a staged radio choice");
      assert.equal(await draft.evaluate(node => document.activeElement === node), true, "motion media changes cannot steal focused draft input");
      assert.equal(await play.getAttribute("aria-disabled"), "true");
      await key(manual);
      assert.equal(await demo.getAttribute("data-presence"), "wake", "manually stepping still works");
      assert.equal(await core.getAttribute("data-presence"), "idle", "example state remains separate");
      await page.emulateMedia({ reducedMotion: "no-preference", forcedColors: "active" });
      await installed.getByText("Sistem renklerinde halka sabit çizilir.", { exact: false }).waitFor();
      assert.equal(await core.locator(":scope > canvas").isHidden(), true);
      assert.equal(await core.locator(":scope > .astral-contrast-dial").isVisible(), true);
      assert.equal(await saved("Akış").innerText(), "Seçim");
      assert.equal(await saved("Sabit").innerText(), "Etkin");
      await page.emulateMedia({ reducedMotion: "no-preference", forcedColors: "none" });

      await page.getByText("Gerçek amblem: Akış.", { exact: true }).waitFor();
      assert.equal(await installed.innerText(), "Gerçek amblem: Akış.");
      await zoom(2.35);
      const toggleDisclosure = workshop.getByText("Bu sekmenin hareket ayarı", { exact: true });
      await key(toggleDisclosure);
      await key(toggle);
      await mode("still");
      assert.equal(await shown(), "Uygulanan hareket: Sabit. Bu sekmede hareket sabitlendi. Görünüm seçimi: Akış.");
      assert.equal(await toggle.evaluate(node => document.activeElement === node), true);
      assert.equal(await draft.isChecked(), true);
      await key(toggle);
      await mode("flow");
      assert.equal(await toggle.evaluate(node => document.activeElement === node), true);
      assert.equal(await draft.isChecked(), true);
      await zoom(1);
      await page.keyboard.press("Escape");
      assert.equal(await button("Amblem görünümünü değiştir").evaluate(node => document.activeElement === node), true);
      assert.equal(await shown(), "Uygulanan hareket: Akış.");
      assert.equal(await page.locator("#aura-text-panel").isVisible(), false);
      assert.deepEqual(violations, []);
      console.log(`PASS ${width}: physical motion vs stored and staged choice, system colors/reduced, manual sample, stable zoomed focus and Escape`);
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
