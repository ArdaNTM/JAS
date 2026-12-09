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
    const page=await browser.newPage({ viewport:{ width,height },hasTouch:touch });
    await page.emulateMedia({ reducedMotion:"no-preference",forcedColors:"none" });
    const violations=[];
    let release, workRequests=0;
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
      if (url.pathname==="/api/assistant/respond/stream" && request.method()==="POST") {
        workRequests++;
        return new Promise(resolve=>{
          release=()=>resolve(route.fulfill({
            contentType:"application/x-ndjson", body:'{"delta":"Kısa yerel deneme tamamlandı."}\n{"done":true}\n',
          }));
        });
      }
      if (request.method()!=="GET") violations.push(request.method()+" "+url.pathname);
      return route.fulfill({ status:503,json:{} });
    });
    await page.goto(origin.href,{ waitUntil:"domcontentloaded" });
    const button=name=>page.getByRole("button",{ name,exact:true });
    const activate=locator=>touch?locator.tap():locator.click();
    const core=page.locator(".astral-core");
    const writer=page.locator("#aura-text-panel");
    const crest=button("AURA kısayolları");
    const liveSheen=crest.locator(".crest-sheen");
    const panel=page.getByRole("region",{ name:"Amblem görünümü",exact:true });
    const demo=page.getByRole("region",{ name:"Örnek amblem hareketi",exact:true });
    const play=demo.getByRole("button",{ name:"Örneği oynat",exact:true });
    const stop=demo.getByRole("button",{ name:"Örneği durdur",exact:true });
    const next=demo.getByRole("button",{ name:"Sonraki",exact:true });
    const sample=demo.locator(".crest-motion-demo-frame");
    const sampleSheen=sample.locator(".crest-sheen");
    const sheenInfo = locator=>locator.evaluate(node=>{
      const style=getComputedStyle(node);
      return { name:style.animationName,duration:style.animationDuration,iterations:style.animationIterationCount,opacity:Number(style.opacity) };
    });
    const save = async name=>{
      if (!evidence) return;
      await mkdir(evidence,{ recursive:true });
      await page.screenshot({path:join(evidence,width+"-"+name+".png")});
    };
    async function openMotion() {
      if ((await crest.getAttribute("aria-expanded"))==="false") await activate(crest);
      await activate(button("Amblem görünümünü değiştir"));
      await activate(panel.getByRole("button",{ name:"Hareket",exact:true }));
      await demo.waitFor();
    }
    await page.locator('.astral-core[data-presence="idle"]').waitFor();
    await openMotion();
    const focus=panel.getByRole("radio",{ name:"Odak",exact:true });
    await focus.check();

    // Manually holding the work step may not imply that anything is playing.
    for (let i=0;i<3;i++) await activate(next);
    assert.equal(await sample.getAttribute("data-presence"),"processing");
    assert.equal((await sheenInfo(sampleSheen)).name,"none");
    assert.equal((await sheenInfo(liveSheen)).name,"none");
    await sample.scrollIntoViewIfNeeded();
    await activate(play);
    await stop.waitFor();
    await page.waitForFunction(()=>{
      const sample=document.querySelector(".crest-motion-demo-frame");
      const sheen=sample?.querySelector(".crest-sheen");
      return sample?.dataset.presence==="processing" && sheen && Number(getComputedStyle(sheen).opacity)>.3;
    },null,{ timeout:6500 });
    const playing=await sheenInfo(sampleSheen);
    assert.equal(playing.name,"crest-material-entry");
    assert.equal(playing.duration,"0.64s");
    assert.equal(playing.iterations,"1");
    assert.equal(await core.getAttribute("data-presence"),"idle");
    assert.equal((await sheenInfo(liveSheen)).name,"none");
    await save("focus-study");
    // Interruption from the system motion preference hides the actual metal
    // reflection and cannot leave a running animation on the held sample.
    await page.emulateMedia({ reducedMotion:"reduce",forcedColors:"none" });
    await play.waitFor();
    assert.equal(await play.getAttribute("aria-disabled"),"true");
    assert.equal((await sheenInfo(sampleSheen)).name,"none");
    assert.equal((await sheenInfo(sampleSheen)).opacity,0);
    await page.emulateMedia({ reducedMotion:"no-preference",forcedColors:"active" });
    await page.waitForFunction(()=>matchMedia("(forced-colors: active)").matches);
    assert.equal((await sheenInfo(sampleSheen)).name,"none");
    assert.equal(await stop.count(),0,"restoring motion cannot restart a sample unexpectedly");
    await page.emulateMedia({ reducedMotion:"no-preference",forcedColors:"none" });

    await activate(panel.getByRole("button",{ name:"Görünümü uygula",exact:true }));
    await crest.focus();
    await page.keyboard.press("Escape");
    await activate(button("Yazı panelini aç"));
    await writer.getByRole("textbox",{ name:"AURA sohbet mesajı",exact:true }).fill("Kısa bir yerel istek.");
    await activate(writer.getByRole("button",{ name:"Sohbeti gönder",exact:true }));
    await page.locator('.astral-core[data-presence="processing"]').waitFor();
    await crest.scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>{
      const deviceCrest=document.querySelector(".astral-core");
      const sheen=deviceCrest?.querySelector(".crest-toggle .crest-sheen");
      return deviceCrest?.dataset.crestVisible==="true" && sheen
        && getComputedStyle(sheen).animationName==="crest-material-entry";
    });
    const seen=await sheenInfo(liveSheen);
    assert.equal(seen.duration,playing.duration,"the chosen profile runs the same material timing on the real work face");
    assert.equal(seen.iterations,"1");
    assert.equal(await core.locator(".crest-status-primary").innerText(),"İşliyor");
    await page.emulateMedia({ reducedMotion:"no-preference",forcedColors:"active" });
    assert.equal((await sheenInfo(liveSheen)).name,"none");
    assert.equal(await core.locator(".crest-label svg").getAttribute("data-signal-mark"),"work");
    await release();
    assert.equal(workRequests,1);
    assert.deepEqual(violations,[]);
    console.log(`PASS ${width}×${height}: live and staged Focus reflection 640ms; held/reduced/forced no material motion, truthful real work state`);
  } finally { await browser.close(); }
}
