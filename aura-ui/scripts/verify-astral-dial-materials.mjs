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

for (const [width,height,touch] of [[1280,800,false],[390,760,true]]) {
  const browser = await chromium.launch({ executablePath,args:browserArgs });
  try {
    const page=await browser.newPage({ viewport:{ width,height },hasTouch:touch,deviceScaleFactor:touch?2:1 });
    await page.emulateMedia({ reducedMotion:"reduce",forcedColors:"none" });
    const violations=[];
    page.on("pageerror",error=>violations.push(error.message));
    await page.addInitScript(()=>{
      navigator.mediaDevices.getUserMedia=()=>{ throw Error("Unexpected native device request"); };
      const clear=CanvasRenderingContext2D.prototype.clearRect;
      window.dialMaterialPaints=0;
      CanvasRenderingContext2D.prototype.clearRect=function(...args) {
        if (this.canvas.matches(".astral-core > canvas")) window.dialMaterialPaints++;
        return clear.apply(this,args);
      };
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
    const core=page.locator('.astral-core[data-presence="idle"]');
    const crest=button("AURA kısayolları");
    const writer=page.locator("#aura-text-panel");
    const workshop=page.getByRole("region",{ name:"Amblem görünümü",exact:true });
    const live=core.locator(":scope > canvas");
    const sample=workshop.locator(".crest-motion-demo-frame");
    const sampleCanvas=sample.locator(":scope > canvas");
    const apply=workshop.getByRole("button",{ name:"Görünümü uygula",exact:true });
    const palette=canvas=>canvas.evaluate(node=>{
      const native=node.getContext("2d");
      const width=node.width, y=width>>1;
      const paint=x=>[...native.getImageData(Math.floor(width*x),y,1,1).data];
      return { center:paint(.5),mid:paint(.27) };
    });
    const warm=channels=>channels[0]>channels[2]+8 && channels[3]>100;
    const similar=(one,two)=>one.every((channel,index)=>Math.abs(channel-two[index])<=4);
    async function openSurface() {
      if ((await crest.getAttribute("aria-expanded"))==="false") await activate(crest);
      await activate(button("Amblem görünümünü değiştir"));
      await workshop.waitFor();
    }
    const save=async name=>{
      if (!evidence) return;
      await mkdir(evidence,{ recursive:true });
      await page.screenshot({path:join(evidence,width+"-"+name+".png")});
    };
    await page.locator('.astral-core[data-crest-canvas-ready="true"]').waitFor();
    const original=await palette(live);
    assert.ok(original.center[2]>original.center[0]+30);
    assert.equal(await core.getAttribute("data-appearance"),"astral");
    await save("astral");
    await openSurface();
    await workshop.getByRole("radio",{ name:"Gece",exact:true }).check();
    await activate(workshop.getByRole("button",{ name:"Hareket",exact:true }));
    await sample.scrollIntoViewIfNeeded();
    await sample.and(page.locator('[data-demo-canvas-ready="true"]')).waitFor();
    const study=await palette(sampleCanvas);
    assert.equal(warm(study.center),true);
    assert.equal(warm(study.mid),true);
    assert.ok(similar((await palette(live)).center,original.center),"draft palette does not change the live dial");
    assert.equal(await core.getAttribute("data-appearance"),"astral");
    await save("night-study-draft");
    await activate(apply);
    await page.keyboard.press("Escape");
    // This same-shape, idle apply needs to redraw exactly the applied
    // material, despite no mode change to do that work for it.
    await page.waitForFunction(()=>{
      const node=document.querySelector(".astral-core > canvas");
      const c=node.getContext("2d").getImageData(node.width>>1,node.height>>1,1,1).data;
      return c[0]>c[2]+8;
    });
    const night=await palette(live);
    assert.ok(similar(night.center,study.center),"real use and workshop match at both display scales");
    assert.equal(warm(night.mid),true);
    assert.equal(await core.getAttribute("data-appearance"),"oled");
    assert.equal(await core.locator(".crest-status-primary").innerText(),"Hazır");
    await save("night-live");
    const paints=()=>page.evaluate(()=>window.dialMaterialPaints);
    const settled=await paints();
    await page.waitForTimeout(140);
    assert.equal(await paints(),settled,"material changes cannot create an idle paint loop");

    await openSurface();
    await workshop.getByRole("radio",{ name:"Net",exact:true }).check();
    await activate(apply);
    await page.keyboard.press("Escape");
    await page.waitForFunction(()=>{
      const node=document.querySelector(".astral-core > canvas");
      const c=node.getContext("2d").getImageData(node.width>>1,node.height>>1,1,1).data;
      return c[2]>c[0]+20;
    });
    const clear=await palette(live);
    assert.equal(await core.getAttribute("data-appearance"),"clear");
    assert.notDeepEqual(clear.center,original.center,"the new finish also updates the real quiet dial");
    const mark=core.locator(".crest-label svg");
    assert.equal(await mark.getAttribute("data-signal-mark"),"rest");
    await save("clear-live");
    await page.emulateMedia({ reducedMotion:"reduce",forcedColors:"active",colorScheme:"light" });
    const vector=core.locator(":scope > .astral-contrast-dial");
    await vector.waitFor();
    assert.equal(await vector.evaluate(el=>getComputedStyle(el).stroke),"rgb(0, 0, 0)");
    assert.equal(await vector.locator("[data-contrast-signal]").getAttribute("data-contrast-signal"),"idle");
    assert.equal(await live.evaluate(el=>getComputedStyle(el).visibility),"hidden");
    const stopped=await paints();
    await page.waitForTimeout(100);
    assert.equal(await paints(),stopped);
    assert.equal(await writer.isVisible(),false);
    assert.deepEqual(violations,[]);
    console.log(`PASS ${width}×${height}: live and staged warm material match; quiet contrast profile, static forced palette, no device requests`);
  } finally { await browser.close(); }
}
