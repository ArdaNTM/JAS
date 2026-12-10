import assert from "node:assert/strict";

const origin=new URL(process.env.AURA_PREVIEW_URL||"http://127.0.0.1:4173");
if(origin.protocol!=="http:"||origin.hostname!=="127.0.0.1")throw Error("Use a loopback production preview.");
const {chromium}=await import(process.env.AURA_BROWSER_MODULE||"playwright-core");
const browser=await chromium.launch({executablePath:process.env.AURA_BROWSER_EXECUTABLE,args:["--no-sandbox","--disable-background-networking"]});
const stock=process.argv.includes("--baseline-only");

try{
  for(const [width,height,touch] of [[390,760,true],[1280,800,false]]){
    const page=await browser.newPage({viewport:{width,height},hasTouch:touch});
    try{
      const unexpected=[];
      page.setDefaultTimeout(9000);
      page.on("pageerror",error=>unexpected.push(error.message));
      await page.emulateMedia({reducedMotion:"no-preference",forcedColors:touch?"active":"none"});
      await page.addInitScript(()=>{
        for(const method of ["getUserMedia","getDisplayMedia"])
          navigator.mediaDevices[method]=()=>{throw Error("Unexpected native device request");};
      });
      await page.route("**/*",route=>{
        const request=route.request(),url=new URL(request.url());
        if(url.origin!==origin.origin||request.method()!=="GET"){
          unexpected.push(request.method()+" "+url.pathname);return route.abort();
        }
        if(!url.pathname.startsWith("/api/"))return route.continue();
        if(url.pathname==="/api/health")return route.fulfill({json:{status:"healthy",components:{}}});
        if(url.pathname.endsWith("/contract"))return route.fulfill({json:{contract_version:1}});
        return route.fulfill({status:503,json:{}});
      });
      await page.goto(origin.href,{waitUntil:"domcontentloaded"});
      await page.locator('.astral-core[data-presence="idle"]').waitFor();
      const button=name=>page.getByRole("button",{name,exact:true});
      const activate=async target=>touch?target.tap():target.press("Enter");
      await activate(button("AURA kısayolları"));
      await activate(button("Amblem görünümünü değiştir"));
      await activate(button("Hareket"));
      const sample=page.getByRole("region",{name:"Örnek amblem hareketi",exact:true});
      const frame=sample.locator(".crest-motion-demo-frame");
      const status=sample.locator('.crest-motion-demo-announcement[role="status"]');
      const play=sample.getByRole("button",{name:"Örneği oynat",exact:true});
      const stop=sample.getByRole("button",{name:"Örneği durdur",exact:true});
      const next=sample.getByRole("button",{name:"Sonraki",exact:true});
      const cdp=await page.context().newCDPSession(page);
      await cdp.send("Page.setFontSizes",{fontSizes:{standard:32,fixed:32}});
      if(touch) await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:2.35});
      await page.waitForFunction(()=>getComputedStyle(document.documentElement).fontSize==="32px");
      const original=await page.locator(".astral-core").evaluate(el=>[el.dataset.appearance,el.dataset.crestMotion,el.dataset.presence]);
      const start=async()=>{
        await play.scrollIntoViewIfNeeded();
        await activate(play);
        await stop.waitFor();
        assert.equal(await status.textContent(),"Örnek oynatılıyor.");
      };
      const assertReason=async(reason)=>{
        const announcement=await status.textContent();
        if(stock) assert.match(announcement,/^\d+ \/ \d+ · /u, "old runtime hides the interruption behind a plain step counter");
        else{
          assert.equal(announcement,reason);
          const id=await status.getAttribute("id");
          assert.ok(id);
          for(const action of [play,next]) assert.equal(await action.getAttribute("aria-describedby"),id);
        }
      };
      await start();
      await frame.evaluate(node=>{node.closest(".crest-links").scrollTop=0;});
      await play.waitFor({state:"attached"});
      const held=await frame.getAttribute("data-presence");
      await assertReason("Amblem görünüm dışına çıktığı için örnek durdu. Geri dönüp elle başlatabilirsin.");
      await play.scrollIntoViewIfNeeded();
      // Real time exceeds a demo phase; a passive return may never resume playback.
      await page.waitForTimeout(650);
      assert.equal(await frame.getAttribute("data-presence"),held);
      assert.equal(await stop.count(),0);
      await assertReason("Amblem görünüm dışına çıktığı için örnek durdu. Geri dönüp elle başlatabilirsin.");

      await start();
      await page.emulateMedia({reducedMotion:"reduce",forcedColors:touch?"active":"none"});
      await play.waitFor({state:"attached"});
      assert.equal(await play.getAttribute("aria-disabled"),"true");
      assert.equal(await play.evaluate(el=>document.activeElement===el),true,"same action keeps native focus after cancellation");
      await assertReason("Hareket azaltıldığı için örnek durdu. Önceki ve sonraki adımları kullanabilirsin.");
      await activate(next);
      assert.match(await status.textContent(),/^\d+ \/ \d+ · /u,"an explicit step clears the historic interruption");
      assert.equal(await play.getAttribute("aria-describedby"),null);
      assert.equal(await stop.count(),0);
      await page.emulateMedia({reducedMotion:"no-preference",forcedColors:touch?"active":"none"});
      await page.waitForFunction(()=>document.querySelector(".crest-motion-demo-play").getAttribute("aria-disabled")==="false");
      await start();
      await activate(stop);
      assert.match(await status.textContent(),/^\d+ \/ \d+ · /u,"intentional stop does not claim clipping or reduced motion");
      assert.deepEqual(await page.locator(".astral-core").evaluate(el=>[el.dataset.appearance,el.dataset.crestMotion,el.dataset.presence]),original);
      assert.deepEqual(unexpected,[]);
      console.log(`${stock?"STOCK":"PASS"} ${width}×${height}: live workshop ${stock?"hides":"announces"} scroll-away and reduced-motion interruptions; no automatic restart, preserves manual step/focus, no device/write.`);
    }finally{await page.close();}
  }
}finally{await browser.close();}
