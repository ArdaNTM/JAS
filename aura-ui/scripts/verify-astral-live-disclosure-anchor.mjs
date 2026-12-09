import assert from "node:assert/strict";
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const executablePath = process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath();

for (const [width, height, touch] of [[1440,1100,false], [390,1040,true]]) {
  const browser = await chromium.launch({ executablePath,args:runtime?.args });
  try {
    const page = await browser.newPage({ viewport:{ width,height },hasTouch:touch });
    await page.emulateMedia({ reducedMotion:"reduce", forcedColors:touch ? "active" : "none" });
    const violations = [], writes = [];
    let offline = false, finishReply;
    page.on("pageerror", error => violations.push(error.message));
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => { throw Error("Unexpected native device request"); };
    });
    await page.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin.origin) { violations.push(url.origin); return route.abort(); }
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (url.pathname === "/api/health") {
        return route.fulfill({ status:offline ? 503 : 200, json:{ status:"healthy",components:{} } });
      }
      if (url.pathname.endsWith("/contract")) return route.fulfill({ json:{ contract_version:1 } });
      if (request.method() !== "GET") writes.push(request.method() + " " + url.pathname);
      if (url.pathname === "/api/assistant/respond/stream" && request.method()==="POST") {
        return new Promise(resolve => {
          finishReply = () => resolve(route.fulfill({
            contentType:"application/x-ndjson", body:'{"delta":"Yerel deneme tamamlandı."}\n{"done":true}\n',
          }));
        });
      }
      return route.fulfill({ status:503,json:{} });
    });
    await page.goto(origin.href, { waitUntil:"domcontentloaded" });
    const core = page.locator(".astral-core");
    const writer = page.locator("#aura-text-panel");
    const detail = core.locator(".crest-status-detail");
    const button = name => page.getByRole("button", { name,exact:true });
    const key = async locator => { await locator.focus(); await page.keyboard.press("Enter"); };
    const activate = locator => touch ? locator.tap() : key(locator);
    await page.locator('.astral-core[data-presence="idle"]').waitFor();

    // A pending typed reply keeps the live state constant across genuine
    // asynchronous health polling; neither network fixture creates sound.
    if (await button("Ayarlar ve araçlar").isVisible()) {
      await activate(button("Ayarlar ve araçlar"));
      await activate(button("Sesli sohbet"));
      const settings = page.getByRole("dialog");
      const speech = settings.getByRole("button", { name:"Yanıt sesi",exact:true });
      if (await speech.getAttribute("aria-pressed") === "true") await activate(speech);
      assert.equal(await speech.getAttribute("aria-pressed"), "false");
      await activate(settings.getByRole("button", { name:"Kapat",exact:true }));
    }
    await activate(button("Yazı panelini aç"));
    await activate(writer.getByRole("button", { name:"Görev / 3B",exact:true }));
    const savedDraft = writer.getByRole("textbox", { name:"AURA görev taslağı",exact:true });
    await savedDraft.fill("https://example.invalid/sonraki");
    await activate(writer.getByRole("button", { name:"Sohbet",exact:true }));
    await writer.getByRole("textbox", { name:"AURA sohbet mesajı",exact:true }).fill("Yerel deneme yanıtı iste.");
    await activate(button("Sohbeti gönder"));
    await page.locator('.astral-core[data-presence="processing"]').waitFor();
    await activate(button("Yazıyı gizle"));
    await activate(button("AURA kısayolları"));
    const target = button("Yazı alanına git");
    await target.focus();
    const geometry = () => core.evaluate(node => {
      const panel = node.querySelector(".crest-links"), label = node.querySelector(".crest-label");
      const p = panel.getBoundingClientRect(), l = label.getBoundingClientRect();
      const detail = label.querySelector(".crest-status-detail");
      const d = detail?.getBoundingClientRect();
      const hit = d && document.elementFromPoint(d.left + d.width/2,d.top + d.height/2);
      return {
        gap:p.top-l.bottom, top:p.top, labelHeight:l.height, scroll:panel.scrollTop,
        viewport:[window.scrollX, window.scrollY, visualViewport.offsetLeft, visualViewport.offsetTop],
        exposed:!!d && d.width > 0 && d.height > 0 && d.bottom < p.top
          && getComputedStyle(detail).visibility === "visible" && !panel.contains(hit),
      };
    });
    const clearance = () => page.waitForFunction(() => {
      const core = document.querySelector(".astral-core");
      const label = core.querySelector(".crest-label").getBoundingClientRect();
      const panel = core.querySelector(".crest-links").getBoundingClientRect();
      return panel.top - label.bottom >= 8;
    }, null, { timeout:1600 });
    await clearance();
    const before = await geometry();
    offline = true;
    await detail.getByText("Çekirdek çevrimdışı", { exact:true }).waitFor({ timeout:7500 });
    await clearance();
    const disconnected = await geometry();
    assert.ok(disconnected.labelHeight > before.labelHeight);
    assert.ok(disconnected.top > before.top + 10);
    assert.equal(disconnected.exposed,true,"the actual label line is visible and outside the overlapping panel");
    assert.deepEqual(disconnected.viewport,before.viewport);
    assert.equal(disconnected.scroll,before.scroll);
    assert.equal(await target.evaluate(node => document.activeElement === node),true);
    assert.equal(await writer.isVisible(),false);

    offline = false;
    await detail.waitFor({ state:"detached",timeout:7500 });
    await page.waitForFunction(top => Math.abs(document.querySelector(".crest-links").getBoundingClientRect().top - top) < 1, before.top);
    assert.deepEqual((await geometry()).viewport,before.viewport);
    assert.equal(await target.evaluate(node => document.activeElement === node),true);
    await page.keyboard.press("Escape");
    assert.equal(await button("AURA kısayolları").evaluate(node => document.activeElement === node),true);
    await finishReply();
    await page.locator('.astral-core[data-presence="idle"]').waitFor();
    await activate(button("Yazı panelini aç"));
    await activate(writer.getByRole("button", { name:"Görev / 3B",exact:true }));
    assert.equal(await savedDraft.inputValue(),"https://example.invalid/sonraki");
    assert.deepEqual(writes,["POST /api/assistant/respond/stream"]);
    assert.deepEqual(violations,[]);
    console.log(`PASS ${width}×${height}: live offline/online label stays exposed without moving focus, viewport, or hidden draft`);
  } finally { await browser.close(); }
}
