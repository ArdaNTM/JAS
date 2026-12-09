import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const executablePath = process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath();
const disallowed = new Set(["--disable-web-security","--disable-site-isolation-trials","--allow-running-insecure-content","--single-process"]);
const browserArgs = runtime?.args.filter(arg => !disallowed.has(arg.split("=")[0]));
const evidence = process.env.AURA_EVIDENCE_DIR;

for (const [width,height,touch,forced,colorScheme] of [
  [1280,800,false,"active","dark"],[390,760,true,"active","light"],[568,320,false,"none","dark"],
]) {
  const browser = await chromium.launch({ executablePath,args:browserArgs });
  try {
    const page=await browser.newPage({ viewport:{ width,height },hasTouch:touch });
    await page.emulateMedia({ reducedMotion:"no-preference",forcedColors:forced,colorScheme });
    const violations=[];
    page.on("pageerror",error=>violations.push(error.message));
    await page.addInitScript(()=>{
      navigator.mediaDevices.getUserMedia=()=>{ throw Error("Unexpected native device request"); };
    });
    await page.route("**/*",route=>{
      const request=route.request(), url=new URL(request.url());
      if (url.origin!==origin.origin) { violations.push(url.origin); return route.abort(); }
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (url.pathname==="/api/health") return route.fulfill({ json:{ status:"healthy",components:{} } });
      if (url.pathname.endsWith("/contract")) return route.fulfill({ json:{ contract_version:1 } });
      if (request.method()!=="GET") violations.push(request.method()+" "+url.pathname);
      return route.fulfill({ status:503,json:{} });
    });
    await page.goto(origin.href,{ waitUntil:"domcontentloaded" });
    const button=name=>page.getByRole("button",{ name,exact:true });
    const activate=target=>touch?target.tap():target.click();
    const focusAndEnter=async target=>{ await target.focus(); await page.keyboard.press("Enter"); };
    const writer=page.locator("#aura-text-panel");
    const panel=page.getByRole("region",{ name:"Amblem görünümü",exact:true });
    const sample=page.getByRole("region",{ name:"Örnek amblem hareketi",exact:true });
    const apply=panel.getByRole("button",{ name:"Görünümü uygula",exact:true });
    const reset=panel.getByRole("button",{ name:"Varsayılanı seç",exact:true });
    const previous=sample.getByRole("button",{ name:"Önceki",exact:true });
    const next=sample.getByRole("button",{ name:"Sonraki",exact:true });
    const play=sample.getByRole("button",{ name:"Örneği oynat",exact:true });
    const stop=sample.getByRole("button",{ name:"Örneği durdur",exact:true });
    const frame=sample.locator(".crest-motion-demo-frame");
    const styles=target=>target.evaluate(node=>{
      const css=getComputedStyle(node);
      const luminance=value=>value.match(/[0-9.]+/g).slice(0,3).reduce((sum,channel,index)=>{
        const c=Number(channel)/255;
        return sum+(c<=.04045?c/12.92:((c+.055)/1.055)**2.4)*[.2126,.7152,.0722][index];
      },0);
      const shades=[luminance(css.color),luminance(css.backgroundColor)].sort((a,b)=>a-b);
      return { ink:css.color,background:css.backgroundColor,border:css.borderTopStyle,outline:css.outlineStyle,
        contrast:(shades[1]+.05)/(shades[0]+.05) };
    });
    const save=async name=>{
      if (!evidence) return;
      await mkdir(evidence,{ recursive:true });
      await page.screenshot({path:join(evidence,width+"-"+name+".png")});
    };

    await page.locator('.astral-core[data-presence="idle"]').waitFor();
    await activate(button("AURA kısayolları"));
    await activate(button("Amblem görünümünü değiştir"));
    assert.equal(await apply.getAttribute("aria-disabled"),"true");
    assert.equal(await reset.getAttribute("aria-disabled"),"true");
    const unchanged=await styles(apply);
    assert.equal(unchanged.border,"dashed","an unavailable action has a non-color cue");
    await focusAndEnter(apply);
    assert.equal(await panel.isVisible(),true);
    assert.equal(await apply.evaluate(node=>document.activeElement===node),true);
    assert.equal((await styles(apply)).outline,"solid","the unavailable action still has visible keyboard focus");
    await save("apply-unavailable");
    await panel.getByRole("radio",{ name:"Gece",exact:true }).check();
    const ready=await styles(apply);
    assert.equal(await apply.getAttribute("aria-disabled"),"false");
    assert.equal(ready.border,"solid");
    // Some system palettes intentionally use the same text/background for
    // both roles. The explicit line pattern still differentiates the action.
    assert.notDeepEqual(ready,unchanged);
    assert.ok(ready.contrast>=4.5,"the enabled action has readable text against its button paint: " + JSON.stringify(ready));
    await save("apply-ready");

    await activate(panel.getByRole("button",{ name:"Hareket",exact:true }));
    await frame.scrollIntoViewIfNeeded();
    assert.equal(await previous.getAttribute("aria-disabled"),"true");
    assert.equal((await styles(previous)).border,"dashed");
    assert.equal((await styles(next)).border,"solid");
    // Run the app's production rAF/timer handlers on an intact browser clock
    // but freeze the first frame while delivering genuinely trusted input.
    await page.clock.install();
    const now=await page.evaluate(()=>Date.now());
    await page.clock.pauseAt(new Date(now+250));
    await focusAndEnter(play);
    assert.equal(await stop.isVisible(),true);
    assert.equal(await frame.getAttribute("data-presence"),"idle");
    if (touch) {
      const bounds=await previous.boundingBox();
      await page.touchscreen.tap(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
    } else await focusAndEnter(previous);
    assert.equal(await stop.isVisible(),true,"an unavailable Back action must not stop animation");
    assert.equal(await frame.getAttribute("data-presence"),"idle");
    await page.clock.resume();
    await page.waitForFunction(()=>document.querySelector(".crest-motion-demo-frame")?.dataset.presence==="wake");
    await focusAndEnter(stop);
    assert.equal(await play.isVisible(),true,"the real stop control still works");
    assert.equal(await frame.getAttribute("data-presence"),"wake");
    assert.equal(await previous.getAttribute("aria-disabled"),"false","back becomes active at the next step");
    await focusAndEnter(previous);
    assert.equal(await frame.getAttribute("data-presence"),"idle");
    assert.equal(await coreAppearance(),"astral","choosing a sample does not apply the draft");
    assert.equal(await writer.isVisible(),false);
    assert.deepEqual(violations,[]);
    console.log(`PASS ${width}×${height} ${forced}: visually distinct available actions, keyboard focus, inert first-step boundary`);

    function coreAppearance() {
      return page.locator(".astral-core").getAttribute("data-appearance");
    }
  } finally { await browser.close(); }
}
