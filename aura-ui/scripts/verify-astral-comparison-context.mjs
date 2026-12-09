import assert from "node:assert/strict";
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const executablePath = process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath();

for (const [width, height, touch] of [[1280, 800, false], [390, 760, true]]) {
  const browser = await chromium.launch({ executablePath, args:runtime?.args });
  try {
    const page = await browser.newPage({ viewport:{ width,height }, hasTouch:touch });
    const violations = [];
    await page.emulateMedia({ reducedMotion:"reduce", forcedColors:touch ? "active" : "none" });
    page.on("pageerror", error => violations.push(error.message));
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => { throw Error("Unexpected native device request"); };
      const remember = Storage.prototype.setItem;
      window.crestCompareWrites = [];
      Storage.prototype.setItem = function(key, value) {
        if (/astral|crest|appearance/i.test(key)) window.crestCompareWrites.push(key);
        return remember.call(this, key, value);
      };
    });
    await page.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin.origin) { violations.push(url.origin); return route.abort(); }
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (url.pathname === "/api/health") return route.fulfill({ json:{ status:"healthy",components:{} } });
      if (url.pathname.endsWith("/contract")) return route.fulfill({ json:{ contract_version:1 } });
      if (request.method() !== "GET") violations.push(request.method() + " " + url.pathname);
      return route.fulfill({ status:503,json:{} });
    });
    await page.goto(origin.href, { waitUntil:"domcontentloaded" });
    const button = name => page.getByRole("button", { name,exact:true });
    const crest = button("AURA kısayolları");
    const mounted = page.locator(".astral-core").filter({ has:crest });
    const panel = page.getByRole("region", { name:"Amblem görünümü",exact:true });
    const compare = panel.getByRole("region", { name:"Biçimleri karşılaştır",exact:true });
    const sample = compare.getByRole("combobox", { name:"Örnek durum",exact:true });
    const compact = compare.getByRole("button", { name:"Küçük önizleme",exact:true });
    const applied = compare.getByRole("figure", { name:"Kullanılan",exact:true });
    const preview = compare.getByRole("figure", { name:"Önizleme",exact:true });
    const writer = page.locator("#aura-text-panel");
    const key = async locator => { await locator.focus(); await page.keyboard.press("Enter"); };
    const activate = locator => touch ? locator.tap() : key(locator);
    await mounted.locator(".crest-status-primary").getByText("Hazır", { exact:true }).waitFor();

    await activate(button("Yazı panelini aç"));
    const draftNote = writer.getByRole("textbox", { name:"AURA sohbet mesajı",exact:true });
    await draftNote.fill("https://example.invalid/sahne");
    await activate(writer.getByRole("button", { name:"Yazıyı gizle",exact:true }));
    await activate(crest);
    await activate(button("Amblem görünümünü değiştir"));
    await activate(button("Biçim"));
    const instruction = compare.getByText(/^Kullanılan amblemi seçiminle karşılaştır/);
    await instruction.waitFor();
    assert.doesNotMatch(await instruction.innerText(), /solda|sağda/i);
    assert.deepEqual([await sample.inputValue(),await compact.getAttribute("aria-pressed")], ["idle","false"]);
    const option = compare.getByRole("radio", { name:"Ufuk",exact:true });
    await option.check();
    await sample.selectOption("speaking");
    await activate(compact);
    const assertSelection = async (mode, material) => {
      assert.equal(await sample.inputValue(), mode);
      assert.equal(await compact.getAttribute("aria-pressed"), "true");
      assert.equal(await option.isChecked(), true);
      assert.equal(await preview.getAttribute("data-appearance"), material);
      for (const card of [applied,preview]) {
        assert.equal(await card.getAttribute("data-presence"), mode);
        const emblemWidth = await card.locator(".sovereign-emblem").evaluate(node => node.getBoundingClientRect().width);
        assert.ok(emblemWidth >= 51 && emblemWidth <= 53, "both visible symbols retain the actual compact size");
      }
      assert.equal(await mounted.getAttribute("data-presence"), "idle", "example never replaces an actual status");
      assert.equal(await mounted.getAttribute("data-appearance"), "astral", "the staged surface never changes quiet home");
    };
    await assertSelection("speaking","astral");
    await activate(button("Yüzey"));
    await panel.getByRole("radio", { name:"Gece",exact:true }).check();
    await activate(button("Biçim"));
    await assertSelection("speaking","oled");

    // Change the test state once more before another independent tab.
    await sample.selectOption("awaiting_approval");
    await activate(button("Hareket"));
    await panel.getByRole("radio", { name:"Odak",exact:true }).check();
    await activate(button("Biçim"));
    await assertSelection("awaiting_approval","oled");

    if (touch) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:1.55});
      await page.waitForFunction(() => {
        const a = document.querySelector("[data-review=applied]")?.getBoundingClientRect();
        const b = document.querySelector("[data-review=draft]")?.getBoundingClientRect();
        return visualViewport.scale > 1.5 && b?.top > a?.top + 8;
      });
      await assertSelection("awaiting_approval","oled");
      assert.ok(Math.abs((await applied.boundingBox()).x - (await preview.boundingBox()).x) < 2,
        "the same named cards are correctly stacked in the narrow visual viewport");
      await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:1});
    }
    await compact.focus();
    await page.keyboard.press("Escape");
    assert.equal(await panel.isVisible(), false);
    await activate(button("Amblem görünümünü değiştir"));
    await activate(button("Biçim"));
    assert.deepEqual([await sample.inputValue(),await compact.getAttribute("aria-pressed")], ["idle","false"],
      "abandoning the workshop clears the example instead of persisting it");
    assert.equal(await preview.getAttribute("data-appearance"), "astral", "unapplied surface discarded");
    assert.equal(await option.isChecked(), false, "unapplied shape discarded");
    await compact.focus();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    assert.equal(await writer.isVisible(), false);
    await activate(button("Yazı panelini aç"));
    assert.equal(await draftNote.inputValue(), "https://example.invalid/sahne");
    assert.deepEqual(await page.evaluate(() => window.crestCompareWrites), []);
    assert.deepEqual(violations, []);
    console.log(`PASS ${width}×${height}: retained sample/52px across real Surface and Motion tabs, quiet home unaffected, reset on dismiss`);
  } finally { await browser.close(); }
}
