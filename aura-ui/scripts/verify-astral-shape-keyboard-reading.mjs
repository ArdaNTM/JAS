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
      await page.emulateMedia({reducedMotion:"reduce",forcedColors:touch?"active":"none"});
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
      const core=page.locator('.astral-core[data-presence="idle"]');
      await core.waitFor();
      const button=name=>page.getByRole("button",{name,exact:true});
      const activate=async target=>touch?target.tap():target.press("Enter");
      const crest=button("AURA kısayolları"), apply=button("Görünümü uygula"), reset=button("Varsayılanı seç");
      const writer=page.locator("#aura-text-panel");
      await activate(crest);
      await activate(button("Amblem görünümünü değiştir"));
      await activate(button("Biçim"));
      const review=page.getByRole("region",{name:"Biçimleri karşılaştır",exact:true});
      const compact=review.getByRole("button",{name:"Küçük önizleme",exact:true});
      const choice=review.getByRole("radio",{name:"Ufuk",exact:true});
      const sample=review.getByRole("combobox",{name:"Örnek durum",exact:true});
      await choice.check();
      await sample.selectOption("speaking");
      const cdp=await page.context().newCDPSession(page);
      if(touch){
        await cdp.send("Page.setFontSizes",{fontSizes:{standard:32,fixed:32}});
        await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:2.35});
        await page.waitForFunction(()=>visualViewport.scale>2.3&&getComputedStyle(document.documentElement).fontSize==="32px");
      }
      const state=()=>review.locator(".crest-review-pair").evaluate(node=>{
        const panel=node.closest(".crest-links"), box=panel.getBoundingClientRect(), style=getComputedStyle(panel);
        const top=Math.max(visualViewport.offsetTop,box.top+(parseFloat(style.scrollPaddingBlockStart)||0));
        const bottom=Math.min(visualViewport.offsetTop+visualViewport.height,box.bottom-(parseFloat(style.scrollPaddingBlockEnd)||0));
        return {focused:document.activeElement===node, outline:getComputedStyle(node).outlineStyle,
          scroll:panel.scrollTop, viewport:[visualViewport.offsetLeft,visualViewport.offsetTop,scrollX,scrollY],
          visible:[...node.querySelectorAll(".crest-review-plate")].map(plate=>{
            const art=plate.getBoundingClientRect();
            return Math.max(0,Math.min(art.bottom,bottom)-Math.max(art.top,top))/art.height;
          }),
        };
      });
      await compact.focus();
      await page.keyboard.press("Tab");
      if(stock){
        assert.equal((await state()).focused,false);
        assert.equal(await reset.evaluate(el=>document.activeElement===el),true,"stock skips both shape examples straight to footer");
        if(touch) assert.ok((await state()).visible[0]<.75,"magnified current shape is bypassed");
      }else{
        const gallery=review.getByRole("region",{name:"Biçim örnekleri",exact:true});
        assert.equal(await gallery.count(),1);
        assert.ok(await gallery.getAttribute("aria-describedby"));
        const entered=await state();
        assert.equal(entered.focused,true);
        assert.notEqual(entered.outline,"none");
        await page.keyboard.press("Home");
        const from=await state();
        assert.ok(from.visible[0]>=.8,JSON.stringify(from));
        await page.keyboard.press("ArrowDown");
        const arrow=await state();
        await page.keyboard.press("PageDown");
        await page.keyboard.press("End");
        const end=await state();
        assert.ok(end.visible[1]>=.8,JSON.stringify(end));
        if(touch) assert.ok(arrow.scroll>from.scroll&&end.scroll>arrow.scroll);
        assert.deepEqual(end.viewport,from.viewport,"only the disclosure reading lane scrolls");
        await page.keyboard.press("Home");
        assert.ok((await state()).visible[0]>=.8);
        await page.keyboard.press("Tab");
        assert.equal(await reset.evaluate(el=>document.activeElement===el),true,"reading never traps the next action");
        await page.keyboard.press("Shift+Tab");
        assert.equal((await state()).focused,true);
        await page.keyboard.press("Shift+Tab");
        assert.equal(await compact.evaluate(el=>document.activeElement===el),true);
      }
      assert.equal(await sample.inputValue(),"speaking");
      assert.equal(await choice.isChecked(),true);
      assert.equal(await apply.getAttribute("aria-disabled"),"false");
      assert.equal(await crest.locator(".sovereign-emblem").getAttribute("data-crest-shape"),"armor");
      assert.equal(await writer.isVisible(),false);
      await page.keyboard.press("Escape");
      await review.waitFor({state:"hidden"});
      await button("Amblem görünümünü değiştir").press("Enter");
      await button("Biçim").press("Enter");
      assert.equal(await sample.inputValue(),"idle");
      assert.equal(await choice.isChecked(),false,"reading and Escape do not apply the shape");
      assert.deepEqual(unexpected,[]);
      console.log(`${stock?"STOCK":"PASS"} ${width}×${height}: shape comparison ${stock?"skipped by Tab":"readable from scoped keyboard gallery"}; applied emblem and example remain independent, no device/write.`);
    }finally{await page.close();}
  }
}finally{await browser.close();}
