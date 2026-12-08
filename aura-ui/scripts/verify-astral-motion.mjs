import assert from "node:assert/strict";

const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") {
  throw new Error("Run the motion verification against a local production preview on 127.0.0.1.");
}
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE
  ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
// A fresh process per viewport avoids retiring a mobile page behind another
// context in packaged Chromium's single-process mode.
const profiles = [[1280,800,false],[390,760,true]];
for (const [width,height,touch] of profiles.filter(([width]) => !process.argv[2] || width === Number(process.argv[2]))) {
  const browser = await chromium.launch({
    executablePath: process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath(),
    args:runtime?.args,
    headless:true,
  });
  try {
    const page = await browser.newPage({viewport:{width,height},hasTouch:touch});
    await page.emulateMedia({reducedMotion:"no-preference"});
    const errors = [], external = [], mutations = [];
    await page.route("**/*",route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin.origin) { external.push(url.origin); return route.abort(); }
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (url.pathname.endsWith("/health")) return route.fulfill({json:{status:"healthy",components:{}}});
      if (url.pathname.endsWith("/contract")) return route.fulfill({json:{contract_version:1}});
      if (/\/api\/assistant\/respond/.test(url.pathname)) {
        mutations.push(url.pathname);
        return new Promise(resolve => page.once("close",resolve));
      }
      if (route.request().method() !== "GET") mutations.push(url.pathname);
      return route.fulfill({status:503,json:{}});
    });
    page.on("pageerror",error => errors.push(error.message));
    await page.addInitScript(() => {
      window.mediaRequests = 0;
      navigator.mediaDevices.getUserMedia = () => { window.mediaRequests++; throw Error("unexpected capture"); };
      window.livePaints = 0;
      window.demoPaints = 0;
      window.demoStates = [];
      const clear = CanvasRenderingContext2D.prototype.clearRect;
      CanvasRenderingContext2D.prototype.clearRect = function(...args) {
        if (this.canvas.matches(".astral-core > canvas")) window.livePaints++;
        if (this.canvas.matches(".crest-motion-demo-frame > canvas")) {
          window.demoPaints++;
          const mode = this.canvas.parentElement.dataset.presence;
          if (!window.demoStates.includes(mode)) window.demoStates.push(mode);
        }
        return clear.apply(this,args);
      };
    });
    await page.goto(origin.href,{waitUntil:"domcontentloaded"});
    const core = page.locator(".astral-core");
    const crest = page.getByRole("button",{name:"AURA kısayolları",exact:true});
    const control = page.getByRole("button",{name:"Amblem görünümünü değiştir",exact:true});
    const workshop = page.getByRole("region",{name:"Amblem görünümü",exact:true});
    const motion = workshop.getByRole("button",{name:"Hareket",exact:true});
    const apply = workshop.getByRole("button",{name:"Görünümü uygula",exact:true});
    const demo = workshop.getByRole("region",{name:"Örnek amblem hareketi",exact:true});
    const play = demo.getByRole("button",{name:"Örneği oynat",exact:true});
    const stop = demo.getByRole("button",{name:"Örneği durdur",exact:true});
    const next = demo.getByRole("button",{name:"Sonraki",exact:true});
    const previous = demo.getByRole("button",{name:"Önceki",exact:true});
    const frame = demo.locator(".crest-motion-demo-frame");
    const choose = name => workshop.getByRole("radio",{name,exact:true});
    const act = locator => touch ? locator.tap() : locator.click();
    async function openMotion() {
      if (await crest.getAttribute("aria-expanded") === "false") await act(crest);
      await act(control);
      await act(motion);
      await demo.waitFor();
    }

    assert.equal(await core.getAttribute("data-crest-motion"),"flow");
    await openMotion();
    assert.equal(await choose("Akış").isChecked(),true);
    assert.equal(await choose("Odak").isChecked(),false);
    assert.equal(await frame.getAttribute("data-presence"),"idle");
    const initial = await page.evaluate(()=>window.demoPaints);
    await page.waitForTimeout(150);
    assert.equal(await page.evaluate(()=>window.demoPaints),initial,"nothing plays on panel arrival");
    await act(next);
    assert.equal(await frame.getAttribute("data-presence"),"wake");
    assert.equal(await core.getAttribute("data-presence"),"idle");
    await act(previous);
    assert.equal(await frame.getAttribute("data-presence"),"idle");
    await choose("Odak").check();
    await act(play);
    await stop.waitFor();
    await page.waitForFunction(()=>document.querySelector(".crest-motion-demo-frame").dataset.presence==="wake");
    assert.equal(await core.getAttribute("data-presence"),"idle","demo never changes live state");
    await act(stop);
    assert.equal(await play.evaluate(el=>document.activeElement===el),true);
    const stopped = await page.evaluate(()=>window.demoPaints);
    const stoppedMode = await frame.getAttribute("data-presence");
    await page.waitForTimeout(240);
    assert.equal(await frame.getAttribute("data-presence"),stoppedMode);
    assert.equal(await page.evaluate(()=>window.demoPaints),stopped + 0);

    await act(play);
    await demo.getByText("Örnek bitti.",{exact:true}).waitFor();
    assert.equal(await frame.getAttribute("data-presence"),"speaking");
    assert.ok((await page.evaluate(()=>window.demoStates)).includes("processing"));
    assert.deepEqual(mutations,[]);
    assert.equal(await page.evaluate(()=>window.mediaRequests),0);
    assert.equal(await core.getAttribute("data-crest-motion"),"flow","preview did not write the live profile");
    if (process.env.AURA_CREST_SCREENSHOT_DIR && width === 390) {
      await page.screenshot({path:process.env.AURA_CREST_SCREENSHOT_DIR + "/crest-motion-390.png",animations:"disabled"});
    }

    // A scroll-away cancels the demo instead of advancing unconsciously and unexpectedly restarting on return.
    await act(play);
    await stop.waitFor();
    await page.evaluate(() => {
      const room = document.createElement("div");
      room.id = "offscreen-crest-demo-test";
      room.style.height = "160vh";
      room.setAttribute("aria-hidden","true");
      document.body.append(room);
      window.scrollTo(0,document.documentElement.scrollHeight);
    });
    await play.waitFor({state:"attached"});
    const suspended = await page.evaluate(()=>window.demoPaints);
    await page.waitForTimeout(280);
    assert.equal(await page.evaluate(()=>window.demoPaints),suspended);
    await page.locator("#offscreen-crest-demo-test").evaluate(el=>el.remove());
    await frame.scrollIntoViewIfNeeded();
    assert.equal(await stop.count(),0,"returning to the sample never resumes it automatically");

    // System reduction must stop a demonstration already in progress, not merely hide a control.
    await act(play);
    await stop.waitFor();
    await page.emulateMedia({reducedMotion:"reduce"});
    await play.waitFor();
    assert.equal(await play.getAttribute("aria-disabled"),"true");
    assert.equal(await core.getAttribute("data-crest-motion"),"still");
    await act(next);
    assert.equal(await frame.getAttribute("data-presence"),"wake");
    await act(apply);
    assert.equal(await core.getAttribute("data-crest-motion"),"still");
    await page.emulateMedia({reducedMotion:"no-preference"});
    await page.waitForFunction(()=>document.querySelector(".astral-core").dataset.crestMotion==="focus");
    await page.keyboard.press("Escape");

    // A real UI request into the fake loopback Core enters work mode. Flow and focus use
    // the same real state source, and the marker remains tangible after motion stops.
    await act(page.locator(".astral-composer-toggle"));
    const text = page.locator("#aura-text-panel");
    await text.getByRole("textbox",{name:"AURA sohbet mesajı"}).fill("Günaydın AURA");
    await act(text.getByRole("button",{name:"Sohbeti gönder"}));
    await page.waitForFunction(()=>["processing","responding"].includes(document.querySelector(".astral-core").dataset.presence));
    await crest.scrollIntoViewIfNeeded();
    const visibleWork = () => {
      const deviceCrest = document.querySelector(".astral-core");
      return deviceCrest?.dataset.crestVisible === "true"
        && ["processing","responding"].includes(deviceCrest.dataset.presence);
    };
    await page.waitForFunction(visibleWork);
    const track = crest.locator(".crest-track");
    assert.equal(await track.evaluate(el=>getComputedStyle(el).animationName),"crest-focus-settle");
    assert.equal(await track.evaluate(el=>getComputedStyle(el).animationIterationCount),"1");
    await page.waitForTimeout(850);
    const settled = await page.evaluate(()=>window.livePaints);
    await page.waitForTimeout(280);
    const focusPaints = await page.evaluate(()=>window.livePaints)-settled;
    assert.equal(await page.evaluate(visibleWork),true,"the quiet dial remained visible and working");
    assert.equal(focusPaints,0,"settled focus does not continuously paint");
    assert.equal(await core.locator(".crest-label svg").getAttribute("data-signal-mark"),"work");

    await openMotion();
    await choose("Akış").check();
    await act(apply);
    await page.keyboard.press("Escape");
    await crest.scrollIntoViewIfNeeded();
    assert.equal(await track.evaluate(el=>getComputedStyle(el).animationName),"crest-travel");
    await page.waitForFunction(visibleWork);
    const flowing = await page.evaluate(()=>window.livePaints);
    // Prove recurring work paints without making full CPU availability a requirement.
    await page.waitForFunction(previous=>window.livePaints>=previous+3,flowing,{timeout:2000});
    assert.equal(await page.evaluate(visibleWork),true);
    const flowPaints = await page.evaluate(()=>window.livePaints)-flowing;
    await openMotion();
    await choose("Sabit").check();
    await act(apply);
    assert.equal(await core.getAttribute("data-crest-motion"),"still");
    assert.equal(await track.evaluate(el=>getComputedStyle(el).animationName),"none");
    assert.equal(await core.locator(".crest-label svg").getAttribute("data-signal-mark"),"work");
    await page.reload({waitUntil:"domcontentloaded"});
    assert.equal(await core.getAttribute("data-crest-motion"),"flow");
    assert.equal(await page.evaluate(()=>window.mediaRequests),0);
    assert.deepEqual(external,[]);
    assert.equal(mutations.length,1,"only the explicit synthetic chat message used the Core");
    assert.deepEqual(errors,[]);
    console.log(`PASS motion ${width}×${height}: live settled ${focusPaints} paints over 280ms, flow resumed with ${flowPaints}`);
  } finally { await browser.close(); }
}
