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
      const wrong=[], responses=[];
      await page.emulateMedia({reducedMotion:"no-preference",forcedColors:"none"});
      await page.addInitScript(()=>{
        window.liveCanvasClears=0;
        navigator.mediaDevices.getUserMedia=()=>{throw Error("Unexpected native device request");};
        const clear=CanvasRenderingContext2D.prototype.clearRect;
        CanvasRenderingContext2D.prototype.clearRect=function(...args){
          if (this.canvas.matches(".astral-core > canvas")) window.liveCanvasClears++;
          return clear.apply(this,args);
        };
      });
      page.on("pageerror",error=>wrong.push(error.message));
      await page.route("**/*",route=>{
        const request=route.request(),url=new URL(request.url());
        if (url.origin!==origin.origin) {wrong.push(url.origin); return route.abort();}
        if (!url.pathname.startsWith("/api/")) return route.continue();
        if (url.pathname==="/api/health") return route.fulfill({json:{status:"healthy",components:{}}});
        if (url.pathname.endsWith("/contract")) return route.fulfill({json:{contract_version:1}});
        if (/^\/api\/assistant\/respond/.test(url.pathname)) {responses.push(url.pathname); return;}
        if (request.method()!=="GET") wrong.push(request.method()+" "+url.pathname);
        return route.fulfill({status:503,json:{}});
      });
      await page.goto(origin.href,{waitUntil:"domcontentloaded"});
      await page.locator('.astral-core[data-presence="idle"]').waitFor();
      const core=page.locator(".astral-core");
      const crest=page.getByRole("button",{name:"AURA kısayolları",exact:true});
      const toggle=page.locator(".astral-composer-toggle");
      const form=page.locator("#aura-text-panel");
      assert.equal(await form.isVisible(),false);
      await toggle.click();
      await form.getByRole("textbox",{name:"AURA sohbet mesajı"}).fill("Merhaba AURA");
      await form.getByRole("button",{name:"Sohbeti gönder"}).click();
      if (await form.isVisible()) await toggle.click();
      await crest.scrollIntoViewIfNeeded();
      const cdp=await page.context().newCDPSession(page);
      const sample=()=>core.evaluate(el=>{
        const rect=el.querySelector("canvas").getBoundingClientRect(), v=visualViewport;
        const visibleWidth=Math.min(rect.right,v.offsetLeft+v.width)-Math.max(rect.left,v.offsetLeft);
        const visibleHeight=Math.min(rect.bottom,v.offsetTop+v.height)-Math.max(rect.top,v.offsetTop);
        return {
          overlap:visibleWidth>0&&visibleHeight>0,
          visibleWidth,visibleHeight,scale:v.scale,top:v.offsetTop,left:v.offsetLeft,
          paints:window.liveCanvasClears,presence:el.dataset.presence,visible:el.dataset.crestVisible,
          rest:el.dataset.crestRest,layoutWidth:window.innerWidth,layoutHeight:window.innerHeight,
          animation:getComputedStyle(el.querySelector(".crest-toggle .crest-track")).animationName,
          timeline:getComputedStyle(el.querySelector(".crest-toggle .crest-track")).animationPlayState,
        };
      });
      const waitPaints=(prior,count)=>page.waitForFunction(value=>window.liveCanvasClears>=value,prior+count,{timeout:3500});
      let before=await sample();
      await waitPaints(before.paints,6);
      before=await sample();
      assert.equal(before.presence,"processing");
      assert.equal(before.visible,"true");
      assert.notEqual(before.animation,"none");
      assert.equal(await form.isVisible(),false);

      await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:touch?4:3});
      if (touch) await page.locator(".astral-bottom").evaluate(el=>el.scrollIntoView({block:"end",inline:"end",behavior:"instant"}));
      await page.waitForFunction(()=>{
        const el=document.querySelector(".astral-core"), rect=el.querySelector("canvas").getBoundingClientRect(), v=visualViewport;
        return v.scale>2.9 && (v.offsetTop>=rect.bottom || v.offsetLeft+v.width<=rect.left);
      });
      const whollyOff=await sample();
      assert.equal(whollyOff.overlap,false);
      assert.equal(whollyOff.layoutWidth,before.layoutWidth);
      assert.equal(whollyOff.layoutHeight,before.layoutHeight,"native visual zoom does not resize layout");
      await page.locator('.astral-core[data-crest-visible="false"]').waitFor({timeout:2000});
      await page.waitForTimeout(100);
      const hiddenStart=await sample();
      await page.waitForTimeout(320);
      const hiddenEnd=await sample();
      assert.equal(hiddenEnd.paints,hiddenStart.paints,"hidden orbit must not clear/rasterize its Canvas");
      assert.equal(hiddenEnd.rest,"true");
      assert.equal(hiddenEnd.animation,before.animation,"clipping keeps the existing declared phase");
      assert.equal(hiddenEnd.timeline,"paused");
      assert.equal(hiddenEnd.presence,"processing","visual culling cannot stop or misreport an active request");
      assert.equal(await form.isVisible(),false);

      // Pan to the actual emblem without resetting scale. At least part of the
      // genuine dial comes into view and the same active work sweep continues.
      await crest.evaluate(el=>el.scrollIntoView({block:"center",inline:"center",behavior:"instant"}));
      await page.locator('.astral-core[data-crest-visible="true"]').waitFor();
      const partial=await sample();
      assert.equal(partial.overlap,true);
      assert.equal(partial.scale,whollyOff.scale);
      await waitPaints(partial.paints,4);
      assert.equal((await sample()).presence,"processing");

      await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:1});
      // One real, ongoing work request remains held while the user changes
      // appearance; no new work-state event is invented by re-entering view.
      const button=name=>page.getByRole("button",{name,exact:true});
      await crest.click();
      await button("Amblem görünümünü değiştir").click();
      await button("Hareket").click();
      await page.getByRole("radio",{name:"Odak",exact:true}).check();
      await button("Görünümü uygula").click();
      await page.keyboard.press("Escape");
      const track=crest.locator(".crest-track");
      await page.waitForFunction(()=>{
        const work=document.querySelector(".astral-core .crest-toggle .crest-track");
        return work.getAnimations().some(animation=>animation.animationName==="crest-focus-settle"&&animation.playState==="finished");
      });
      const held=async()=>{
        return track.evaluate(node=>{
          const animation=node.getAnimations().find(item=>item.animationName==="crest-focus-settle");
          const sheen=node.closest(".sovereign-emblem").querySelector(".crest-sheen");
          return {time:animation?.currentTime,phase:animation?.playState,identity:animation===window.testCompletedFocus,
            dash:getComputedStyle(node).strokeDashoffset,shine:getComputedStyle(sheen).opacity,restarts:window.testFocusRestarts};
        });
      };
      await track.evaluate(node=>{
        window.testCompletedFocus=node.getAnimations().find(item=>item.animationName==="crest-focus-settle");
        window.testFocusRestarts=0;
        node.closest(".sovereign-emblem").addEventListener("animationstart",event=>{
          if (["crest-focus-settle","crest-material-entry"].includes(event.animationName)) window.testFocusRestarts++;
        });
      });
      const settled=await held();
      assert.equal(settled.phase,"finished");
      assert.equal(settled.time,640);
      assert.equal(settled.dash,"-18px");
      assert.equal(settled.shine,"0");

      await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:touch?4:3});
      if (touch) await page.locator(".astral-bottom").evaluate(el=>el.scrollIntoView({block:"end",inline:"end",behavior:"instant"}));
      await page.locator('.astral-core[data-crest-visible="false"]').waitFor();
      const clipped=await held();
      assert.equal(clipped.identity,true,"pinch must park the same native finite animation, not delete it");
      assert.equal(clipped.time,settled.time);
      assert.equal(clipped.dash,settled.dash);
      await page.waitForTimeout(140);
      await crest.evaluate(el=>el.scrollIntoView({block:"center",inline:"center",behavior:"instant"}));
      await page.locator('.astral-core[data-crest-visible="true"]').waitFor();
      await page.waitForTimeout(225);
      assert.deepEqual(await held(),settled,"the same finished work phase must not replay a pulse or reset the rail on return");
      assert.equal(await core.getAttribute("data-presence"),"processing");
      await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:1});
      await page.emulateMedia({reducedMotion:"reduce",forcedColors:"none"});
      await page.locator('.astral-core[data-crest-rest="true"]').waitFor();
      await page.waitForTimeout(100);
      const staticPaints=(await sample()).paints;
      await page.waitForTimeout(220);
      assert.equal((await sample()).paints,staticPaints);
      await page.emulateMedia({reducedMotion:"no-preference",forcedColors:"active"});
      assert.notEqual(await core.locator(":scope > .astral-contrast-dial").evaluate(el=>getComputedStyle(el).display),"none");
      const forcedStart=(await sample()).paints;
      await page.waitForTimeout(160);
      assert.equal((await sample()).paints,forcedStart);
      assert.equal(responses.length,1);
      assert.deepEqual(wrong,[]);
      console.log(`PASS ${width}: stop 0 clears/320ms only while genuinely hidden; pan back resumes flow and never replays finished Odak; reduced/forced remain static`);
    } finally {await page.close();}
  }
} finally {await browser.close();}
