import assert from "node:assert/strict";

const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") {
  throw new Error("Run the production verification on an HTTP loopback preview.");
}
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE
  ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const browser = await chromium.launch({
  executablePath: process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath(),
  args: runtime?.args,
  headless: true,
});
const sizes = [[1280,800,false],[390,760,true],[320,460,true],[568,320,false]];
async function contrast(locator) {
  return locator.evaluate(element => {
    const css = getComputedStyle(element);
    const background = element.closest(".crest-preview") ?? element;
    const luminance = rgb => rgb.map(value => {
      const v = value / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    }).reduce((sum, value, index) => sum + [0.2126,0.7152,0.0722][index] * value,0);
    const colors = [css.color,getComputedStyle(background).backgroundColor]
      .map(value => luminance(value.match(/[0-9.]+/g).slice(0,3).map(Number))).sort((a,b) => a-b);
    return (colors[1] + .05) / (colors[0] + .05);
  });
}
const rimColor = emblem => emblem.locator('linearGradient[id$="-rim"] stop').first()
  .evaluate(node => getComputedStyle(node).stopColor);

try {
  for (const [width,height,touch] of sizes) {
    const page = await browser.newPage({viewport:{width,height},hasTouch:touch});
    let online = false;
    const unexpected = [], errors = [];
    await page.emulateMedia({reducedMotion:"reduce"});
    await page.route("**/*",route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin.origin) { unexpected.push(url.origin); return route.abort(); }
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (url.pathname.endsWith("/health")) return route.fulfill({status:online ? 200 : 503,json:{status:"healthy",components:{}}});
      if (url.pathname.endsWith("/contract")) return route.fulfill({json:{contract_version:1}});
      if (route.request().method() !== "GET") unexpected.push(url.pathname);
      return route.fulfill({status:503,json:{}});
    });
    page.on("pageerror",error => errors.push(error.message));
    await page.addInitScript(() => {
      window.mediaRequests = 0;
      navigator.mediaDevices.getUserMedia = () => { window.mediaRequests++; throw Error("unexpected capture"); };
      window.crestStorageWrites = [];
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key,value) {
        window.crestStorageWrites.push(key);
        return write.call(this,key,value);
      };
    });
    await page.goto(origin.href,{waitUntil:"domcontentloaded"});
    const crest = page.getByRole("button",{name:"AURA kısayolları",exact:true});
    const core = page.locator(".astral-core").filter({has:crest});
    const liveArt = crest.locator(".sovereign-emblem");
    const liveLabel = core.locator(".crest-label");
    const control = page.getByRole("button",{name:"Amblem görünümünü değiştir",exact:true});
    const workshop = page.getByRole("region",{name:"Amblem görünümü",exact:true});
    const back = workshop.getByRole("button",{name:"Kısayollara dön",exact:true});
    const apply = workshop.getByRole("button",{name:"Görünümü uygula",exact:true});
    const reset = workshop.getByRole("button",{name:"Varsayılanı seç",exact:true});
    const preview = workshop.locator(".crest-preview");
    const draftStudy = preview.locator('[data-surface-study="draft"]');
    const previewArt = draftStudy.locator(".sovereign-emblem");
    const choose = name => workshop.getByRole("radio",{name,exact:true});
    const textPanel = page.locator("#aura-text-panel");
    const act = locator => touch ? locator.tap() : locator.click();
    async function open() {
      if (await crest.getAttribute("aria-expanded") === "false") await act(crest);
      await act(control);
      await workshop.waitFor();
      assert.equal(await back.evaluate(el => document.activeElement === el),true);
    }
    async function assertReturned() {
      assert.equal(await workshop.isVisible(),false);
      assert.equal(await control.evaluate(el => document.activeElement === el),true);
      const parent = await control.locator("..").boundingBox(), button = await control.boundingBox();
      assert.ok(button.y + button.height <= parent.y + parent.height + 1,"returned control is within the disclosure");
      assert.ok(button.y >= parent.y - 1,"returned control is not clipped above the disclosure");
    }

    assert.equal(await core.getAttribute("data-appearance"),"astral");
    assert.equal(await workshop.isVisible(),false);
    assert.equal(await textPanel.isVisible(),false);
    assert.equal(await rimColor(liveArt),"rgb(224, 252, 255)");
    await open();
    assert.equal(await choose("Astral").isChecked(),true);
    assert.equal(await apply.getAttribute("aria-disabled"),"true");
    assert.equal(await reset.getAttribute("aria-disabled"),"true");
    assert.equal(await draftStudy.getAttribute("data-appearance"),"astral");
    if (touch) await choose("Gece").check();
    else {
      await choose("Astral").focus();
      await page.keyboard.press("ArrowRight");
    }
    assert.equal(await choose("Gece").isChecked(),true);
    assert.equal(await draftStudy.getAttribute("data-appearance"),"oled");
    assert.equal(await core.getAttribute("data-appearance"),"astral","preview is not apply");
    assert.equal(await rimColor(previewArt),"rgb(164, 140, 100)");
    const sample = preview.getByRole("combobox",{name:"Örnek durum",exact:true});
    assert.equal(await sample.getByRole("option").count(),12);
    assert.ok(await contrast(sample) >= 4.5);
    await page.keyboard.press("Escape");
    await assertReturned();
    await open();
    assert.equal(await choose("Astral").isChecked(),true,"Escape discards the uncommitted preview");
    await choose("Gece").check();
    await act(apply);
    await assertReturned();
    assert.equal(await core.getAttribute("data-appearance"),"oled");
    assert.equal(await rimColor(liveArt),"rgb(164, 140, 100)");
    assert.ok(await contrast(liveLabel) >= 4.5);
    assert.equal(await core.locator(".crest-appearance-notice").textContent(),"Amblem görünümü uygulandı: Gece");

    await open();
    await choose("Net").check();
    assert.equal(await rimColor(previewArt),"rgb(217, 250, 255)");
    assert.equal(await previewArt.locator(".crest-material-detail").first().evaluate(el=>getComputedStyle(el).display),"none");
    const idsUnique = await page.evaluate(() => {
      const ids = [...document.querySelectorAll(".sovereign-emblem [id]")].map(node=>node.id);
      return ids.length > 6 && ids.length === new Set(ids).size;
    });
    assert.equal(idsUnique,true,"preview gradients must never shadow the live SVG");
    if (process.env.AURA_CREST_SCREENSHOT_DIR && width === 390) {
      await workshop.scrollIntoViewIfNeeded();
      await page.screenshot({path:process.env.AURA_CREST_SCREENSHOT_DIR + "/crest-appearance-net-390.png",animations:"disabled"});
    }
    await act(apply);
    await assertReturned();
    assert.equal(await core.getAttribute("data-appearance"),"clear");
    assert.equal(await core.getAttribute("data-crest-rest"),"true");
    assert.equal(await liveArt.locator(".crest-sheen").evaluate(el=>getComputedStyle(el).animationName),"none");
    await page.emulateMedia({forcedColors:"active",reducedMotion:"reduce"});
    assert.ok(await contrast(liveLabel) >= 4.5);
    await page.emulateMedia({forcedColors:"none",reducedMotion:"reduce"});
    online = true;
    await page.waitForFunction(()=>document.querySelector(".astral-core").dataset.presence==="idle");
    assert.equal(await core.getAttribute("data-appearance"),"clear");
    assert.equal(await liveLabel.locator("svg").getAttribute("data-signal-mark"),"rest");
    await open();
    await act(reset);
    assert.equal(await choose("Astral").isChecked(),true);
    assert.equal(await core.getAttribute("data-appearance"),"clear","reset choice is also staged");
    await act(apply);
    assert.equal(await core.getAttribute("data-appearance"),"astral");
    await open();
    await choose("Gece").check();
    await act(apply);
    await page.keyboard.press("Escape");
    assert.equal(await textPanel.isVisible(),false);
    assert.equal(await page.evaluate(()=>window.mediaRequests),0);
    assert.deepEqual(await page.evaluate(()=>window.crestStorageWrites.filter(key=>/crest|appearance/i.test(key))),[]);
    await page.reload({waitUntil:"domcontentloaded"});
    assert.equal(await core.getAttribute("data-appearance"),"astral","refresh resets the local tab appearance");
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
    console.log(`PASS appearance ${width}×${height}${touch ? " touch" : " keyboard"}`);
  }
} finally { await browser.close(); }
