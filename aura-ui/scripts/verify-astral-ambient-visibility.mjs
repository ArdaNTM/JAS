import assert from "node:assert/strict";

const origin=new URL(process.env.AURA_PREVIEW_URL||"http://127.0.0.1:4173");
if (origin.protocol!=="http:"||origin.hostname!=="127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium }=await import(process.env.AURA_BROWSER_MODULE||"playwright-core");
const runtime=process.env.AURA_TEST_CHROMIUM_MODULE?(await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default:null;
const restrictedArgs=new Set(["--disable-web-security","--disable-site-isolation-trials","--allow-running-insecure-content","--single-process"]);
const browser=await chromium.launch({
  executablePath:process.env.AURA_BROWSER_EXECUTABLE||await runtime?.executablePath(),
  args:runtime?.args.filter(arg=>!restrictedArgs.has(arg.split("=")[0])) ?? ["--no-sandbox"],
});
try {
  for (const [width,height,touch] of [[1280,800,false],[390,760,true]]) {
    const page=await browser.newPage({viewport:{width,height},hasTouch:touch});
    try {
      const wrong=[];
      await page.emulateMedia({reducedMotion:"no-preference",forcedColors:"none"});
      await page.addInitScript(()=>{navigator.mediaDevices.getUserMedia=()=>{throw Error("Unexpected native device request");};});
      page.on("pageerror",error=>wrong.push(error.message));
      await page.route("**/*",route=>{
        const request=route.request(),url=new URL(request.url());
        if (url.origin!==origin.origin) {wrong.push(url.origin); return route.abort();}
        if (!url.pathname.startsWith("/api/")) return route.continue();
        if (request.method()!=="GET") wrong.push(request.method()+" "+url.pathname);
        if (url.pathname==="/api/health") return route.fulfill({json:{status:"healthy",components:{}}});
        if (url.pathname.endsWith("/contract")) return route.fulfill({json:{contract_version:1}});
        return route.fulfill({status:503,json:{}});
      });
      await page.goto(origin.href,{waitUntil:"domcontentloaded"});
      await page.locator('.astral-core[data-presence="idle"]').waitFor();
      const sky=page.locator(".astral-atmosphere");
      const composer=page.locator("#aura-text-panel");
      const snapshot=()=>sky.evaluate(element=>{
        const style=getComputedStyle(element), bounds=element.getBoundingClientRect(), view=visualViewport;
        const get=key=>parseFloat(style.getPropertyValue(key));
        const x1=get("--astral-drift-from-x"), x2=get("--astral-drift-to-x"),
          y1=get("--astral-drift-from-y"), y2=get("--astral-drift-to-y"),diameter=get("--astral-drift-point");
        const margin=18;
        return Array.from(element.querySelectorAll(".astral-particles i"),node=>{
          const x=bounds.left+bounds.width*parseFloat(node.style.left)/100, y=bounds.top+bounds.height*parseFloat(node.style.top)/100;
          const eligible=x+Math.max(x1,x2)+diameter+margin>view.offsetLeft
            && x+Math.min(x1,x2)-margin<view.offsetLeft+view.width
            && y+Math.max(y1,y2)+diameter+margin>view.offsetTop
            && y+Math.min(y1,y2)-margin<view.offsetTop+view.height;
          const [animation]=node.getAnimations();
          return {eligible,position:getComputedStyle(node).transform,time:animation?.currentTime,state:animation?.playState};
        });
      });
      assert.equal(await sky.getAttribute("aria-hidden"),"true");
      assert.equal(await composer.isVisible(),false);
      const full=await snapshot();
      assert.equal(full.length,24);
      assert.equal(full.filter(point=>point.state==="running").length,24);
      assert.equal(await sky.locator(".astral-astrolabe").evaluate(el=>el.getAnimations({subtree:true}).length),2);

      const cdp=await page.context().newCDPSession(page);
      await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:touch?4:3});
      await sky.locator("i[data-astral-actually-clipped]").first().waitFor({state:"attached"});
      const initial=await snapshot();
      const outside=initial.map((point,index)=>point.eligible?-1:index).filter(index=>index!==-1);
      const inside=initial.map((point,index)=>point.eligible?index:-1).filter(index=>index!==-1);
      assert.ok(outside.length>=16 && inside.length>=2);
      assert.ok(outside.every(index=>initial[index].state==="paused"));
      assert.ok(inside.every(index=>initial[index].state==="running"));

      await page.waitForTimeout(500);
      const zoomed=await snapshot();
      assert.ok(outside.every(i=>Math.abs(zoomed[i].time-initial[i].time)<1 && zoomed[i].position===initial[i].position),
        "not just a CSS flag: off-window native transforms and timelines stop advancing");
      assert.ok(inside.every(i=>zoomed[i].time-initial[i].time>300),"visible drifts still move smoothly");

      if (touch) {
        await page.locator(".astral-bottom").evaluate(el=>el.scrollIntoView({block:"end",inline:"end",behavior:"instant"}));
        await page.waitForFunction(()=>visualViewport.offsetTop>150);
        await page.waitForTimeout(100);
        const panned=await snapshot();
        assert.ok(panned.some((point,index)=>point.eligible!==zoomed[index].eligible));
        assert.ok(panned.every(point=>point.state===(point.eligible?"running":"paused")));
      }
      const justBeforeRestore=await snapshot();
      await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:1});
      await page.waitForFunction(()=>document.querySelectorAll(".astral-particles i[data-astral-actually-clipped]").length===0);
      const restored=await snapshot();
      const returning=justBeforeRestore.map((p,i)=>p.state==="paused"?i:-1).filter(i=>i>=0);
      assert.ok(returning.length>0);
      assert.ok(returning.every(i=>restored[i].state==="running"
        && restored[i].time>=justBeforeRestore[i].time && restored[i].time-justBeforeRestore[i].time<450),
      "returning stars resume the existing native phase instead of resetting or catching up the whole old interval");

      const tools=page.getByRole("button",{name:"Ayarlar ve araçlar",exact:true});
      const manual=page.getByRole("button",{name:"Arka planı sabitle",exact:true});
      await tools.click();
      await manual.click();
      assert.equal(await sky.getAttribute("data-paused"),"true");
      assert.ok((await snapshot()).every(point=>point.state==="paused"));
      await manual.click();
      assert.equal(await sky.getAttribute("data-paused"),"false");

      // Synthetic visibility event only; it proves the clipping/phase policy,
      // not a real Windows background-tab scheduling measurement itself.
      await page.evaluate(()=>{
        Object.defineProperty(document,"hidden",{get:()=>true,configurable:true});
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await sky.locator("i").first().evaluate(node=>{
        if (node.getAnimations()[0].playState!=="paused") throw Error("background sky did not freeze");
      });
      await page.evaluate(()=>{
        delete document.hidden;
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await page.emulateMedia({reducedMotion:"reduce",forcedColors:"active"});
      assert.ok((await snapshot()).every(point=>point.state===undefined));
      assert.equal(await page.locator(".astral-core").getAttribute("data-presence"),"idle");
      assert.equal(await composer.isVisible(),false);
      assert.deepEqual(wrong,[]);
      console.log(`PASS ${width}: ${outside.length}/24 off-window timelines froze, visible phases survived pinch/pan, explicit reduced and manual pause preserved`);
    } finally {await page.close();}
  }
} finally {await browser.close();}
