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
      let connected=false;
      page.setDefaultTimeout(11000);
      page.on("pageerror",error=>unexpected.push(error.message));
      await page.emulateMedia({reducedMotion:"no-preference",forcedColors:"none"});
      await page.addInitScript(()=>{
        for(const method of ["getUserMedia","getDisplayMedia"])
          navigator.mediaDevices[method]=()=>{throw Error("Unexpected native device request");};
        window.crestWrites=[];
        const set=Storage.prototype.setItem;
        Storage.prototype.setItem=function(key,value){
          if(/astral|crest|appearance/i.test(key))window.crestWrites.push(key);
          return set.call(this,key,value);
        };
      });
      await page.route("**/*",route=>{
        const request=route.request(),url=new URL(request.url());
        if(url.origin!==origin.origin||request.method()!=="GET"){
          unexpected.push(request.method()+" "+url.pathname);return route.abort();
        }
        if(!url.pathname.startsWith("/api/"))return route.continue();
        if(url.pathname==="/api/health")return route.fulfill({status:connected?200:503,json:{status:"healthy",components:{}}});
        if(url.pathname.endsWith("/contract"))return route.fulfill({json:{contract_version:1}});
        return route.fulfill({status:503,json:{}});
      });
      await page.goto(origin.href,{waitUntil:"domcontentloaded"});
      const core=page.locator('.astral-core').filter({has:page.getByRole("button",{name:"AURA kısayolları",exact:true})});
      await page.locator('.astral-core[data-presence="offline"]').waitFor();
      const button=name=>page.getByRole("button",{name,exact:true});
      const activate=async target=>touch?target.tap():target.press("Enter");
      const crest=button("AURA kısayolları"), apply=button("Görünümü uygula");
      const writer=page.locator("#aura-text-panel");
      const review=page.getByRole("region",{name:"Son kontrol",exact:true});
      const liveState=()=>core.evaluate(el=>({
        material:el.dataset.appearance,shape:el.querySelector(".crest-toggle .sovereign-emblem")?.dataset.crestShape,
        motion:el.dataset.crestMotion,signal:el.dataset.presence
      }));
      async function open(){
        if(await crest.getAttribute("aria-expanded")==="false") await activate(crest);
        await activate(button("Amblem görünümünü değiştir"));
      }
      await open();
      assert.equal(await apply.getAttribute("aria-disabled"),"true");
      await page.getByRole("radio",{name:"Gece",exact:true}).check();
      await activate(button("Biçim"));
      await page.getByRole("radio",{name:"Ufuk",exact:true}).check();
      await activate(button("Hareket"));
      await page.getByRole("radio",{name:"Odak",exact:true}).check();
      assert.equal(await apply.getAttribute("aria-disabled"),"false");
      assert.deepEqual(await liveState(),{material:"astral",shape:"armor",motion:"flow",signal:"offline"});
      if(stock){
        assert.equal(await button("Son kontrol").count(),0,"stock has no combined final review");
        assert.deepEqual(await page.locator(".crest-appearance-sections button").allTextContents(),["Yüzey","Biçim","Hareket"]);
        assert.equal(await writer.isVisible(),false);
        assert.deepEqual(unexpected,[]);
        console.log(`STOCK ${width}×${height}: separate editors stage all three choices, but no complete review before Apply.`);
        continue;
      }

      await activate(button("Son kontrol"));
      await review.waitFor();
      const gallery=review.getByRole("region",{name:"Kullanılan ve taslak görünüm",exact:true});
      const current=gallery.getByRole("figure",{name:"Kullanılan görünüm",exact:true});
      const staged=gallery.getByRole("figure",{name:"Taslak görünüm",exact:true});
      const sample=review.getByRole("combobox",{name:"Örnek durum",exact:true});
      const follow=review.getByRole("button",{name:"Gerçek durumu izle",exact:true});
      const choices=review.getByRole("region",{name:"Uygulanmayı bekleyen değişiklikler",exact:true});
      assert.deepEqual(await choices.getByRole("listitem").allTextContents(),[
        "YüzeyKullanılan: AstralTaslak: Gece","BiçimKullanılan: ZırhTaslak: Ufuk","Hareket seçimiKullanılan: AkışTaslak: Odak",
      ]);
      const spec=card=>card.evaluate(el=>({
        material:el.dataset.appearance,shape:el.querySelector(".sovereign-emblem")?.dataset.crestShape,
        motion:[...el.querySelectorAll("dd")].map(x=>x.textContent),signal:el.dataset.presence,
        anim:el.getAnimations({subtree:true}).length,
      }));
      const checkSpecs=async(signal,appliedMotion,proposedMotion)=>{
        assert.deepEqual(await spec(current),{material:"astral",shape:"armor",motion:["Akış",appliedMotion],signal,anim:0});
        assert.deepEqual(await spec(staged),{material:"oled",shape:"horizon",motion:["Odak",proposedMotion],signal,anim:0});
      };
      for(const mode of ["listening","awaiting_approval","speaking"]){
        await sample.selectOption(mode);
        await checkSpecs(mode,"Akış","Odak");
        assert.equal((await liveState()).signal,"offline");
      }
      await activate(follow);
      assert.equal(await follow.getAttribute("aria-pressed"),"true");
      assert.equal(await sample.count(),0,"live follow is an explicit alternative to simulated sample");
      await checkSpecs("offline","Akış","Odak");
      connected=true;
      await page.locator('.astral-core[data-presence="idle"]').waitFor();
      await checkSpecs("idle","Akış","Odak");
      assert.equal(await follow.evaluate(el=>document.activeElement===el),true);
      await page.keyboard.press("Tab");
      assert.equal(await review.getByRole("radio",{name:"Yan yana / peş peşe"}).evaluate(el=>document.activeElement===el),true);
      await page.keyboard.press("Tab");
      assert.equal(await button("Hareket kareleri").evaluate(el=>document.activeElement===el),true);
      await page.keyboard.press("Tab");
      assert.equal(await gallery.evaluate(el=>document.activeElement===el),true,"natural keyboard order includes the exact specimens");
      await page.keyboard.press("End");
      await page.keyboard.press("Home");
      await page.keyboard.press("Tab");
      assert.equal(await button("Varsayılanı seç").evaluate(el=>document.activeElement===el),true);
      await activate(follow);
      await sample.waitFor();
      assert.equal(await sample.inputValue(),"speaking","the previous explicit sample returns after leaving live follow");

      await page.emulateMedia({reducedMotion:"reduce",forcedColors:"active"});
      await review.getByText(/^Sistem renkleri yüzey/).waitFor();
      await page.waitForFunction(()=>document.querySelector(".crest-profile-review-pair [data-profile-review=current] dd:last-of-type")!==null);
      await checkSpecs("speaking","Sabit","Sabit");
      assert.equal(await choices.getByRole("listitem").count(),3,"environmental override may not erase a staged motion choice");
      assert.equal(await apply.getAttribute("aria-disabled"),"false");
      if(touch){
        const cdp=await page.context().newCDPSession(page);
        await cdp.send("Page.setFontSizes",{fontSizes:{standard:32,fixed:32}});
        await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:2.35});
        await page.waitForFunction(()=>visualViewport.scale>2.3&&getComputedStyle(document.documentElement).fontSize==="32px");
        await gallery.focus();
        await page.keyboard.press("End");
        const layout=await gallery.evaluate(el=>{
          const panel=el.closest(".crest-links"), figures=[...el.querySelectorAll("figure")].map(n=>n.getBoundingClientRect());
          return {overflow:panel.scrollWidth-panel.clientWidth,stacked:figures[0].bottom<=figures[1].top};
        });
        assert.ok(layout.overflow<=2&&layout.stacked,JSON.stringify(layout));
        await cdp.send("Page.setFontSizes",{fontSizes:{standard:16,fixed:16}});
        await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:1});
      }
      await page.emulateMedia({reducedMotion:"no-preference",forcedColors:"none"});
      await review.getByText(/^Sistem renkleri yüzey/).waitFor({state:"detached"});
      await checkSpecs("speaking","Akış","Odak");

      // This established tab-local preference is immediate, unlike the new
      // read-only review. It changes effective motion, not the staged choice.
      await activate(button("Hareket"));
      const sessionSummary=page.locator("summary").getByText("Bu sekmenin hareket ayarı",{exact:true});
      await activate(sessionSummary);
      const fixed=button("Amblemi ve halkaları sabitle");
      await activate(fixed);
      assert.equal(await fixed.getAttribute("aria-pressed"),"true");
      assert.deepEqual(await liveState(),{material:"astral",shape:"armor",motion:"still",signal:"idle"});
      await activate(button("Son kontrol"));
      await checkSpecs("speaking","Sabit","Sabit");
      assert.equal(await choices.getByRole("listitem").count(),3);
      await activate(button("Hareket"));
      if(!await fixed.isVisible())await activate(sessionSummary);
      await activate(fixed);
      await activate(button("Son kontrol"));
      await checkSpecs("speaking","Akış","Odak");

      await activate(apply);
      await review.waitFor({state:"hidden"});
      assert.deepEqual(await liveState(),{material:"oled",shape:"horizon",motion:"focus",signal:"idle"});
      await open();
      await activate(button("Son kontrol"));
      await review.getByText("Taslak ve kullanılan görünüm aynı.",{exact:true}).waitFor();
      assert.equal(await apply.getAttribute("aria-disabled"),"true");
      await activate(button("Biçim"));
      await page.getByRole("radio",{name:"Zırh",exact:true}).check();
      await activate(button("Son kontrol"));
      assert.equal(await choices.getByRole("listitem").count(),1);
      await page.keyboard.press("Escape");
      await review.waitFor({state:"hidden"});
      assert.equal((await liveState()).shape,"horizon","Escape must not apply the second staged change");
      assert.equal(await writer.isVisible(),false);
      assert.deepEqual(await page.evaluate(()=>window.crestWrites),[]);
      assert.deepEqual(unexpected,[]);
      console.log(`PASS ${width}×${height}: complete staged review shares real or example signal, respects system overrides, only original Apply commits; no device/write.`);
    }finally{await page.close();}
  }
}finally{await browser.close();}
