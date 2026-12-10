import assert from "node:assert/strict";
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
assert.equal(origin.protocol,"http:");
assert.equal(origin.hostname,"127.0.0.1");
const {chromium}=await import(process.env.AURA_BROWSER_MODULE||"playwright-core");
const browser=await chromium.launch({executablePath:process.env.AURA_BROWSER_EXECUTABLE,args:["--no-sandbox","--disable-background-networking"]});
const stock=process.argv.includes("--baseline-only");
try{
  for(const [width,height,touch] of [[390,760,true],[568,320,false],[1280,800,false]]){
    const page=await browser.newPage({viewport:{width,height},hasTouch:touch});
    try{
      const unexpected=[];
      page.setDefaultTimeout(7500);
      page.on("pageerror",error=>unexpected.push(error.message));
      await page.addInitScript(()=>{
        window.crestWrites=[];
        window.crestCapture=0;
        for(const name of ["getUserMedia","getDisplayMedia"]){
          navigator.mediaDevices[name]=()=>{window.crestCapture++;throw Error("unexpected device request");};
        }
        const set=Storage.prototype.setItem;
        Storage.prototype.setItem=function(key,value){
          if(/astral|crest|appearance/i.test(key))window.crestWrites.push(key);
          return set.call(this,key,value);
        };
      });
      await page.route("**/*",route=>{
        const req=route.request(), url=new URL(req.url());
        if(url.origin!==origin.origin||req.method()!=="GET"){
          unexpected.push(req.method()+" "+url.pathname);return route.abort();
        }
        if(url.pathname==="/api/health")return route.fulfill({json:{status:"healthy",components:{}}});
        if(url.pathname.endsWith("/contract"))return route.fulfill({json:{contract_version:1}});
        if(url.pathname.startsWith("/api/"))return route.fulfill({status:503,json:{}});
        return route.continue();
      });
      await page.goto(origin.href,{waitUntil:"domcontentloaded"});
      await page.locator('.astral-core[data-presence="idle"]').waitFor();
      const button=name=>page.getByRole("button",{name,exact:true});
      const crest=button("AURA kısayolları");
      const main=page.locator(".astral-core").filter({has:crest});
      const apply=button("Görünümü uygula");
      const writer=button("Yazı panelini aç");
      const draft=page.getByRole("radio",{name:"Gece",exact:true});
      const activate=item=>touch?item.tap():item.press("Enter");
      const before=await main.getAttribute("data-appearance");
      async function open(){
        await activate(crest);
        await activate(button("Amblem görünümünü değiştir"));
        await apply.waitFor();
      }
      async function settle(){
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      }
      const hitWriter=()=>writer.evaluate(el=>{
        const box=el.getBoundingClientRect();
        const hit=document.elementFromPoint((box.left+box.right)/2,(box.top+box.bottom)/2);
        return hit===el||el.contains(hit);
      });
      await open();
      assert.equal(await apply.getAttribute("aria-disabled"),"true");
      await draft.check();
      assert.equal(await draft.isChecked(),true);
      assert.equal(await main.getAttribute("data-appearance"),before);
      await settle();
      const writerHit=await hitWriter();
      const x=6,y=Math.floor(height*.55), yEnd=y-66;
      const assertBackground=()=>page.evaluate(({x,y})=>{
        const hit=document.elementFromPoint(x,y);
        return !!hit&&!hit.closest("button,a,input,select,textarea,.astral-core");
      },{x,y});
      assert.equal(await assertBackground(),true,"outside native gesture needs real passive background");
      if(touch){
        const cdp=await page.context().newCDPSession(page);
        try{
          await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x,y}]});
          for(const pos of [y-15,y-32,y-50,yEnd]){
            await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x,y:pos}]});
          }
          await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
        }finally{await cdp.detach();}
      }else await page.mouse.click(x,y,{button:"right"});
      if(stock){
        await apply.waitFor({state:"hidden"});
        await open();
        assert.equal(await apply.getAttribute("aria-disabled"),"true","stock discards staged appearance on outside gesture");
        console.log(`STOCK ${width}×${height}: outside ${touch?"swipe":"right-click"} discards draft; visible writing latch hit=${writerHit}.`);
        continue;
      }
      await settle();
      assert.equal(await draft.isChecked(),true,"outside gesture preserves the staged appearance");
      if(!touch){
        await page.mouse.move(x,y);
        await page.mouse.down();
        await page.mouse.move(x,yEnd,{steps:8});
        await page.mouse.up();
        await settle();
        assert.equal(await draft.isChecked(),true,"drag is not interpreted as intentional dismissal");
        await draft.focus();
        await page.keyboard.press("Tab");
        const active=await page.evaluate(()=>document.activeElement?.matches(":focus-visible"));
        assert.equal(active,true);
      }
      if(touch)await page.touchscreen.tap(x,y);
      else await page.mouse.click(x,y);
      await apply.waitFor({state:"hidden"});
      assert.equal(await main.getAttribute("data-appearance"),before,"outside dismissal is not Apply");
      if(!touch)assert.equal(await crest.evaluate(el=>document.activeElement===el),true);
      await open();
      assert.equal(await apply.getAttribute("aria-disabled"),"true","only intentional dismissal drops the draft");
      await settle();
      assert.equal(await hitWriter(),true,"writing latch remains a native hit target");
      if(touch)await writer.tap(); else await writer.click();
      await page.locator("#aura-text-panel").waitFor();
      await page.waitForFunction(()=>document.activeElement?.closest("#aura-text-panel"));
      await apply.waitFor({state:"hidden"});
      assert.equal(await main.getAttribute("data-appearance"),before);
      assert.deepEqual(await page.evaluate(()=>window.crestWrites),[]);
      assert.equal(await page.evaluate(()=>window.crestCapture),0);
      assert.deepEqual(unexpected,[]);
      console.log(`PASS ${width}×${height}: outside gestures preserve draft, primary dismissal and native writing latch preserve focus and authority.`);
    }finally{await page.close();}
  }
}finally{await browser.close();}
