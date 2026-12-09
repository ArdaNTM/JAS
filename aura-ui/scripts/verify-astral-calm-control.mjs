import assert from "node:assert/strict";
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const executablePath = process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath();

for (const [width, height, touch] of [[568, 320, false], [390, 760, true]]) {
  const restricted = new Set(["--disable-web-security", "--disable-site-isolation-trials", "--allow-running-insecure-content", "--single-process"]);
  const browser = await chromium.launch({ executablePath, args: runtime?.args.filter(arg => !restricted.has(arg.split("=")[0])) });
  try {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch:touch });
    const violations = [];
    const forcedColors = touch ? "none" : "active";
    const unpinnedDescription = motion => forcedColors === "active"
      ? "Uygulanan hareket: Sabit. Sistem renklerinde halka sabit çizilir. Görünüm seçimi: " + motion + "."
      : "Uygulanan hareket: " + motion + ".";
    await page.emulateMedia({ reducedMotion:"no-preference", forcedColors });
    page.on("pageerror", error => violations.push(error.message));
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => { throw Error("Unexpected native device request"); };
      const set = Storage.prototype.setItem;
      window.calmWrites = [];
      Storage.prototype.setItem = function(key, value) {
        if (/astral|crest|motion|calm/i.test(key)) window.calmWrites.push(key);
        return set.call(this, key, value);
      };
    });
    await page.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin.origin) { violations.push(url.origin); return route.abort(); }
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (url.pathname === "/api/health") return route.fulfill({ json:{ status:"healthy", components:{} } });
      if (url.pathname.endsWith("/contract")) return route.fulfill({ json:{ contract_version:1 } });
      if (request.method() !== "GET") violations.push(request.method() + " " + url.pathname);
      return route.fulfill({ status:503, json:{} });
    });
    await page.goto(origin.href, { waitUntil:"domcontentloaded" });
    const crest = page.getByRole("button", { name:"AURA kısayolları", exact:true });
    const core = page.locator(".astral-core").filter({ has:crest });
    const panel = page.getByRole("region", { name:"Amblem görünümü", exact:true });
    const controlName = "Amblemi ve halkaları sabitle";
    const override = page.getByRole("button", { name:controlName, exact:true });
    const detail = async () => {
      const id = await override.getAttribute("aria-describedby");
      return page.locator('[id="' + id + '"]').innerText();
    };
    const mode = expected => page.locator('.astral-core[data-crest-motion="' + expected + '"]').waitFor();
    const getButton = name => page.getByRole("button", { name, exact:true });
    const focused = locator => locator.evaluate(node => document.activeElement === node);
    async function key(locator, key = "Enter") {
      await locator.focus();
      await page.keyboard.press(key);
    }
    const act = locator => touch ? locator.tap() : key(locator);
    await mode("flow");
    await act(crest);
    assert.equal(await override.count(), 1);
    assert.equal(await override.getAttribute("aria-pressed"), "false");
    assert.equal(await detail(), unpinnedDescription("Akış"));
    await act(override);
    await mode("still");
    assert.equal(await override.getAttribute("aria-pressed"), "true");
    assert.match(await detail(), /Bu sekmede hareket sabitlendi.*Akış/);

    await act(getButton("Amblem görünümünü değiştir"));
    await act(getButton("Hareket"));
    const focus = panel.getByRole("radio", { name:"Odak", exact:true });
    await focus.check();
    await panel.getByText("Bu sekmenin hareket ayarı", { exact:true }).click();
    const actualOverride = panel.getByRole("button", { name:controlName, exact:true });
    assert.equal(await actualOverride.getAttribute("aria-pressed"), "true", "shortcut and editor reflect the same override");
    assert.equal(await override.count(), 1, "opening a subsection does not introduce another tabbable override");
    assert.match(await detail(), /Uygulanan hareket: Sabit.*Görünüm seçimi: Akış/);
    await key(actualOverride);
    await mode("flow");
    assert.equal(await focused(actualOverride), true, "unfixing leaves focus on the same button");
    assert.equal(await focus.isChecked(), true, "the unsaved draft remains visually selected");
    assert.equal(await detail(), unpinnedDescription("Akış"));

    await page.emulateMedia({ reducedMotion:"reduce", forcedColors });
    await mode("still");
    assert.match(await detail(), /^Uygulanan hareket: Sabit\. Sistem ayarı hareketi azaltıyor/);
    assert.equal(await actualOverride.getAttribute("aria-pressed"), "false", "OS override is not the independent tab setting");
    await key(actualOverride);
    assert.equal(await focused(actualOverride), true);
    assert.match(await detail(), /Sistem ayarı hareketi azaltıyor.*Bu sekmede hareket sabitlendi/);
    await key(actualOverride);
    assert.equal(await focused(actualOverride), true);
    assert.equal(await core.getAttribute("data-crest-motion"), "still", "tab switch cannot override system reduced motion");
    assert.equal(await actualOverride.getAttribute("aria-pressed"), "false");
    assert.equal(await focus.isChecked(), true);
    await page.keyboard.press("Tab");
    assert.equal(await focused(panel.getByRole("button", { name:"Varsayılanı seç", exact:true })), true,
      "next keyboard step moves forward, not back to the summary or page");

    await page.emulateMedia({ reducedMotion:"no-preference", forcedColors });
    await mode("flow");
    await act(panel.getByRole("button", { name:"Görünümü uygula", exact:true }));
    await mode("focus");
    assert.equal(await panel.isVisible(), false);
    assert.equal(await detail(), unpinnedDescription("Odak"));
    await act(override);
    await mode("still");
    assert.match(await detail(), /Bu sekmede hareket sabitlendi.*Odak/);
    assert.equal(await page.locator("#aura-text-panel").isVisible(), false);
    assert.deepEqual(await page.evaluate(() => window.calmWrites), []);
    await page.reload({ waitUntil:"domcontentloaded" });
    await mode("flow");
    assert.equal(await override.isVisible(), false, "refresh resets both settings without cluttering the quiet home");
    assert.deepEqual(violations, []);
    console.log(`PASS ${width}×${height}: synchronized switch, stable keyboard focus, OS precedence, pending/applied motion separation, no capture or persistence`);
  } finally { await browser.close(); }
}
